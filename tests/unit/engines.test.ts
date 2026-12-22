import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { spawn } from 'node:child_process'
import { expect, it, vi } from 'vitest'
import { validModelName } from '../../src/shared/model'
import { allowedHelpPage, deepseek, detectEngines, runEngine, toolSearch } from '../../src/main/engines'

const call = { prompt: 'input $(foo) "a b"', cwd: '/app data/workdir', demo: () => 'example', key: () => 'fixture' }
function mockChild() {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(),
  })
  return { child, start: vi.fn(() => child) as unknown as typeof spawn }
}
const tools = { windows: false, path: '/tools', find: (name: string) => '/tools/' + name }

it('finds an executable outside a minimal PATH and passes the extended path to children', () => {
  const search = toolSearch('darwin', { PATH: '/usr/bin', HOME: '/home/test' }, (file) =>
    file === '/home/test/.npm-global/bin/claude',
  )
  expect(search.find('claude')).toBe('/home/test/.npm-global/bin/claude')
  expect(search.path.split(':')).toEqual([
    '/usr/bin', '/opt/homebrew/bin', '/usr/local/bin', '/home/test/.local/bin',
    '/home/test/.npm-global/bin', '/home/test/.bun/bin',
  ])
})
it('resolves Windows shims and quotes only the path and fixed arguments for cmd.exe', async () => {
  const env = { Path: 'C:\\Windows', APPDATA: 'C:\\My Data', LOCALAPPDATA: 'C:\\Local' }
  const shim = 'C:\\My Data\\npm\\codex.cmd'
  const exe = 'C:\\Local\\Programs\\claude.exe'
  const search = toolSearch('win32', env, (file) => file === shim || file === exe)
  expect(search.find('codex')).toBe(shim)
  expect(search.find('claude')).toBe(exe)
  const { child, start } = mockChild()
  const result = runEngine('chatgpt', call, start, search)
  expect(start).toHaveBeenCalledWith(
    'cmd.exe', ['/d', '/s', '/c', '""' + shim + '" exec --skip-git-repo-check --ignore-user-config -c project_doc_max_bytes=0 -"'],
    expect.objectContaining({ shell: false, windowsVerbatimArguments: true,
      env: expect.objectContaining({ PATH: 'C:\\Windows;C:\\My Data\\npm;C:\\Local\\Programs' }) }),
  )
  expect(child.stdin.read().toString()).toBe(call.prompt)
  child.stdout.write('ok')
  child.emit('close', 0)
  await expect(result).resolves.toBe('ok')
})
it('reports a missing tool without launching anything', async () => {
  const { start } = mockChild()
  await expect(runEngine('claude', call, start, { ...tools, find: () => undefined }))
    .rejects.toMatchObject({ kind: 'engineMissing' })
  expect(start).not.toHaveBeenCalled()
})
it('detects binaries and stored keys independently', () => {
  expect(detectEngines(false, (s) => (s === 'agy' ? s : undefined))).toEqual({
    demo: true,
    antigravity: true,
    claude: false,
    chatgpt: false,
    deepseek: false,
  })
  expect(detectEngines(true, () => undefined).deepseek).toBe(true)
})
it('runs the demo without spawning', async () => {
  const { start } = mockChild()
  expect(await runEngine('demo', call, start)).toBe('example')
  expect(start).not.toHaveBeenCalled()
})
it.each([
  ['claude', 'claude', ['-p', '--setting-sources', 'project']],
  ['chatgpt', 'codex', ['exec', '--skip-git-repo-check', '--ignore-user-config', '-c', 'project_doc_max_bytes=0', '-']],
  ['antigravity', 'agy', ['-p']],
] as const)('runs %s in the supplied workdir with fixed arguments and sends the prompt only on stdin', async (id, binary, args) => {
  const { child, start } = mockChild()
  const promise = runEngine(id, call, start, tools)
  expect(start).toHaveBeenCalledWith(
    '/tools/' + binary,
    args,
    expect.objectContaining({ cwd: call.cwd, shell: false, env: expect.objectContaining({ PATH: tools.path }) }),
  )
  expect(child.stdin.read().toString()).toBe(call.prompt)
  expect(child.stdin.writableEnded).toBe(true)
  child.stdout.write('output\n')
  child.emit('close', 0)
  expect(await promise).toBe('output')
})
it('keeps provider diagnostics out of failures', async () => {
  const { child, start } = mockChild()
  const result = runEngine('claude', call, start, tools)
  child.stderr.write('private diagnostic')
  child.emit('close', 1)
  await expect(result).rejects.toThrow(/^engineProvider$/)
})
it('kills a hung provider after five minutes', async () => {
  vi.useFakeTimers()
  try {
    const { child, start } = mockChild()
    const result = runEngine('chatgpt', call, start, tools)
    vi.advanceTimersByTime(300000)
    await expect(result).rejects.toMatchObject({ kind: 'engineTimeout' })
    expect(child.kill).toHaveBeenCalledWith('SIGKILL')
  } finally {
    vi.useRealTimers()
  }
})
it('uses the DeepSeek chat endpoint, key and message format with fake fetch', async () => {
  const request = vi.fn(async (_url: unknown, _opts?: RequestInit) =>
    Response.json({ choices: [{ message: { content: 'reply' } }] }),
  )
  expect(await deepseek(call, request)).toBe('reply')
  const [url, opts] = request.mock.calls[0]
  expect(url).toBe('https://api.deepseek.com/chat/completions')
  expect(opts?.method).toBe('POST')
  expect(opts?.headers).toMatchObject({ Authorization: 'Bearer fixture' })
  expect(JSON.parse(String(opts?.body))).toEqual({
    model: 'deepseek-chat',
    messages: [{ role: 'user', content: call.prompt }],
  })
})
it('distinguishes empty, unauthorized, unavailable and timed out DeepSeek replies', async () => {
  const fail = (request: typeof fetch) => expect(deepseek(call, request)).rejects
  await fail(async () => Response.json({})).toMatchObject({ kind: 'engineEmpty' })
  await fail(async () => new Response(null, { status: 401 })).toMatchObject({ kind: 'engineKey' })
  await fail(async () => new Response(null, { status: 503 })).toMatchObject({ kind: 'engineProvider' })
  await fail(async () => { throw new DOMException('', 'TimeoutError') }).toMatchObject({ kind: 'engineTimeout' })
})

