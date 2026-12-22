import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import { helpPages, validModelName } from '../shared/model'
import type { Availability, Engine, Failure } from '../shared/model'

export function safeBase(value: string) {
  const url = new URL(value)
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
  if (url.username || url.password || (url.protocol !== 'https:' && !(local && url.protocol === 'http:')))
    throw Error('Invalid service URL')
  return url
}

export function allowedHelpPage(url: string, site = '') {
  if (/^https:\/\/manager\.line\.biz\/account\/@[a-zA-Z0-9._-]+\/setting\/response$/.test(url)) return true
  if (Object.values(helpPages).includes(url) || url === 'https://chatgpt.com/codex') return true
  try {
    return !!site && safeBase(url).origin === safeBase(site).origin
  } catch {
    return false
  }
}

const commands = {
  claude: { binary: 'claude', args: ['-p', '--setting-sources', 'project'] },
  chatgpt: { binary: 'codex', args: ['exec', '--skip-git-repo-check', '--ignore-user-config', '-c', 'project_doc_max_bytes=0', '-'] },
  antigravity: { binary: 'agy', args: ['-p'], experimental: true },
}
const timeout = 300_000 // ceiling: each provider has five minutes to respond.
export class EngineError extends Error {
  constructor(readonly kind: Failure['kind']) {
    super(kind)
  }
}
function statFile(file: string) {
  return statSync(file, { throwIfNoEntry: false })?.isFile()
}
function executable(file: string) {
  try {
    accessSync(file, constants.X_OK)
    return statSync(file).isFile()
  } catch {
    return false
  }
}

export function toolSearch(platform = process.platform, env = process.env, canRun = executable) {
  const windows = platform === 'win32'
  const { delimiter, join, isAbsolute } = windows ? win32 : posix
  const dirs = (env.PATH ?? env.Path ?? '').split(delimiter).filter(isAbsolute)
  if (windows) {
    if (env.APPDATA) dirs.push(join(env.APPDATA, 'npm'))
    if (env.LOCALAPPDATA) dirs.push(join(env.LOCALAPPDATA, 'Programs'))
  } else {
    const home = env.HOME || homedir()
    dirs.push('/opt/homebrew/bin', '/usr/local/bin', join(home, '.local/bin'),
      join(home, '.npm-global/bin'), join(home, '.bun/bin'))
  }
  const paths = new Set(dirs.filter(isAbsolute))
  function find(name: string) {
    for (const dir of paths) {
      for (const ext of windows ? ['.exe', '.cmd'] : ['']) {
        const file = join(dir, name + ext)
        if (canRun(file)) return file
      }
    }
  }
  return { windows, path: [...paths].join(delimiter), find }
}

export function detectEngines(saved: boolean, find = toolSearch().find): Availability {
  return {
    demo: true,
    deepseek: saved,
    claude: !!find(commands.claude.binary),
    chatgpt: !!find(commands.chatgpt.binary),
    antigravity: !!find(commands.antigravity.binary),
  }
}

type Call = { model?: string; prompt: string; cwd: string; demo: () => string; key: () => string; builtin?: () => Promise<string> }
function command(
  { binary, args }: (typeof commands)[keyof typeof commands],
  { prompt, cwd, model }: Call,
  start: typeof spawn,
  tools: ReturnType<typeof toolSearch>,
) {
  let file = tools.find(binary)
  if (!file) throw new EngineError('engineMissing')
  let shim = tools.windows && file.endsWith('.cmd')
  if (model) {
    const flags = ['--model', model]
    args = binary === 'codex' ? [...args.slice(0, -1), ...flags, '-'] : [...flags, ...args]
    if (shim) {
      // Bypass the npm batch wrapper so model names are never interpreted by cmd.exe.
      const modules = win32.join(win32.dirname(file), 'node_modules')
      if (binary === 'claude') {
        const current = win32.join(modules, '@anthropic-ai/claude-code/bin/claude.exe')
        const legacy = win32.join(modules, '@anthropic-ai/claude-code/cli.js')
        if (executable(current)) file = current
        else if (statFile(legacy)) {
          file = tools.find('node')
          args = [legacy, ...args]
        } else file = undefined
      } else if (binary === 'codex') {
        const script = win32.join(modules, '@openai/codex/bin/codex.js')
        file = statFile(script) ? tools.find('node') : undefined
        args = [script, ...args]
      }
      if (!file || !file.toLowerCase().endsWith('.exe')) throw new EngineError('engineMissing')
      shim = false
    }
  }
  // /s strips the outer quotes, leaving the shim path quoted even when it contains spaces.
  const argv = shim ? ['/d', '/s', '/c', '""' + file + '" ' + args.join(' ') + '"'] : args
  return new Promise<string>((resolve, reject) => {
    const child = start(shim ? 'cmd.exe' : file, argv, {
      cwd,
      env: { ...process.env, PATH: tools.path },
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: shim,
      stdio: 'pipe',
    })
    let out = '',
      stderr = ''
    const timer = setTimeout(() => {
      reject(new EngineError('engineTimeout'))
      child.kill('SIGKILL')
    }, timeout)
    child.stdout!.setEncoding('utf8').on('data', (data) => {
      out += data
    })
    child.stderr!.setEncoding('utf8').on('data', (data) => {
      stderr += data
    })
    child.once('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      reject(new EngineError(error.code === 'ENOENT' ? 'engineMissing' : 'engineProvider'))
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) {
        const login = /sign[ -]?in|log[ -]?in|not logged in|unauthorized|authentication required/i.test(stderr)
        reject(new EngineError(login ? 'engineSignIn' : 'engineProvider'))
      } else if (!out.trim()) reject(new EngineError('engineEmpty'))
      else resolve(out.trim())
    })
    // A tool may exit before reading stdin. Its close event carries the failure reason.
    child.stdin!.on('error', () => {}).end(prompt)
  })
}

export async function deepseek({ prompt, key, model }: Call, request = fetch): Promise<string> {
  const signal = AbortSignal.timeout(timeout)
  try {
    const res = await request('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key() },
      body: JSON.stringify({ model: model ?? 'deepseek-chat', messages: [{ role: 'user', content: prompt }] }),
    })
    if (res.status === 401 || res.status === 403) throw new EngineError('engineKey')
    if (!res.ok) throw new EngineError('engineProvider')
    const body = await res.json()
    const result = body?.choices?.[0]?.message?.content
    if (typeof result !== 'string' || !result.trim()) throw new EngineError('engineEmpty')
    return result.trim()
  } catch (error) {
    if (error instanceof EngineError) throw error
    throw new EngineError(signal.aborted || (error instanceof Error && error.name === 'TimeoutError')
      ? 'engineTimeout' : 'engineProvider')
  }
}
export async function runEngine(id: Engine, call: Call, start = spawn, tools = toolSearch()): Promise<string> {
  if (call.model !== undefined && !validModelName(call.model)) throw new EngineError('engineProvider')
  if (id === 'demo') {
    await new Promise((resolve) => setTimeout(resolve, 300))
    return call.demo()
  }
  if (id === 'builtin') {
    if (!call.builtin) throw new EngineError('engineMissing')
    return call.builtin()
  }
  if (id === 'deepseek') return deepseek(call)
  return command(commands[id], call, start, tools)
}
