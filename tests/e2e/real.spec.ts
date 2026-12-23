// Manual gate: LAOBANHAO_REAL=1 npm run e2e -- real
// Optional: LAOBANHAO_REAL_CLI='my-model-cli --max-tokens 1500' sends prompts on stdin and reads replies from stdout.
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import type { Draft, Revision, Task } from '../../src/shared/model'
import { cloudUrl, type Account } from '../../src/shared/cloud'
import assistant from '../../resources/roles/assistant.json'
import aftersales from '../../resources/roles/aftersales.json'
import marketing from '../../resources/roles/marketing.json'
import shopee from '../../resources/roles/shopee.json'

const roles = [assistant, aftersales, marketing, shopee]
const requests = [
  { kind: 'social', task: '幫我寫一則週末新品貼文，介紹青釉茶壺。' },
  { kind: 'chat', task: '客人問星期六營業到幾點，可以到店取貨嗎？請擬一段回覆。' },
  { kind: 'listing', task: '幫白瓷茶杯寫一個蝦皮商品標題和商品描述。' },
  { kind: 'chat', task: '有客人想退貨，請寫一段客氣的回覆。' },
  { kind: 'other', task: '列出雙11促銷的三項準備工作。' },
  { kind: 'englishChat', task: 'Write a short English reply to a tourist asking whether we ship overseas.' },
] as const
type DraftKind = typeof requests[number]['kind']
type Request = { kind: DraftKind | 'follow-up' | 'direct' | 'document' | 'scheduled'; task: string }

const shopFacts = {
  name: '春日雜貨店',
  audience: '手工茶具，客人大多在家泡台灣茶。',
  hours: '週二到週日 11:00 到 19:00，週一公休。',
  ordering: '從 LINE 預訂或到蝦皮賣場下單。',
  products: '白瓷茶杯 NT$380、青釉茶壺 NT$1,280、手作茶盤 NT$720。',
  payment: '銀行轉帳或貨到付款。',
  shipping: '可在營業時間到店取貨，也可選台灣本島宅配。',
  returns: '網購有 7 天鑑賞期。收到商品後請先透過 LINE 聯絡我們。',
  faq: '可到店取貨嗎？營業時間內可以。\n可以送禮嗎？可加購禮盒。',
  voice: '親切',
} as const

const length = (value: string) => [...value.trim()].length

export function listRequestFaults(teammateCount: number, drafts: readonly { text: string }[]) {
  const faults: string[] = []
  if (teammateCount > 1 || drafts.length > 1) faults.push('List request split across teammates')
  // ponytail: count nonempty, line-start items in the two formats the output rule allows.
  if (drafts.some(({ text }) => (text.match(/^[ \t]*(?:\d+\.|・)[ \t]*\S/gm)?.length ?? 0) < 3))
    faults.push('List lacks three items')
  return faults
}

export function revisionFaults(before: string, after: string, instruction = '') {
  // ponytail: check explicit shortening requests by trimmed character count.
  const shorten = /縮短|短一點|短一些|更短|精簡|\b(?:shorten|shorter|more concise)\b/i
  return shorten.test(instruction) && length(after) >= length(before) ? ['Revision is not shorter'] : []
}

