// @vitest-environment jsdom

import { runInNewContext } from 'node:vm'
import { beforeEach, expect, it, vi } from 'vitest'
import { readChannel, setSwitch } from '../../src/main/lineSetup'
import { lineSetupGuard } from '../../src/main/lineSetupGuard'
import { channelId, secret } from '../lineFake'
import { defineControls, messagingApi, response } from '../lineManager'

vi.mock('electron', () => ({}))

it('allows only LINE sites and recognizes account paths only on the manager', () => {
  const guard = lineSetupGuard(true, 'http://127.0.0.1:8090')
  expect(guard.origin).toBe('https://manager.line.biz')
  for (const site of ['line.me', 'access.line.me', 'line.biz', 'account.line.biz', 'a.b.line.biz'])
    expect(guard.allowed('https://' + site + '/')).toBe(true)
  for (const url of ['http://127.0.0.1:8090', 'https://localhost', 'http://line.biz', 'https://line.biz.evil.tw',
    'https://evil-line.me', 'https://xn--bcher-kva.line.biz', 'https://evil@line.me', 'https://@line.biz',
    'https://line.me@evil.tw', 'https://line.biz\\@evil.tw', 'file:///line.biz', 'javascript:alert(0)'])
    expect(guard.allowed(url), url).toBe(false)
  for (const id of ['@haru', 'haru', '@a_b.c-D', 'z'.repeat(64)])
    expect(guard.account(guard.origin + '/account/' + id + '/home')).toBe(id)
  for (const path of ['/account/', '/account/@', '/account/@bad!', '/account/' + 'z'.repeat(65)])
    expect(guard.account(guard.origin + path)).toBeUndefined()
  expect(guard.account('https://account.line.biz/account/@haru')).toBeUndefined()
})

it('allows LINE subframes and limits reCAPTCHA to subframes on exact HTTPS origins', () => {
  const guard = lineSetupGuard(true)
  expect(guard.allowedSubframe('https://account.line.biz/login')).toBe(true)
  for (const url of ['https://www.google.com/recaptcha/api2/anchor?k=test', 'https://www.recaptcha.net:443/recaptcha/']) {
    expect(guard.allowedSubframe(url), url).toBe(true)
    expect(guard.allowed(url), url).toBe(false)
  }
  for (const url of ['https://google.com', 'https://www.google.com.evil.example', 'https://xn--bcher-kva.google.com',
    'https://xn--bcher-kva.line.biz', 'http://www.google.com', 'https://www.google.com:8443',
    'https://user@www.google.com', 'https://@www.google.com', 'https://www.google.com.'])
    expect(guard.allowedSubframe(url + '/recaptcha/x'), url).toBe(false)
})

it('rejects Google paths outside the normalized /recaptcha/ subtree', () => {
  const guard = lineSetupGuard(true)
  for (const path of ['/', '/search', '/recaptcha', '/recaptcha-fake/', '/Recaptcha/', '/recaptcha%2Fx',
    '/search?q=/recaptcha/', '/recaptcha/../search', '/recaptcha/%2e%2e/search'])
    expect(guard.allowedSubframe('https://www.google.com' + path), path).toBe(false)
})

it('adds only the specified unpackaged loopback origin', () => {
  const origin = 'http://127.0.0.1:8090'
  const guard = lineSetupGuard(false, origin)
  expect(guard.origin).toBe(origin)
  expect(guard.account(origin + '/account/@haru')).toBe('@haru')
  expect(guard.allowed('http://127.0.0.1:8091')).toBe(false)
  expect(guard.allowed('http://localhost:8090')).toBe(false)
  for (const flag of [origin + '/other', 'https://example.com', 'http://localhost:8090', 'http://127.0.0.1:99999'])
    expect(lineSetupGuard(false, flag).origin).toBe('https://manager.line.biz')
})

it('confines the extra test origin to unpackaged loopback subframes', () => {
  const origin = 'http://127.0.0.1:8090'
  const frame = 'http://127.0.0.1:8091'
  const flag = origin + ',' + frame
  const guard = lineSetupGuard(false, flag)
  expect(guard.allowed(origin)).toBe(true)
  expect(guard.allowedSubframe(origin)).toBe(true)
  expect(guard.allowedSubframe(frame + '/anchor')).toBe(true)
  expect(guard.allowed(frame)).toBe(false)
  expect(guard.allowedSubframe('http://127.0.0.1:8092')).toBe(false)
  expect(lineSetupGuard(true, flag).allowedSubframe(frame)).toBe(false)
  expect(lineSetupGuard(false, ',' + frame).allowedSubframe(frame)).toBe(false)
  expect(lineSetupGuard(false, flag + ',http://127.0.0.1:8092').allowedSubframe(frame)).toBe(false)
  for (const other of ['https://example.com', 'http://localhost:8091', frame + '/path'])
    expect(lineSetupGuard(false, origin + ',' + other).allowedSubframe(other)).toBe(false)
})

