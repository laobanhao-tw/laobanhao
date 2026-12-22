/// <reference types="electron-vite/node" />
import { app, BrowserWindow, clipboard, dialog, ipcMain, net, safeStorage, session, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import { updates } from './updater'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import icon from '../../build/icon.png?asset'
import { claudeModels, hasModelChoice, validModelName, engines, furnishings, kinds, legacyShirts, migrateBusinessKind, remainingSeats, seatLimit, shirts, type API, type Engine, type Hire, type Office, type OfficeView, type Task } from '../shared/model'
import { customInstructions, findRole, role } from '../shared/roles'
import { translate } from '../shared/i18n'
import { canPlace, firstFree, floorSize } from '../renderer/office/grid'
import { allowedHelpPage, detectEngines, EngineError, runEngine } from './engines'
import { perform } from './tasks'
import { freshSeed } from '../shared/wardrobe'
import { cloudUrl, siteUrl } from '../shared/cloud'
import { lineBase, lineClient } from './line'
import { cloudClient } from './cloud'
import { packStore, write } from './packs'

const root = app.getPath('userData')
const file = join(root, 'office.json')
const secret = join(root, 'deepseek.bin')
const base = process.env.LAOBANHAO_CLOUD_URL ?? cloudUrl
const site = (process.env.LAOBANHAO_SITE_URL ?? siteUrl).replace(/\/+$/, '')
const cloud = base ? cloudClient(base, root, safeStorage) : undefined
const store = cloud && packStore(root, cloud.hasAccount())
let syncFailed = false
let office: Office = { profile: null, members: [], furniture: [], tasks: [], drafts: [] }
let win: BrowserWindow
let line: ReturnType<typeof lineClient> | undefined
let software: ReturnType<typeof updates>

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid input')
}
function clean(s: string) {
  requireValid(typeof s === 'string' && s.trim())
  return s.trim()
}
function view(): OfficeView {
  return { ...officeView(), line: line?.view(), pricing: site && site + '/pricing/', currentVersion: app.getVersion(), update: software.read(office.profile?.language ?? 'zh-TW') }
}
function officeView(): OfficeView {
  if (!store) {
    // Keep the saved choices intact if this copy of the app has cloud features off.
    const profile = office.profile
    if (!profile || (profile.defaultEngine !== 'builtin' && !office.members.some(m => m.engine === 'builtin'))) return office
    return {
      ...office,
      profile: profile.defaultEngine === 'builtin' ? { ...profile, defaultEngine: 'demo' } : profile,
      members: office.members.map(m => m.engine === 'builtin' ? { ...m, engine: 'demo' } : m),
    }
  }
  return { ...office, cloud: { packs: store.packs, packError: store.failed || syncFailed,
    seats: cloud?.seats } }
}
function notify() {
  if (!win.isDestroyed()) win.webContents.send('changed', view())
}
function save() {
  write(file, JSON.stringify(office))
  notify()
}
function enabled(id: Engine) {
  return engines.includes(id) && (id !== 'builtin' || !!cloud)
}
function validate(h: Hire, profile: Pick<NonNullable<Office['profile']>, 'language' | 'defaultEngine'>, saved = false): Hire {
  requireValid(
    (h.engine === undefined || (saved ? engines.includes(h.engine) : enabled(h.engine))) &&
      shirts.includes(h.look.shirt) && Number.isSafeInteger(h.look.seed),
  )
  const engine = h.engine ?? profile.defaultEngine
  requireValid(h.model === undefined || (hasModelChoice(engine) && validModelName(h.model) &&
    (engine !== 'claude' || claudeModels.some(model => h.model === model))))
  // A saved teammate can outlive a damaged or temporarily unavailable pack.
  const job = saved && h.roleId.includes('-') ? findRole(h.roleId, store?.packs) : role(h.roleId, store?.packs)
  const instructions = customInstructions(h.instructions, saved ? undefined : job?.instructions[profile.language])
  return {
    name: clean(h.name),
    roleId: job?.id ?? clean(h.roleId),
    look: { shirt: h.look.shirt, seed: h.look.seed },
    ...(h.engine !== undefined && { engine: h.engine }),
    ...(h.model !== undefined && { model: h.model }),
    ...(instructions !== undefined && { instructions }),
  }
}
async function syncAccount(code?: string) {
  requireValid(cloud && store)
  try {
    const account = code === undefined ? await cloud.account() : await cloud.redeem(code)
    await store.sync(account.packs, cloud.pack)
    syncFailed = false
    notify()
    return account
  } catch (error) {
    return error instanceof EngineError ? error.kind : 'engineProvider' as const
  }
}
// Opening Settings during startup shares the same check and download.
let checking: ReturnType<typeof syncAccount> | undefined
function refresh() {
  return checking ??= syncAccount().finally(() => { checking = undefined })
}
function corners(members: Office['members']) {
  const { cols, rows } = floorSize(members.length)
  return [0, 1, 2, 3].flatMap((i): Office['furniture'] => {
    const desk = { x: i % 2 ? cols - 1 : 0, y: i < 2 ? 0 : rows - 1 }
    return canPlace(desk, members, 'furniture') ? [{ id: randomUUID(), kind: i === 0 || i === 3 ? 'plant' : 'bookshelf', desk }] : []
  })
}
function hire(h: Hire) {
  requireValid(h.roleId === 'assistant' || remainingSeats(office.members, cloud?.seats) > 0)
  const desk = firstFree([...office.members, ...office.furniture], 'member')
  office.members.push({ ...h, desk, id: randomUUID(), isAssistant: h.roleId === 'assistant' })
}
function key() {
  requireValid(safeStorage.isEncryptionAvailable())
  return safeStorage.decryptString(readFileSync(secret))
}
const actions: Omit<API, 'onChange'> = {
  async line(action) {
    requireValid(line && office.profile)
    return line.action(action)
  },
  async read() {
    return view()
  },
  checkUpdate: () => software.check(true),
  installUpdate: () => software.install(),
  account: () => refresh(),
  async redeem(code) {
    await checking
    return syncAccount(clean(code))
  },
  async hireTeam(id) {
    const pack = store?.packs.find(p => p.id === id)
    requireValid(office.profile && pack?.businessKind && pack.suggested?.length)
    for (const roleId of pack.suggested) {
      if (office.members.some(m => m.roleId === roleId)) continue
      const job = role(roleId, store?.packs)
      hire({ roleId, name: job.name[office.profile.language],
        look: { shirt: shirts[office.members.length % shirts.length], seed: freshSeed(office.members.map(m => m.look.seed)) } })
    }
  },
  async detect() {
    return { ...detectEngines(existsSync(secret)), ...(cloud && { builtin: true }) }
  },
  async openHelp(url) {
    requireValid(typeof url === 'string' && allowedHelpPage(url, site))
    await shell.openExternal(url)
  },
  async saveKey(value) {
    requireValid(safeStorage.isEncryptionAvailable())
    write(secret, safeStorage.encryptString(clean(value)))
  },
  async setup(p, team) {
    requireValid(
      !office.profile &&
        kinds.includes(p.businessKind) &&
        enabled(p.defaultEngine) &&
        ['en', 'zh-TW'].includes(p.language) &&
        Array.isArray(team) && team.length <= seatLimit(cloud?.seats) + 1,
    )
    const hires = team.map(h => validate(h, p))
    requireValid(hires[0]?.roleId === 'assistant' && !hires.slice(1).some((h) => h.roleId === 'assistant'))
    office.profile = {
      ownerName: clean(p.ownerName),
      businessName: clean(p.businessName),
      language: p.language,
      businessKind: p.businessKind,
      defaultEngine: p.defaultEngine,
      ...(cloud && { usePoints: false }),
    }
    hires.forEach(hire)
    // Space out the starting team while keeping later hires in first-free order.
    if (hires.length <= 6) {
      const seats = [
        [2, 3],
        [1, 1],
        [3, 1],
        [4, 3],
        [1, 3],
        [4, 1],
      ]
      office.members.forEach((m, i) => {
        m.desk = { x: seats[i][0], y: seats[i][1] }
      })
    } else {
      const front = { x: 2, y: floorSize(hires.length).rows - 1 }
      const assistant = office.members[0]
      if (canPlace(front, office.members, assistant)) assistant.desk = front
    }
    office.furniture = corners(office.members)
  },
  async settings(language, engine, usePoints) {
    requireValid(office.profile && ['en', 'zh-TW'].includes(language) && enabled(engine))
    requireValid(usePoints === undefined || (cloud && typeof usePoints === 'boolean'))
    if (office.profile.defaultEngine !== engine)
      for (const member of office.members) if (member.engine === undefined) delete member.model
    office.profile = { ...office.profile, language, defaultEngine: engine, ...(usePoints !== undefined && { usePoints }) }
  },
  async member(data, id) {
    requireValid(office.profile)
    const h = validate(data, office.profile)
    const i = office.members.findIndex((m) => m.id === id)
    requireValid(
      (id === undefined || i !== -1) &&
        (h.roleId === 'assistant') === !!office.members[i]?.isAssistant,
    )
    if (id === undefined) hire(h)
    else {
      const { desk, isAssistant } = office.members[i]
      office.members[i] = { ...h, id, desk, isAssistant }
    }
  },
  async addFurniture(kind) {
    requireValid(office.profile && furnishings.includes(kind))
    office.furniture.push({ id: randomUUID(), kind, desk: firstFree([...office.members, ...office.furniture], 'furniture') })
  },
  async removeFurniture(id) {
    const index = office.furniture.findIndex((item) => item.id === id)
    requireValid(index >= 0)
    office.furniture.splice(index, 1)
  },
  async move(id, tile) {
    const items = [...office.members, ...office.furniture]
    const item = items.find((item) => item.id === id)
    requireValid(item && canPlace(tile, items, item))
    item.desk = { x: tile.x, y: tile.y }
  },
  async copyDraft(id, body) {
    const inbox = line?.view()
    requireValid((office.drafts.some(d => d.id === id) || inbox?.items.some(i => i.id === id) ||
      inbox?.sent.some(i => i.id === id)) && typeof body === 'string' && body.trim())
    clipboard.writeText(body)
  },
  async draft(id, body, status) {
    const d = office.drafts.find((d) => d.id === id)
    requireValid(d && ['new', 'approved', 'dismissed'].includes(status))
    d.body = clean(body)
    d.status = status
  },
  async submit(value) {
    requireValid(office.profile && !office.tasks.some((task) => task.status === 'working'))
    const task: Task = {
      id: randomUUID(),
      text: clean(value),
      createdAt: new Date().toISOString(),
      status: 'working',
      steps: [],
      summary: '',
    }
    office.tasks.unshift(task)
    try {
      save()
    } catch (e) {
      office.tasks.shift()
      throw e
    }
    const usePoints = office.profile.usePoints
    void perform(
      view(),
      task,
      (member, prompt, demo) => {
        requireValid(/^[0-9a-f-]{36}$/.test(member.id))
        const cwd = join(root, 'workdir')
        const engine = member.engine
        if (engine !== 'demo' && engine !== 'deepseek' && engine !== 'builtin') {
          mkdirSync(cwd, { recursive: true, mode: 0o700 })
          requireValid(lstatSync(cwd).isDirectory() && readdirSync(cwd).length === 0)
        }
        return runEngine(engine, { prompt, cwd, demo, key, model: member.model, builtin: cloud && (() => cloud.work(prompt, usePoints)) })
      },
      save,
    ).catch(() => {
      task.status = 'problem'
      try {
        save()
      } catch {
        notify()
      }
    })
  },
}

