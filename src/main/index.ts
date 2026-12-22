import { app, BrowserWindow, clipboard, dialog, ipcMain, safeStorage, session, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { engines, furnishings, kinds, legacyShirts, shirts, type API, type Hire, type Office, type Task } from '../shared/model'
import { role } from '../shared/roles'
import { translate } from '../shared/i18n'
import { firstFree, floorSize, free } from '../renderer/office/grid'
import { allowedHelpPage, detectEngines, runEngine } from './engines'
import { perform } from './tasks'

const root = app.getPath('userData')
const file = join(root, 'office.json')
const secret = join(root, 'deepseek.bin')
let office: Office = { profile: null, members: [], furniture: [], tasks: [], drafts: [] }
let win: BrowserWindow

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid input')
}
function clean(s: string) {
  requireValid(typeof s === 'string' && s.trim())
  return s.trim()
}
function write(path: string, data: string | Buffer) {
  writeFileSync(path + '.tmp', data, { mode: 0o600 })
  renameSync(path + '.tmp', path)
}
function save() {
  write(file, JSON.stringify(office))
  if (!win.isDestroyed()) win.webContents.send('changed', office)
}
function validate(h: Hire): Hire {
  requireValid(
    engines.includes(h.engine) && shirts.includes(h.look.shirt) && Number.isSafeInteger(h.look.seed),
  )
  return {
    name: clean(h.name),
    roleId: role(h.roleId).id,
    engine: h.engine,
    look: { shirt: h.look.shirt, seed: h.look.seed },
  }
}
function occupied() {
  return [...office.members, ...office.furniture].map((item) => item.desk)
}
function corners(members: Office['members']) {
  const desks = members.map((m) => m.desk)
  const { cols, rows } = floorSize(desks.length)
  return [0, 1, 2, 3].flatMap((i): Office['furniture'] => {
    const desk = { x: i % 2 ? cols - 1 : 0, y: i < 2 ? 0 : rows - 1 }
    return free(desk, desks) ? [{ id: randomUUID(), kind: i === 0 || i === 3 ? 'plant' : 'bookshelf', desk }] : []
  })
}
function hire(h: Hire) {
  const desk = firstFree(occupied())
  office.members.push({ ...h, desk, id: randomUUID(), isAssistant: h.roleId === 'assistant' })
}
function key() {
  requireValid(safeStorage.isEncryptionAvailable())
  return safeStorage.decryptString(readFileSync(secret))
}
const actions: Omit<API, 'onChange'> = {
  async read() {
    return office
  },
  async detect() {
    return detectEngines(existsSync(secret))
  },
  async openHelp(url) {
    requireValid(allowedHelpPage(url))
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
        engines.includes(p.defaultEngine) &&
        ['en', 'zh-TW'].includes(p.language) &&
        Array.isArray(team),
    )
    const hires = team.map(validate)
    requireValid(hires[0]?.roleId === 'assistant' && !hires.slice(1).some((h) => h.roleId === 'assistant'))
    office.profile = {
      ownerName: clean(p.ownerName),
      businessName: clean(p.businessName),
      language: p.language,
      businessKind: p.businessKind,
      defaultEngine: p.defaultEngine,
    }
    hires.forEach(hire)
    // Space out the starting team while keeping later hires in first-free order.
    if (hires.length <= 6) {
      const seats = [
        [2, 3],
        [1, 1],
        [3, 1],
        [4, 2],
        [1, 2],
        [5, 1],
      ]
      office.members.forEach((m, i) => {
        m.desk = { x: seats[i][0], y: seats[i][1] }
      })
    } else {
      const front = { x: 2, y: floorSize(hires.length).rows - 1 }
      const occupant = office.members.find(m => m.desk.x === front.x && m.desk.y === front.y)
      if (occupant) occupant.desk = office.members[0].desk
      office.members[0].desk = front
    }
    office.furniture = corners(office.members)
  },
  async settings(language, engine) {
    requireValid(office.profile && ['en', 'zh-TW'].includes(language) && engines.includes(engine))
    office.profile = { ...office.profile, language, defaultEngine: engine }
  },
  async member(data, id) {
    const h = validate(data)
    const i = office.members.findIndex((m) => m.id === id)
    requireValid(
      office.profile &&
        (id === undefined || i !== -1) &&
        (h.roleId === 'assistant') === !!office.members[i]?.isAssistant,
    )
    if (id === undefined) hire(h)
    else office.members[i] = { ...office.members[i], ...h }
  },
  async addFurniture(kind) {
    requireValid(office.profile && furnishings.includes(kind))
    office.furniture.push({ id: randomUUID(), kind, desk: firstFree(occupied()) })
  },
  async removeFurniture(id) {
    const index = office.furniture.findIndex((item) => item.id === id)
    requireValid(index >= 0)
    office.furniture.splice(index, 1)
  },
  async move(id, tile) {
    const item = [...office.members, ...office.furniture].find((item) => item.id === id)
    requireValid(item && free(tile, occupied()))
    item.desk = { x: tile.x, y: tile.y }
  },
  async copyDraft(id, body) {
    requireValid(office.drafts.some(d => d.id === id) && typeof body === 'string' && body.trim())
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
    void perform(
      office,
      task,
      (member, prompt, demo) => {
        requireValid(/^[0-9a-f-]{36}$/.test(member.id))
        const cwd = join(root, 'workdir')
        if (member.engine !== 'demo' && member.engine !== 'deepseek') {
          mkdirSync(cwd, { recursive: true, mode: 0o700 })
          requireValid(lstatSync(cwd).isDirectory() && readdirSync(cwd).length === 0)
        }
        return runEngine(member.engine, { prompt, cwd, demo, key })
      },
      save,
    ).catch(() => {
      task.status = 'problem'
      try {
        save()
      } catch {
        if (!win.isDestroyed()) win.webContents.send('changed', office)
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
      for (const member of data.members) {
        const old = legacyShirts.indexOf(member.look.shirt)
        if (old >= 0) member.look.shirt = shirts[old]
        validate(member)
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
    win = new BrowserWindow({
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
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    for (const [name, fn] of Object.entries(actions)) {
      ipcMain.handle(name, async (event, ...args) => {
        requireValid(event.senderFrame === win.webContents.mainFrame)
        const mutates = !['read', 'detect', 'openHelp', 'saveKey', 'submit', 'copyDraft'].includes(name)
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
    if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL)
      return win.loadURL(process.env.ELECTRON_RENDERER_URL)
    return win.loadFile(join(__dirname, '../renderer/index.html'))
  })
  .catch(() => {
    dialog.showErrorBox(
      translate('zh-TW', 'brand'),
      translate(office.profile?.language ?? 'zh-TW', 'loadError'),
    )
    app.quit()
  })
app.on('window-all-closed', () => app.quit())
