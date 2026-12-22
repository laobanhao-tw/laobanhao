import type { AppUpdater } from 'electron-updater'
import { translate } from '../shared/i18n'
import type { Language, UpdateState } from '../shared/model'

type Updater = Pick<AppUpdater, 'autoDownload' | 'autoInstallOnAppQuit' | 'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall'> & {
  on(event: 'download-progress', listener: (progress: { percent: number }) => void): void
  on(event: 'error', listener: () => void): void
}

export function updates(updater: Updater | undefined, manual: boolean, notify: () => void,
  working: () => boolean, confirm: () => Promise<boolean>) {
  const test = !updater && process.env.LAOBANHAO_UPDATE_TEST
  let state: UpdateState = { status: 'idle' }
  let asked = false

  function send(next: UpdateState) {
    state = next
    notify()
  }

  async function check(onDemand = false) {
    if (!updater || state.status === 'ready' || state.status === 'downloading') return
    if (state.status === 'checking') {
      asked ||= onDemand
      return
    }
    asked = onDemand
    const previous = state
    send({ ...previous, status: 'checking' })
    // Only time out the feed request. A slow download can continue in the background.
    let timer: NodeJS.Timeout | undefined
    try {
      const result = await Promise.race([
        updater.checkForUpdates(),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, 30_000) }),
      ])
      clearTimeout(timer)
      if (!result) throw Error()
      const { version, releaseNotes } = result.updateInfo
      const notes = typeof releaseNotes === 'string'
        ? releaseNotes.split(/\r?\n/).map(line => line.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean).slice(0, 5)
        : []
      const info = { version, notes }
      if (!result.isUpdateAvailable) return send({ ...info, status: 'current' })
      if (manual) return send({ ...info, status: 'manual' })
      send({ ...info, status: 'available' })
      send({ ...info, status: 'downloading', percent: 0 })
      await updater.downloadUpdate()
      send({ ...info, status: 'ready' })
    } catch {
      send(asked ? { ...state, status: 'error' } : previous.status === 'error' ? { status: 'idle' } : previous)
    } finally {
      clearTimeout(timer)
    }
  }

  if (updater) {
    // A late response after the timeout must never start a download.
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = !manual
    updater.on('download-progress', ({ percent }) => {
      const value = Math.min(100, Math.max(0, Math.round(percent)))
      if (state.status === 'downloading' && state.percent !== value) send({ ...state, percent: value })
    })
    // Check and download failures are handled by their promises. Native staging can also fail later.
    updater.on('error', () => {
      if (state.status === 'ready') send({ ...state, status: asked ? 'error' : 'idle' })
    })
    setTimeout(() => {
      void check()
      setInterval(() => void check(), 6 * 60 * 60_000).unref()
    }, 10_000).unref()
  } else if (test === 'ready' || test === 'manual' || test === 'current' || test === 'error') {
    state = { status: test, version: '9.9.9' }
  }

  return {
    read(lang: Language): UpdateState {
      return test && state.version ? { ...state, notes: [translate(lang, 'noteUpdates'), translate(lang, 'noteSettings')] } : state
    },
    check,
    async install() {
      if (state.status !== 'ready' || (working() && !await confirm())) return
      if (test) process.env.LAOBANHAO_UPDATE_INSTALL_REQUESTED = '1'
      else updater?.quitAndInstall()
    },
  }
}