app
  .whenReady()
  .then(() => {
    if (existsSync(file)) {
      const data = JSON.parse(readFileSync(file, 'utf8')) as Office
      requireValid(data.profile && data.members.some((m) => m.isAssistant) && Array.isArray(data.drafts))
      data.profile.businessKind = migrateBusinessKind(data.profile.businessKind)
      for (const member of data.members) {
        const old = legacyShirts.indexOf(member.look.shirt)
        if (old >= 0) member.look.shirt = shirts[old]
        validate(member, data.profile, true)
      }
      if (data.furniture === undefined) data.furniture = corners(data.members)
      requireValid(Array.isArray(data.furniture))
      const ids = new Set(data.members.map((m) => m.id))
      const tiles = data.members.map((m) => m.desk)
      for (const item of data.furniture) {
        requireValid(furnishings.includes(item.kind) && clean(item.id) && !ids.has(item.id))
        const { x, y } = item.desk
        requireValid(Number.isSafeInteger(x) && Number.isSafeInteger(y) && x >= 0 && y >= 0 &&
          !tiles.some((tile) => tile.x === x && tile.y === y))
        ids.add(item.id)
        tiles.push(item.desk)
      }
      for (const task of data.tasks) {
        if (task.status === 'working') task.status = 'problem'
        for (const step of task.steps) if (step.status === 'working') step.status = 'problem'
      }
      office = data
      write(file, JSON.stringify(office))
    }
    app.dock?.setIcon(icon)
    win = new BrowserWindow({
      title: translate(office.profile?.language ?? 'zh-TW', 'brand'),
      icon,
      width: 1320,
      height: 860,
      minWidth: 1100,
      minHeight: 700,
      backgroundColor: '#faf8f1',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
      },
    })
    win.setMenu(null)
    const manual = app.isPackaged && process.platform === 'darwin' &&
      JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')).signedMac !== true
    software = updates(app.isPackaged ? autoUpdater : undefined, manual, notify,
      () => office.tasks.some(task => task.status === 'working'), async () => {
        const lang = office.profile?.language ?? 'zh-TW'
        const { response } = await dialog.showMessageBox(win, {
          title: translate(lang, 'brand'),
          message: translate(lang, 'updateWorking'),
          buttons: [translate(lang, 'updateLater'), translate(lang, 'updateNow')],
          defaultId: 0, cancelId: 0,
        })
        return response === 1
      })
    if (cloud) line = lineClient(root, safeStorage, cloud, base, lineBase(app.isPackaged), officeView, key, () => net.isOnline(), notify)
    win.on('closed', () => line?.stop())
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    for (const [name, fn] of Object.entries(actions)) {
      ipcMain.handle(name, async (event, ...args) => {
        requireValid(event.senderFrame === win.webContents.mainFrame)
        const mutates = !['line', 'read', 'checkUpdate', 'installUpdate', 'account', 'redeem', 'detect', 'openHelp', 'saveKey', 'submit', 'copyDraft'].includes(name)
        const previous = mutates
          ? structuredClone({ profile: office.profile, members: office.members, furniture: office.furniture, drafts: office.drafts })
          : null
        try {
          const result = await Reflect.apply(fn, null, args)
          if (mutates) save()
          return result
        } catch {
          if (previous) Object.assign(office, previous)
          throw Error('Office operation failed')
        }
      })
    }
    if (cloud?.hasAccount()) void refresh().then(result => {
      if (typeof result === 'string') {
        syncFailed = true
        notify()
      }
    })
    if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL)
      return win.loadURL(process.env.ELECTRON_RENDERER_URL)
    return win.loadFile(join(__dirname, '../renderer/index.html'))
  })
  .catch(() => {
    const lang = office.profile?.language ?? 'zh-TW'
    dialog.showErrorBox(
      translate(lang, 'brand'),
      translate(lang, 'loadError'),
    )
    app.quit()
  })
app.on('window-all-closed', () => app.quit())
