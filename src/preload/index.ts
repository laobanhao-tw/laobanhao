import { contextBridge, ipcRenderer } from 'electron'
import type { API, OfficeView } from '../shared/model'

const api: API = {
  shop: action => ipcRenderer.invoke('shop', action),
  backup: action => ipcRenderer.invoke('backup', action),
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
  settings: (lang, engine, usePoints, notifications) => ipcRenderer.invoke('settings', lang, engine, usePoints, notifications),
  member: (hire, id) => ipcRenderer.invoke('member', hire, id),
  addFurniture: (kind) => ipcRenderer.invoke('addFurniture', kind),
  removeFurniture: (id) => ipcRenderer.invoke('removeFurniture', id),
  move: (id, tile) => ipcRenderer.invoke('move', id, tile),
  saveBusiness: (business, original) => ipcRenderer.invoke('saveBusiness', business, original),
  dismissFirstDay: () => ipcRenderer.invoke('dismissFirstDay'),
  organizeBusiness: text => ipcRenderer.invoke('organizeBusiness', text),
  see: input => ipcRenderer.invoke('see', input),
  submit: (text, screenshotText, memberId) => ipcRenderer.invoke('submit', text, screenshotText, memberId),
  newTopic: () => ipcRenderer.invoke('newTopic'),
  cancelTask: id => ipcRenderer.invoke('cancelTask', id),
  redoTask: id => ipcRenderer.invoke('redoTask', id),
  leaveMember: (id, replacement) => ipcRenderer.invoke('leaveMember', id, replacement),
  retryStep: (taskId, index) => ipcRenderer.invoke('retryStep', taskId, index),
  copyDraft: (id, body) => ipcRenderer.invoke('copyDraft', id, body),
  reviseDraft: (id, body, revision) => ipcRenderer.invoke('reviseDraft', id, body, revision),
  skipQuestions: id => ipcRenderer.invoke('skipQuestions', id),
  remember: (id, rule) => ipcRenderer.invoke('remember', id, rule),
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