it.each([
  [0, 'warning', 'engineEmpty'],
  [1, '', 'engineProvider'],
  [1, 'Please sign in', 'engineSignIn'],
] as const)('classifies exit %i with stderr "%s"', async (code, diagnostic, kind) => {
  const { child, start } = mockChild()
  const result = runEngine('claude', call, start, tools)
  child.stderr.write(diagnostic)
  child.emit('close', code)
  await expect(result).rejects.toMatchObject({ kind })
})

it('allows only official setup pages', () => {
  for (const url of ['https://claude.ai/download', 'https://openai.com/codex/', 'https://chatgpt.com/codex',
    'https://platform.deepseek.com/api_keys', 'https://antigravity.google/download'])
    expect(allowedHelpPage(url)).toBe(true)
  for (const url of ['http://claude.ai/download', 'https://claude.ai.example.com/download',
    'https://claude.ai@evil.example/download', 'file:///tmp/a', 'javascript:alert(1)', 'https://example.org'])
    expect(allowedHelpPage(url)).toBe(false)
})


it('accepts only well-formed model names up to 64 characters', () => {
  for (const value of ['opus', 'gpt-6.2-sol', 'deepseek/deepseek-v4.1-flash', 'a'.repeat(64)])
    expect(validModelName(value)).toBe(true)
  for (const value of ['a b', 'a"b', "a'b", 'a;b', '-a', 'a'.repeat(65), 'a\n', null])
    expect(validModelName(value)).toBe(false)
})

it.each([
  ['claude', 'opus', ['--model', 'opus', '-p', '--setting-sources', 'project']],
  ['chatgpt', 'gpt-6.2-sol', ['exec', '--skip-git-repo-check', '--ignore-user-config', '-c',
    'project_doc_max_bytes=0', '--model', 'gpt-6.2-sol', '-']],
  ['antigravity', 'gemini-test', ['--model', 'gemini-test', '-p']],
] as const)('passes %s a model as a separate argument', async (id, model, args) => {
  const { child, start } = mockChild()
  const result = runEngine(id, { ...call, model }, start, tools)
  expect(start).toHaveBeenCalledWith(expect.any(String), args, expect.objectContaining({ shell: false }))
  child.stdout.write('ok')
  child.emit('close', 0)
  await expect(result).resolves.toBe('ok')
})

it('passes a custom DeepSeek model in the JSON request', async () => {
  const model = 'deepseek/deepseek-v4.1-flash'
  const request = vi.fn(async (_url: unknown, init?: RequestInit) => {
    expect(JSON.parse(String(init?.body)).model).toBe(model)
    return Response.json({ choices: [{ message: { content: 'ok' } }] })
  })
  await expect(deepseek({ ...call, model }, request)).resolves.toBe('ok')
  expect(request).toHaveBeenCalledOnce()
})