const save = vi.fn()
defineControls(save)
Element.prototype.checkVisibility = function () { return !this.closest('[hidden]') }
beforeEach(() => {
  save.mockClear()
  document.body.innerHTML = response
})

function read(html: string) {
  document.body.innerHTML = html
  return runInNewContext('(' + readChannel.toString() + ')()', { document })
}

it('reads the channel values beside the copy buttons', () => {
  expect(read(messagingApi)).toEqual({ channelId, secret })
})

it('reads only visible, labeled values in the same section, including a read-only input', () => {
  const id = '<section><div> CHANNEL ID </div><div hidden>88888</div><div>' + channelId + '</div></section>'
  const field = (value: string) => id + '<section><div>Channel secret</div>' + value + '</section><div>' + secret + '</div>'
  expect(read('<button>啟用 Messaging API</button>')).toBeUndefined()
  expect(read(field(''))).toBeUndefined()
  expect(read(field('<input readonly value="' + secret + '">'))).toEqual({ channelId, secret })
  for (const attrs of ['', 'readonly type=password', 'readonly autocomplete=one-time-code'])
    expect(read(field('<input ' + attrs + ' value="' + secret + '">'))).toBeUndefined()
})

function run(target: 'webhook' | 'manual', click = true) {
  const setTimeout = (done: () => void, ms: number) => { expect(ms).toBe(300); done() }
  return runInNewContext('(' + setSwitch.toString() + ')(target, click)', { document, setTimeout, target, click })
}
const host = () => document.querySelector('shared-switch[disabled]')!
const webhook = () => host().shadowRoot!.querySelector('input')!
const manual = () => document.querySelector<HTMLInputElement>('input[value=MANUAL]')!
const auto = () => document.querySelector<HTMLInputElement>('input[value=AUTO_RESPONSE]')!

it('enables Webhook once and verifies the shadow input on a fresh read', async () => {
  const input = webhook()
  input.disabled = false
  expect(await run('webhook', false)).toBe('missing')
  expect(await run('webhook')).toBe('changed')
  expect(input.checked).toBe(true)
  expect(await run('webhook', false)).toBe('ok')
  expect(save.mock.calls).toEqual([['/hook/true']])
})

it('leaves a disabled Webhook for retry', async () => {
  expect(await run('webhook')).toBe('disabled')
  expect(save).not.toHaveBeenCalled()
})

it('leaves an enabled Webhook on', async () => {
  webhook().checked = true
  expect(await run('webhook')).toBe('ok')
  expect(save).not.toHaveBeenCalled()
})

it('refuses two switches next to one Webhook label', async () => {
  webhook().disabled = false
  host().after(document.createElement('shared-switch'))
  expect(await run('webhook')).toBe('missing')
  expect(save).not.toHaveBeenCalled()
})

it('selects MANUAL and verifies the replacement radio pair', async () => {
  const old = manual()
  expect(auto().checked).toBe(true)
  expect(await run('manual', false)).toBe('missing')
  expect(await run('manual')).toBe('changed')
  expect(manual()).not.toBe(old)
  expect(old.checked).toBe(false)
  expect(auto().checked).toBe(false)
  expect(await run('manual', false)).toBe('ok')
  expect(save.mock.calls).toEqual([['/auto/false']])
})

it('leaves MANUAL selected', async () => {
  manual().checked = true
  expect(await run('manual')).toBe('ok')
  expect(save).not.toHaveBeenCalled()
})

it.each(['missing', 'mismatched'])('refuses a %s radio pair', async problem => {
  if (problem === 'missing') auto().remove()
  else auto().name = 'another'
  expect(await run('manual')).toBe('missing')
  expect(save).not.toHaveBeenCalled()
})

it.each(['<dialog open></dialog>', '<div role="dialog"></div>', '<div role="alertdialog"></div>'])(
  'stops before clicking when a dialog is visible: %s', async html => {
    webhook().disabled = false
    document.body.insertAdjacentHTML('beforeend', html)
    expect(await run('manual')).toBe('dialog')
    expect(await run('webhook')).toBe('dialog')
    expect(save).not.toHaveBeenCalled()
  })

it('leaves a dialog opened by the click to the owner', async () => {
  save.mockImplementationOnce(() => document.body.insertAdjacentHTML('beforeend', '<dialog open></dialog>'))
  expect(await run('manual')).toBe('dialog')
  expect(save).toHaveBeenCalledOnce()
})
