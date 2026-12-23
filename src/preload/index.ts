import { contextBridge, ipcRenderer } from 'electron'
import type { API, OfficeView } from '../shared/model'

const api: API = {
  bankHost: url => ipcRenderer.invoke('bankHost', url),
  finance: action => ipcRenderer.invoke('finance', action),
  onBankPreview: listener => {
    const receive = (_: unknown, rows: Parameters<typeof listener>[0]) => listener(rows)
    ipcRenderer.on('bank-preview', receive)
    return () => { ipcRenderer.removeListener('bank-preview', receive) }
  },
  line: action => ipcRenderer.invoke('line', action),
  account: () => ipcRenderer.invoke('account'),
  redeem: (code) => ipcRenderer.invoke('redeem', code),
  hireTeam: (id) => ipcRenderer.invoke('hireTeam', id),
  read: () => ipcRenderer.invoke('read'),
  checkUpdate: () => ipcRenderer.invoke('checkUpdate'),
  installUpdate: () => ipcRenderer.invoke('installUpdate'),
  detect: () => ipcRenderer.invoke('detect'),
  openHelp: (url) => ipcRenderer.invoke('openHelp', url),
  saveKey: (key) => ipcRenderer.invoke('saveKey', key),
  setup: (profile, team) => ipcRenderer.invoke('setup', profile, team),
  settings: (lang, engine, usePoints) => ipcRenderer.invoke('settings', lang, engine, usePoints),
  member: (hire, id) => ipcRenderer.invoke('member', hire, id),
  addFurniture: (kind) => ipcRenderer.invoke('addFurniture', kind),
  removeFurniture: (id) => ipcRenderer.invoke('removeFurniture', id),
  move: (id, tile) => ipcRenderer.invoke('move', id, tile),
  saveBusiness: business => ipcRenderer.invoke('saveBusiness', business),
  dismissBusinessNudge: () => ipcRenderer.invoke('dismissBusinessNudge'),
  organizeBusiness: text => ipcRenderer.invoke('organizeBusiness', text),
  see: images => ipcRenderer.invoke('see', images),
  submit: (text, screenshotText) => ipcRenderer.invoke('submit', text, screenshotText),
  copyDraft: (id, body) => ipcRenderer.invoke('copyDraft', id, body),
  draft: (id, body, status) => ipcRenderer.invoke('draft', id, body, status),
  onChange: (listener) => {
    const receive = (_: unknown, data: OfficeView) => listener(data)
    ipcRenderer.on('changed', receive)
    return () => {
      ipcRenderer.removeListener('changed', receive)
    }
  },
}
contextBridge.exposeInMainWorld('office', api)
