import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import { updates } from '../../src/main/updater'
import { allowedHelpPage } from '../../src/main/engines'
import { helpPages, type UpdateState } from '../../src/shared/model'

const info = { version: '1.0.0', releaseNotes: '- One\n\n* Two\r\n- Three\n- Four\n- Five\n- Six',
  releaseDate: '', files: [], path: '', sha512: '' }
const available = { isUpdateAvailable: true, updateInfo: info, versionInfo: info }
function setup(manual = false, busy = false) {
  vi.useFakeTimers()
  const states: UpdateState[] = []
  const confirm = vi.fn(async () => false)
  const installOnExit = vi.fn()
  const fake = Object.assign(new EventEmitter(), {
    autoDownload: true, autoInstallOnAppQuit: false,
    checkForUpdates: vi.fn(async () => available),
    downloadUpdate: vi.fn(async (): Promise<string[]> => {
      fake.emit('download-progress', { percent: 48.6 })
      if (fake.autoInstallOnAppQuit) fake.once('quit', installOnExit)
      return ['file']
    }),
    quitAndInstall: vi.fn(),
  })
  const control = updates(fake, manual, () => states.push(control.read('en')), () => busy, confirm)
  return { fake, control, states, confirm, installOnExit }
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

it('checks after ten seconds and every six hours when current', async () => {
  const { fake, control } = setup()
  fake.checkForUpdates.mockResolvedValue({ ...available, isUpdateAvailable: false })
  await vi.advanceTimersByTimeAsync(9999)
  expect(fake.checkForUpdates).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(control.read('en').status).toBe('current')
  await vi.advanceTimersByTimeAsync(6 * 3600_000)
  expect(fake.checkForUpdates).toHaveBeenCalledTimes(2)
  expect(fake.downloadUpdate).not.toHaveBeenCalled()
})

it('downloads in the background, reports progress and restarts on request', async () => {
  const { fake, control, states, confirm } = setup()
  await control.check()
  expect(states.map(s => s.status)).toEqual(['checking', 'available', 'downloading', 'downloading', 'ready'])
  expect(states[3].percent).toBe(49)
  expect(states[4]).toMatchObject({ version: '1.0.0', notes: ['One', 'Two', 'Three', 'Four', 'Five'] })
  await control.check(true)
  expect(fake.downloadUpdate).toHaveBeenCalledTimes(1)
  expect(fake.quitAndInstall).not.toHaveBeenCalled()
  expect(fake.autoInstallOnAppQuit).toBe(true)
  await control.install()
  expect(confirm).not.toHaveBeenCalled()
  expect(fake.quitAndInstall).toHaveBeenCalledOnce()
})

it('keeps the download ready after Later and installs on normal quit', async () => {
  const { fake, control, installOnExit } = setup()
  await control.check()
  await vi.advanceTimersByTimeAsync(6 * 3600_000 + 10_000)
  expect(control.read('en').status).toBe('ready')
  expect(fake.quitAndInstall).not.toHaveBeenCalled()
  expect(installOnExit).not.toHaveBeenCalled()
  fake.emit('quit')
  expect(installOnExit).toHaveBeenCalledOnce()
})

it('requires confirmation before interrupting a teammate', async () => {
  const { fake, control, confirm } = setup(false, true)
  await control.check()
  await control.install()
  expect(fake.quitAndInstall).not.toHaveBeenCalled()
  confirm.mockResolvedValue(true)
  await control.install()
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(fake.quitAndInstall).toHaveBeenCalledOnce()
})

it('offers only the allowlisted download page on unsigned Macs', async () => {
  const { fake, control } = setup(true)
  await control.check(true)
  expect(control.read('en')).toMatchObject({ status: 'manual', version: '1.0.0' })
  await control.install()
  expect(fake.autoDownload).toBe(false)
  expect(fake.autoInstallOnAppQuit).toBe(false)
  expect(fake.downloadUpdate).not.toHaveBeenCalled()
  expect(fake.quitAndInstall).not.toHaveBeenCalled()
  expect(allowedHelpPage(helpPages.updates)).toBe(true)
  expect(allowedHelpPage(helpPages.updates + '?next=other')).toBe(false)
})

it('times out at 30 seconds and ignores a late response, even when a button check joined startup', async () => {
  const { fake, control } = setup()
  fake.checkForUpdates.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve(available), 31_000)))
  const pending = control.check()
  await control.check(true)
  await vi.advanceTimersByTimeAsync(29_999)
  expect(control.read('en').status).toBe('checking')
  await vi.advanceTimersByTimeAsync(1)
  await pending
  expect(control.read('en')).toEqual({ status: 'error' })
  await vi.advanceTimersByTimeAsync(1000)
  expect(fake.downloadUpdate).not.toHaveBeenCalled()
  expect(fake.checkForUpdates).toHaveBeenCalledOnce()
})

it.each(['checkForUpdates', 'downloadUpdate'] as const)('keeps %s failures silent unless asked', async method => {
  const { fake, control } = setup()
  fake[method].mockRejectedValue(Error('private diagnostic'))
  await control.check()
  expect(control.read('en')).toEqual({ status: 'idle' })
  await control.check(true)
  expect(control.read('en').status).toBe('error')
  expect(JSON.stringify(control.read('en'))).not.toContain('private diagnostic')
  if (method === 'downloadUpdate') expect(control.read('en').version).toBe(info.version)
})

it('only simulates updates without a packaged updater', async () => {
  vi.stubEnv('LAOBANHAO_UPDATE_TEST', 'ready')
  vi.stubEnv('LAOBANHAO_UPDATE_INSTALL_REQUESTED', '')
  const test = updates(undefined, false, vi.fn(), () => false, vi.fn())
  expect(test.read('zh-TW').notes).toHaveLength(2)
  expect(test.read('en').version).toBe('9.9.9')
  await test.install()
  expect(process.env.LAOBANHAO_UPDATE_INSTALL_REQUESTED).toBe('1')
  expect(setup().control.read('en').status).toBe('idle')
})
