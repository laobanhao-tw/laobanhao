import { app, BrowserWindow, clipboard, dialog, ipcMain, safeStorage, session } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { engines, kinds, shirts, type API, type Hire, type Office, type Task } from '../shared/model'
import { role } from '../shared/roles'
import { translate } from '../shared/i18n'
import { firstFree, free } from '../renderer/office/grid'
import { detectEngines, runEngine } from './engines'
import { perform } from './tasks'

const root = app.getPath('userData')
const file = join(root, 'office.json')
const secret = join(root, 'deepseek.bin')
let office: Office = { profile: null, members: [], tasks: [], drafts: [] }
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
function hire(h: Hire) {
  const desk = firstFree(office.members.map((m) => m.desk))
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
        [1, 1],
        [4, 1],
        [1, 2],
        [4, 2],
        [5, 2],
        [0, 1],
      ]
      office.members.forEach((m, i) => {
        m.desk = { x: seats[i][0], y: seats[i][1] }
      })
    }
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
  async move(id, tile) {
    const m = office.members.find((m) => m.id === id)
    requireValid(
      m &&
        free(
          tile,
          office.members.map((m) => m.desk),
        ),
    )
    m.desk = { x: tile.x, y: tile.y }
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
        const cwd = join(root, 'members', member.id)
        mkdirSync(cwd, { recursive: true })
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
      data.members.forEach(validate)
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
        const mutates = !['read', 'detect', 'saveKey', 'submit', 'copyDraft'].includes(name)
        const previous = mutates
          ? structuredClone({ profile: office.profile, members: office.members, drafts: office.drafts })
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
