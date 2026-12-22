/// <reference types="electron-vite/node" />
import { app, BrowserWindow, clipboard, dialog, ipcMain, net, safeStorage, session, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import { updates } from './updater'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import icon from '../../build/icon.png?asset'
import type { API, Language } from '../shared/model'
import { translate } from '../shared/i18n'
import { createOffice } from '../core/office'
import { allowedHelpPage, detectEngines, runEngine } from './engines'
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
let win: BrowserWindow
let line: ReturnType<typeof lineClient> | undefined
let software: ReturnType<typeof updates>

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid input')
}
function key() {
  requireValid(safeStorage.isEncryptionAvailable())
  return safeStorage.decryptString(readFileSync(secret))
}
let lang: Language = 'zh-TW'

app
  .whenReady()
  .then(() => {
    const { actions, officeView, notify, start } = createOffice({
      cloud, store, pricing: site && site + '/pricing/',
      load: () => existsSync(file) ? readFileSync(file, 'utf8') : null,
      save: json => write(file, json),
      now: () => new Date(),
      extra: () => ({
        line: line?.view(), currentVersion: app.getVersion(),
        update: software.read(officeView().profile?.language ?? 'zh-TW'),
      }),
      copy: body => clipboard.writeText(body),
      async detect() {
        return { ...detectEngines(existsSync(secret)), ...(cloud && { builtin: true }) }
      },
      async open(url) {
        requireValid(typeof url === 'string' && allowedHelpPage(url, site))
        await shell.openExternal(url)
      },
      async saveKey(value) {
        requireValid(safeStorage.isEncryptionAvailable())
        write(secret, safeStorage.encryptString(value))
      },
      run(member, prompt, demo, builtin) {
        const cwd = join(root, 'workdir')
        const engine = member.engine
        if (engine !== 'demo' && engine !== 'deepseek' && engine !== 'builtin') {
          mkdirSync(cwd, { recursive: true, mode: 0o700 })
          requireValid(lstatSync(cwd).isDirectory() && readdirSync(cwd).length === 0)
        }
        return runEngine(engine, { prompt, cwd, demo, key, model: member.model, builtin })
      },
    })
    lang = officeView().profile?.language ?? 'zh-TW'
    app.dock?.setIcon(icon)
    win = new BrowserWindow({
      title: translate(lang, 'brand'),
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
      () => officeView().tasks.some(task => task.status === 'working'), async () => {
        const lang = officeView().profile?.language ?? 'zh-TW'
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
    const { onChange, ...shared } = actions
    onChange(data => {
      if (!win.isDestroyed()) win.webContents.send('changed', data)
    })
    const handlers: Omit<API, 'onChange'> = {
      ...shared,
      async line(action) {
        requireValid(line && officeView().profile)
        return line.action(action)
      },
      checkUpdate: () => software.check(true),
      installUpdate: () => software.install(),
    }
    for (const [name, fn] of Object.entries(handlers)) {
      ipcMain.handle(name, async (event, ...args) => {
        requireValid(event.senderFrame === win.webContents.mainFrame)
        try {
          return await Reflect.apply(fn, null, args)
        } catch {
          throw Error('Office operation failed')
        }
      })
    }
    start()
    if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL)
      return win.loadURL(process.env.ELECTRON_RENDERER_URL)
    return win.loadFile(join(__dirname, '../renderer/index.html'))
  })
  .catch(() => {
    dialog.showErrorBox(
      translate(lang, 'brand'),
      translate(lang, 'loadError'),
    )
    app.quit()
  })
app.on('window-all-closed', () => app.quit())