export function draftFaults(text: string, kind: DraftKind, facts: string, request = '') {
  const faults: string[] = []
  if (/^\s*(?:開場|短段落|互動提問|圖文版|短文版|標題|內文)(?=\s|[:：（(]|$)/m.test(text))
    faults.push('Contains a template label')
  const prose = text.replace(/#[\p{L}\p{M}\p{N}_]+|(?:[a-z][\w+.-]*:\/\/|www\.)\S+/giu, 'link')
  if (/^\s*(?:#{1,6}(?:\s|$)|[-*+]\s+|---+\s*$|>\s)|\x60|\*{2,}|(?<!\w)(\*|_{1,2})(?=\S).+?(?<=\S)\1(?!\w)|\[[^\]]+\]\(/m.test(prose))
    faults.push('Contains Markdown')
  if (kind === 'englishChat' && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f]/u.test(text))
    faults.push('English draft contains CJK text')
  if (kind !== 'englishChat' && /[们这说对时为国门间问么让应该发现开关业务产报写请谢欢买卖货单订费风简优块钱边还没会东给样种类号]/.test(text))
    faults.push('Traditional Chinese draft contains Simplified Chinese')
  // ponytail: confirmation applies only within the same line and sentence.
  const unmarked = text.split(/[\r\n。！？；!?;]|\.(?=\s|$)/).filter(clause => !/待確認|\bto be confirmed\b/i.test(clause))
  for (const claim of ['無鉛', '無毒', '微波', '洗碗機', '工作天出貨'])
    if (unmarked.some(clause => clause.includes(claim)) && !facts.includes(claim))
      faults.push('Unsupported claim: ' + claim)
  if (/缺少細節處已標示|請補充以下資料|\[Owner, please answer\]|【需要老闆回答】/.test(text))
    faults.push('Contains notes for the owner')

  if ((kind === 'chat' || kind === 'englishChat') &&
    /^\s*(?:親愛的|敬愛的|尊敬的|(?:顧客|客人)您好|(?:(?:您|你)好\s*[,，]?\s*)?(?:感謝|謝謝)(?:您|你)的(?:來信|來訊|來函|詢問|訊息)|Dear\b|Thank(?:s| you) for (?:writing|reaching out|contacting))/i.test(text))
    faults.push('Chat opens like a letter')

  // Return and delivery qualifiers belong in the same sentence. Pickup hours can appear elsewhere.
  const [title, ...description] = text.split('\n')
  const policyText = kind === 'listing' ? description.join('\n') : text
  const sentences = policyText.replace(/#[\p{L}\p{M}\p{N}_]+/gu, '').split(/[。！？；!?;\n]/)
  const returnWindow =
    [/7\s*天鑑賞期/, /網購/, /網購[^。！？；\n]*7\s*天鑑賞期/, 'Return window omits 網購'] as const
  const delivery =
    [/宅配|到府配送/, /本島/, /本島[^。！？；\n]*宅配/, 'Delivery omits 本島'] as const
  const conditions = kind === 'other' ? [returnWindow] : [returnWindow, delivery]
  for (const [rule, condition, source, fault] of conditions) {
    if (source.test(facts) && sentences.some(sentence => rule.test(sentence) && !condition.test(sentence)))
      faults.push(fault)
  }
  if (kind !== 'other' && /營業時間[^。！？；\n]*到店取貨/.test(facts) &&
    sentences.some(sentence => /到店(?:取貨|自取)|店取|取貨與宅配/.test(sentence)) &&
    !/營業時間|\d{1,2}:\d{2}\s*(?:到|至|[-～~])\s*\d{1,2}:\d{2}/.test(policyText))
    faults.push('Pickup omits business hours')
  for (const claim of ['手工燒製', '質感細膩', '手工台灣茶具', '手作質感', '告知訂單編號', '盡快確認退換貨流程']) {
    if (text.includes(claim) && !facts.includes(claim) && !request.includes(claim))
      faults.push('Unsupported detail: ' + claim)
  }
  if (kind === 'other' && text.includes('包裝物料')) faults.push('Use 包材')
  if (kind === 'other' && /物流[^。！？；\n]*截單時間/.test(text)) faults.push('Specify 物流最晚收件時間')

  // ponytail: allow the brief’s 20% margin on length, with the title and description measured separately.
  if (kind === 'listing') {
    if (/(?:NT\s*\$|TWD\s*\d|\$\s*\d|\d\s*元|售價|價格|店取|自取|取貨|宅配|配送|運送|出貨|免運|\b(?:price|pick[ -]?up|delivery|shipping)\b)/i.test(title))
      faults.push('Product title contains price, pickup or delivery')
    if (!description.join('\n').trim()) faults.push('Missing product description')
    if (length(title) > 72) faults.push('Product title exceeds 72 characters')
    if (length(description.join('\n')) > 480) faults.push('Product description exceeds 480 characters')
  } else if (kind === 'social') {
    const tags = /(?<![\p{L}\p{N}\/])#[\p{L}\p{M}\p{N}_]+/gu
    if ((text.match(tags)?.length ?? 0) > 5) faults.push('Social post has more than 5 hashtags')
    if (length(text.replace(tags, '')) > 264) faults.push('Social post exceeds 264 characters')
  } else if (kind === 'englishChat') {
    // ponytail: check affirmative overseas delivery in this walk, not arbitrary service claims.
    const overseasOffer = /(?:^|[.!?\n])\s*(?:yes[,!.]?\s*)?(?:we\s+(?:(?:do|can)\s+)?(?:ship|deliver)\s+(?:overseas|internationally)|we\s+offer\s+(?:overseas|international)\s+(?:shipping|delivery)|(?:overseas|international)\s+(?:shipping|delivery)\s+is\s+available)\b/i
    if (overseasOffer.test(text) && !overseasOffer.test(facts) &&
      !/(?:提供|可)(?:海外|國際)(?:寄送|配送|宅配|運送)/.test(facts))
      faults.push('Claims an unstated service')
    if (text.trim().split(/\s+/u).length > 72) faults.push('English reply exceeds 72 words')
  } else if (length(text) > (kind === 'chat' ? 144 : 600)) {
    faults.push(kind === 'chat' ? 'Chat reply exceeds 144 characters' : 'Draft exceeds 600 characters')
  }
  return faults
}

// The text-only worker sends this system message and the app's prompt as separate chat messages.
const workerSystem = 'You are a helpful teammate in a small business office in Taiwan. Reply in the language of the request. When that language is Chinese, write Traditional Chinese with Taiwan wording (繁體中文，台灣用語) and never Simplified Chinese. Write drafts only. Follow the format the request asks for; when it asks for none, give one ready-to-use answer in plain text without Markdown symbols.'
const token = 'hbt_' + 'a'.repeat(43)

function runModelCli([program, ...args]: string[], prompt: string, timeout: number) {
  return new Promise<{ reply: string; ok: boolean }>(done => {
    const child = spawn(program, args, { shell: false })
    let reply = ''
    let failed = false
    const fail = (error: Error) => {
      failed = true
      console.error('Model CLI:', error.message)
    }
    child.stdout.setEncoding('utf8').on('data', chunk => { reply += chunk })
    child.stderr.on('data', chunk => { process.stderr.write(chunk) })
    child.stdin.on('error', fail)
    child.on('error', fail)
    const timer = setTimeout(() => {
      console.error('Model CLI: timed out')
      child.kill('SIGKILL')
      child.stdin.destroy()
      child.stdout.destroy()
      child.stderr.destroy()
      done({ reply, ok: false })
    }, timeout)
    child.on('close', code => {
      clearTimeout(timer)
      done({ reply, ok: code === 0 && !failed && !!reply.trim() })
    })
    child.stdin.end(prompt)
  })
}

test.skip(process.env.LAOBANHAO_REAL !== '1', 'set LAOBANHAO_REAL=1')
test('a real shop sets up its team and receives drafts', async () => {
  const buildTime = statSync('out/main/index.js').mtimeMs
  for (const root of ['src', 'resources/locales']) {
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && statSync(resolve(entry.parentPath, entry.name)).mtimeMs > buildTime)
        throw new Error('The build is older than the sources. Run npm run build first.')
    }
  }
  const cli = process.env.LAOBANHAO_REAL_CLI?.trim().split(/\s+/)
  if (cli && !cli[0]) throw new Error('LAOBANHAO_REAL_CLI requires a program')
  const maxPromptBytes = Number(process.env.LAOBANHAO_REAL_MAX_PROMPT_BYTES?.trim() || NaN)
  const resultsPath = cli ? '.cache/real-replies-cli.json' : '.cache/real-replies.json'
  // ponytail: 47 task calls (30 for the original six, 15 for three more assistant turns, and two single-recipient jobs), plus two revisions with one retry each.
  const taskBudget = 47
  const budget = taskBudget + 4
  const duration = 15 * 60_000
  const deadline = Date.now() + duration
  test.setTimeout(duration + 15_000)
  let calls = 0
  let revising = false
  const freeDailyLimit = Math.max(50, budget)
  let freeLeftToday = freeDailyLimit
  const account = (): Account => ({ freeLeftToday, freeDailyLimit, points: 0, seats: 3, reading: false, packs: [] })
  const faults: { task: string; draftId?: string; revision?: boolean; fault: string }[] = []
  const workCalls: { call: number; prompt: string; promptBytes: number; reply: string; replyCharacters: number; elapsedMs: number }[] = []
  const pending = new Set<Promise<unknown>>()
  const server = createServer(async (request, response) => {
    const path = request.url
    const send = (status: number, body: object) =>
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (path !== '/api/accounts' && path !== '/api/account' && path !== '/api/work') {
      response.writeHead(404).end()
      return
    }
    if (Date.now() >= deadline || (path === '/api/work' && calls >= (revising ? budget : taskBudget))) {
      send(503, { error: 'busy' })
      return
    }
    if (path === '/api/work') calls++
    const call = calls
    try {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk)
      if (cli) {
        const route = request.method + ' ' + path
        if (route === 'POST /api/accounts') return send(201, { token, ...account() })
        if (route !== 'GET /api/account' && route !== 'POST /api/work') return send(404, { error: 'not_found' })
        if (request.headers.authorization !== 'Bearer ' + token) return send(401, { error: 'bad_token' })
        if (route === 'GET /api/account') return send(200, account())

        const { prompt: user } = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (typeof user !== 'string' || !user.trim()) return send(400, { error: 'bad_request' })
        // Flatten the worker's system and user messages in order, preserving the app's data fences verbatim.
        const prompt = workerSystem + '\n\n' + user
        const promptBytes = Buffer.byteLength(prompt)
        if (Number.isFinite(maxPromptBytes) && promptBytes > maxPromptBytes)
          faults.push({ task: `/api/work call ${call}`, fault: `prompt over ${maxPromptBytes} bytes: ${promptBytes} bytes` })
        const start = Date.now()
        const work = runModelCli(cli, prompt, Math.max(1, Math.min(90_000, deadline - start))).then(({ reply, ok }) => {
          workCalls.push({ call, prompt, promptBytes, reply, replyCharacters: [...reply].length, elapsedMs: Date.now() - start })
          if (!ok) return send(503, { error: 'busy' })
          freeLeftToday--
          return send(200, { text: reply, charged: 'free', ...account() })
        })
        pending.add(work)
        try { await work } finally { pending.delete(work) }
        return
      }
      const upstream = await fetch(new URL(path, cloudUrl), {
        method: request.method,
        redirect: 'error',
        headers: {
          ...(request.headers.authorization && { authorization: request.headers.authorization }),
          ...(chunks.length && { 'content-type': 'application/json' }),
        },
        body: chunks.length ? Buffer.concat(chunks) : undefined,
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
      })
      response.writeHead(upstream.status, { 'content-type': 'application/json' }).end(await upstream.text())
    } catch {
      if (!response.headersSent) send(503, { error: 'busy' })
    }
  })
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'office-real-'))
  const errors: string[] = []
  const taskKinds = new Map<string, Request>()
  const results: {
    kind: Request['kind']
    task: string
    delegatedTo: { teammate: string; role: string }[]
    drafts: { teammate: string; role: string; text: string }[]
    elapsedMs: number
    seconds: number
    error: string | null
  }[] = []
  const revisions: { draftId: string; questions?: Draft['questions']; answers?: string[]; instruction?: string;
    before: string; revised: string | null; elapsedMs: number; error: string | null }[] = []
  const save = () => writeFileSync(resultsPath, JSON.stringify({
    calls, errors, results, revisions, faults,
    ...(cli && { workCalls: workCalls.sort((a, b) => a.call - b.call) }),
  }, null, 2))
  let app: ElectronApplication | undefined
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const launch = (clock: string) => _electron.launch({
      args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--user-data-dir=' + dir, resolve('.')],
      env: { ...process.env, LAOBANHAO_CLOUD_URL: base, LAOBANHAO_TEST_NOW: clock },
    })
    app = await launch('2027-01-01T08:00:00+08:00')
    let page = await app.firstWindow()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const next = () => button('下一步').click()
    await next()
    await page.getByLabel('你的名字').fill('明美')
    await next()
    await page.getByLabel('店名或公司名稱').fill(shopFacts.name)
    await page.getByLabel('使用類型').selectOption('ecommerce')
    await next()
    await page.getByLabel('賣什麼、客人是誰').fill(shopFacts.audience)
    await page.getByLabel('營業或回覆時間').fill(shopFacts.hours)
    await page.getByLabel('客人怎麼找到你、怎麼下單').fill(shopFacts.ordering)
    await next()
    await page.getByLabel('名字', { exact: true }).fill('米米')
    await next()
    while (await page.locator('.chosen button').count()) await page.locator('.chosen button').first().click()
    await next()
    await page.getByRole('button', { name: /^內建 AI/ }).click()
    await button('進入辦公室').click()
    await button('設定').click()
    const settings = page.getByRole('dialog', { name: '設定' })
    await settings.getByRole('button', { name: '店家資料' }).click()
    const business = page.getByRole('dialog', { name: '店家資料' })
    for (const [label, value] of [
      ['主要商品或服務與價格', shopFacts.products],
      ['付款方式', shopFacts.payment],
      ['出貨、取貨或預約方式', shopFacts.shipping],
      ['退換貨或取消規則', shopFacts.returns],
      ['常被問到的問題和你的答案', shopFacts.faq],
      ['說話語氣', shopFacts.voice],
    ]) await business.getByLabel(label).fill(value)
    await business.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(business).toHaveCount(0)
    await settings.getByRole('button', { name: '關閉', exact: true }).click()

    for (const [department, position, name] of [
      ['客服部', '售後客服', '小晴'],
      ['行銷部', '社群小編', '小青'],
      ['電商部', '蝦皮店長', '小川'],
    ]) {
      await button('聘請夥伴').click()
      const hire = page.getByRole('dialog')
      if (!(await hire.getByRole('textbox', { name: '名字', exact: true }).count())) {
        errors.push(`No seat available for ${department} (${position})`)
        await hire.getByRole('button', { name: '關閉', exact: true }).click()
        continue
      }
      await hire.getByRole('button', { name: department, exact: true }).click()
      await hire.getByRole('radio', { name: new RegExp(position) }).check()
      await hire.getByRole('textbox', { name: '名字', exact: true }).fill(name)
      await hire.getByRole('button', { name: '聘請夥伴', exact: true }).click()
      await expect(hire).toHaveCount(0)
    }
    const read = () => page.evaluate(() => window.office.read())
    const facts = JSON.stringify((await read()).profile?.business ?? {})
    const checkDraft = (draft: Draft, { task, kind }: Request, revision = false) => {
      const form = kind === 'follow-up' ? 'social' : kind === 'direct' || kind === 'document' || kind === 'scheduled' ? 'chat' : kind
      for (const fault of draftFaults(draft.body, form, facts, task))
        faults.push({ task, draftId: draft.id, ...(revision && { revision }), fault })
    }
    const sendToAssistant = async (task: string) => {
      await page.getByLabel('交代工作給助理', { exact: true }).fill(task)
      await button('交給助理').click()
    }
    async function runTask(request: Request, send = sendToAssistant, matches = (_task: Task) => true,
      check?: (result: (typeof results)[number]) => void) {
      const { kind, task } = request
      if (calls >= taskBudget || Date.now() >= deadline) {
        faults.push({ task, fault: 'No draft before the reply or time budget was reached' })
        return
      }
      const start = Date.now()
      const result: (typeof results)[number] = { kind, task, delegatedTo: [], drafts: [], elapsedMs: 0, seconds: 0, error: null }
      const previous = (await read()).tasks[0]?.id
      const submitted = (latest: Task | undefined): latest is Task =>
        !!latest && latest.id !== previous && latest.text === task && matches(latest)
      try {
        await send(task)
        await expect.poll(async () => {
          const latest = (await read()).tasks[0]
          return submitted(latest) && latest.status !== 'queued' && latest.status !== 'working'
        }, { timeout: Math.max(1, deadline - Date.now()) }).toBe(true)
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error)
      }
      const data = await read()
      const latest = data.tasks[0]
      if (submitted(latest)) {
        taskKinds.set(latest.id, request)
        const teammate = (id: string) => {
          const member = data.members.find(m => m.id === id)
          return { teammate: member?.name ?? id, role: member ? roles.find(role => role.id === member.roleId)?.name['zh-TW'] ?? member.roleId : id }
        }
        result.delegatedTo = latest.steps.map(step => teammate(step.memberId))
        const stored = data.drafts.filter(draft => draft.taskId === latest.id)
        for (const draft of stored) checkDraft(draft, request)
        result.drafts = stored.map(draft => ({ ...teammate(draft.memberId), text: draft.body }))
        if (latest.status === 'problem') result.error = [latest.failure, ...latest.steps.map(step => step.failure)]
          .flatMap(failure => failure ? [failure.kind] : []).join(', ') || 'Task failed'
      }
      result.elapsedMs = Date.now() - start
      result.seconds = result.elapsedMs / 1000
      if (!result.drafts.length) faults.push({ task, fault: task.includes('雙11') ? '雙11 task has no draft' : 'Task has no draft' })
      // ponytail: the walk has one three-item list request, identified by its kind.
      if (kind === 'other')
        for (const fault of listRequestFaults(result.delegatedTo.length, result.drafts)) faults.push({ task, fault })
      if (result.error) faults.push({ task, fault: result.error })
      check?.(result)
      results.push(result)
      save()
      return result
    }
    for (const request of requests) await runTask(request)

    await button('開始新話題').click()
    const post = await runTask({ kind: 'social', task: '寫一則新品貼文，介紹手作茶盤。' })
    const products = shopFacts.products.split('、').map(item => item.split(' ')[0])
      .filter(product => post?.drafts.some(draft => draft.text.includes(product)))
    await runTask({ kind: 'follow-up', task: '改成兩句話，並加上營業時間。' }, undefined, undefined, ({ task, drafts }) => {
      for (const { text } of drafts) {
        if (!products.some(product => text.includes(product))) faults.push({ task, fault: 'Follow-up drops the original product' })
        if (!/11\s*(?:[:：]00|點)/.test(text) || !/(?:19\s*(?:[:：]00|點)|(?:晚上|晚間|下午)\s*(?:7\s*(?:[:：]00|點)|七點))/.test(text))
          faults.push({ task, fault: 'Follow-up omits the shop hours' })
      }
    })

    await runTask({ kind: 'direct', task: '客人問怎麼付款，請擬一段回覆。' }, async task => {
      await page.getByRole('button', { name: /售後客服.*小晴/ }).click()
      const editor = page.getByRole('dialog', { name: '編輯夥伴' })
      await editor.getByRole('textbox', { name: '直接交代給小晴' }).fill(task)
      await editor.getByRole('button', { name: '交給夥伴', exact: true }).click()
    }, undefined, ({ task, delegatedTo }) => {
      if (delegatedTo.length !== 1 || delegatedTo[0].teammate !== '小晴')
        faults.push({ task, fault: 'Direct task was not assigned solely to 小晴' })
    })

    const openSettings = async (name: string) => {
      await button('設定').click()
      await page.getByRole('dialog', { name: '設定', exact: true }).getByRole('button', { name, exact: true }).click()
      return page.getByRole('dialog', { name, exact: true })
    }
    const closeSettings = async (dialog: Awaited<ReturnType<typeof openSettings>>) => {
      await dialog.getByRole('button', { name: '關閉' }).click()
      await page.getByRole('dialog', { name: '設定', exact: true }).getByRole('button', { name: '關閉' }).click()
    }
    const docs = await openSettings('公司文件')
    await docs.getByRole('button', { name: '新增', exact: true }).click()
    await docs.getByLabel('文件標題').fill('取貨規則')
    await docs.getByLabel('文件內容').fill('超商取貨保留 7 天，逾期退回後再寄需補運費 65 元。')
    await docs.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(docs.getByText('取貨規則', { exact: true })).toBeVisible()
    await closeSettings(docs)
    await runTask({ kind: 'document', task: '客人問超商取貨會保留幾天，超過期限被退回後再寄要補多少運費？請直接回覆客人。' },
      undefined, undefined, ({ task, drafts }) => {
        for (const { text } of drafts) {
          if (!/\b7\s*天/.test(text) || !/\b65\b/.test(text))
            faults.push({ task, fault: 'Document reply omits 7 天 or 65' })
        }
      })

    await runTask({ kind: 'scheduled', task: '準備一則今日到店取貨提醒，提醒客人在營業時間內取貨。' }, async task => {
      const schedule = await openSettings('定時工作')
      await schedule.getByLabel('要做什麼？').fill(task)
      await schedule.getByLabel('時間（台灣時間）').selectOption('540')
      await schedule.getByRole('button', { name: '新增', exact: true }).click()
      await expect(schedule.getByText('每週約用 7 次回覆')).toBeVisible()
      await closeSettings(schedule)
      // Start just before the daily job is due so the normal scheduler claims it, as in shop.spec.ts.
      await app!.close()
      app = await launch('2027-01-01T08:59:50+08:00')
      page = await app.firstWindow()
    }, task => !!task.scheduleId)

    async function revise(draft: Draft, revision: Revision) {
      const start = Date.now()
      const entry: (typeof revisions)[number] = {
        draftId: draft.id, questions: draft.questions, ...revision,
        before: draft.body, revised: null, elapsedMs: 0, error: null,
      }
      try {
        const ok = await page.evaluate(({ id, body, revision }) => window.office.reviseDraft(id, body, revision),
          { id: draft.id, body: draft.body, revision })
        const revised = (await read()).drafts.find(current => current.id === draft.id)!
        if (ok) {
          entry.revised = revised.body
          const request = taskKinds.get(draft.taskId)
          if (request) checkDraft(revised, request, true)
          for (const fault of revisionFaults(entry.before, revised.body, entry.instruction))
            faults.push({ task: request?.task ?? draft.taskId, draftId: draft.id, revision: true, fault })
        }
        else entry.error = revised.revisionFailure?.kind ?? 'Revision failed'
      } catch (error) {
        entry.error = error instanceof Error ? error.message : String(error)
      }
      entry.elapsedMs = Date.now() - start
      if (entry.error) faults.push({ task: taskKinds.get(draft.taskId)?.task ?? draft.taskId,
        draftId: draft.id, revision: true, fault: entry.error })
      revisions.push(entry)
      save()
    }
    revising = true
    const drafts = (await read()).drafts
    const withQuestions = drafts.slice().reverse().find(draft => draft.questions?.length)
    if (withQuestions?.questions) {
      const known: [RegExp, string][] = [
        [/海外|國外|運送|出貨|寄送|宅配|取貨|ship|deliver|pickup/i, shopFacts.shipping],
        [/營業|幾點|時間|hours|time/i, shopFacts.hours],
        [/退|取消|return|refund/i, shopFacts.returns],
        [/價格|茶杯|茶壺|茶盤|price/i, shopFacts.products],
        [/付款|pay/i, shopFacts.payment],
        [/語氣|tone/i, shopFacts.voice],
        [/下單|聯絡|訂購|contact|order/i, shopFacts.ordering],
      ]
      const answers = withQuestions.questions.map(({ q }) =>
        known.find(([pattern]) => pattern.test(q))?.[1] ?? '這項目前還未提供，請標「待確認」。')
      await revise(withQuestions, { answers })
    }
    const current = (await read()).drafts
    // The shorten request goes to the longest draft, where there is something to cut.
    const selected = current.filter(draft => draft.id !== withQuestions?.id)
      .sort((a, b) => b.body.length - a.body.length)[0] ?? current[0]
    if (selected) await revise(selected, { instruction: '短一點，不要用驚嘆號' })
    await Promise.allSettled(pending)
    expect(faults, `See ${resultsPath} for draft faults`).toEqual([])
  } finally {
    try {
      await app?.close()
    } finally {
      if (server.listening) {
        server.closeAllConnections()
        await new Promise<void>(done => server.close(() => done()))
      }
      await Promise.allSettled(pending)
      save()
      rmSync(dir, { recursive: true, force: true })
    }
  }
})
