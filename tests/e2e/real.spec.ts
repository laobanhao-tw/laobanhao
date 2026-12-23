// Manual gate: LAOBANHAO_REAL=1 npm run e2e -- real
import { _electron, expect, test, type ElectronApplication } from '@playwright/test'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import type { Draft, Revision } from '../../src/shared/model'
import { cloudUrl } from '../../src/shared/cloud'
import assistant from '../../resources/roles/assistant.json'
import aftersales from '../../resources/roles/aftersales.json'
import marketing from '../../resources/roles/marketing.json'
import shopee from '../../resources/roles/shopee.json'
import books from '../../resources/roles/books.json'

const roles = [assistant, aftersales, marketing, shopee, books]

test.skip(process.env.LAOBANHAO_REAL !== '1', 'set LAOBANHAO_REAL=1')
test('a real shop sets up its team and receives six kinds of drafts', async () => {
  // ponytail: keep the existing task budget and reserve one request per revision.
  const taskBudget = 30
  const budget = taskBudget + 2
  const duration = 15 * 60_000
  const deadline = Date.now() + duration
  test.setTimeout(duration + 15_000)
  let calls = 0
  let revising = false
  const server = createServer(async (request, response) => {
    const path = request.url
    if (path !== '/api/accounts' && path !== '/api/account' && path !== '/api/work') {
      response.writeHead(404).end()
      return
    }
    if (Date.now() >= deadline || (path === '/api/work' && calls >= (revising ? budget : taskBudget))) {
      response.writeHead(503, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'busy' }))
      return
    }
    if (path === '/api/work') calls++
    try {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk)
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
      if (!response.headersSent)
        response.writeHead(503, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'busy' }))
    }
  })
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'office-real-'))
  const errors: string[] = []
  const results: {
    task: string
    delegatedTo: { teammate: string; role: string }[]
    drafts: { teammate: string; role: string; text: string }[]
    elapsedMs: number
    error: string | null
  }[] = []
  const revisions: { draftId: string; questions?: Draft['questions']; answers?: string[]; instruction?: string;
    before: string; revised: string | null; elapsedMs: number; error: string | null }[] = []
  const save = () => writeFileSync('.cache/real-replies.json', JSON.stringify({ calls, errors, results, revisions }, null, 2))
  let app: ElectronApplication | undefined
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    app = await _electron.launch({
      args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--user-data-dir=' + dir, resolve('.')],
      env: { ...process.env, LAOBANHAO_CLOUD_URL: base },
    })
    const page = await app.firstWindow()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const next = () => button('下一步').click()
    await next()
    await page.getByLabel('你的名字').fill('明美')
    await next()
    await page.getByLabel('店名或公司名稱').fill('春日雜貨店')
    await page.getByLabel('使用類型').selectOption('ecommerce')
    await next()
    await page.getByLabel('賣什麼、客人是誰').fill('手工茶具，客人大多在家泡台灣茶。')
    await page.getByLabel('營業或回覆時間').fill('週二到週日 11:00 到 19:00，週一公休。')
    await page.getByLabel('客人怎麼找到你、怎麼下單').fill('從 LINE 預訂或到蝦皮賣場下單。')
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
      ['主要商品或服務與價格', '白瓷茶杯 NT$380、青釉茶壺 NT$1,280、手作茶盤 NT$720。'],
      ['付款方式', '銀行轉帳或貨到付款。'],
      ['出貨、取貨或預約方式', '可在營業時間到店取貨，也可選台灣本島宅配。'],
      ['退換貨或取消規則', '網購有 7 天鑑賞期。收到商品後請先透過 LINE 聯絡我們。'],
      ['常被問到的問題和你的答案', '可到店取貨嗎？營業時間內可以。\n可以送禮嗎？可加購禮盒。'],
      ['說話語氣', '親切'],
    ]) await business.getByLabel(label).fill(value)
    await business.getByRole('button', { name: '儲存', exact: true }).click()
    await settings.getByRole('button', { name: '關閉', exact: true }).click()

    for (const [department, position, name] of [
      ['客服部', '售後客服', '小晴'],
      ['行銷部', '社群小編', '小青'],
      ['電商部', '蝦皮店長', '小川'],
      ['財務部', '記帳幫手', '小梅'],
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
    for (const task of [
      '幫我寫一則週末新品貼文，介紹青釉茶壺。',
      '客人問星期六營業到幾點，可以到店取貨嗎？請擬一段回覆。',
      '幫白瓷茶杯寫一個蝦皮商品標題和商品描述。',
      '有客人想退貨，請寫一段客氣的回覆。',
      '列出雙11促銷的三項準備工作。',
      'Write a short English reply to a tourist asking whether we ship overseas.',
    ]) {
      if (calls >= taskBudget || Date.now() >= deadline) {
        errors.push('Reply or time budget reached')
        break
      }
      const start = Date.now()
      const result: (typeof results)[number] = { task, delegatedTo: [], drafts: [], elapsedMs: 0, error: null }
      const previous = (await read()).tasks[0]?.id
      try {
        await page.getByLabel('交代工作給助理', { exact: true }).fill(task)
        await button('交給助理').click()
        await expect.poll(async () => {
          const latest = (await read()).tasks[0]
          return latest?.id !== previous && latest?.status !== 'working'
        }, { timeout: Math.max(1, deadline - Date.now()) }).toBe(true)
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error)
      }
      const data = await read()
      const latest = data.tasks[0]
      if (latest && latest.id !== previous) {
        const teammate = (id: string) => {
          const member = data.members.find(m => m.id === id)
          return { teammate: member?.name ?? id, role: member ? roles.find(role => role.id === member.roleId)?.name['zh-TW'] ?? member.roleId : id }
        }
        result.delegatedTo = latest.steps.map(step => teammate(step.memberId))
        result.drafts = data.drafts.filter(draft => draft.taskId === latest.id)
          .map(draft => ({ ...teammate(draft.memberId), text: draft.body }))
        if (latest.status === 'problem') result.error = [latest.failure, ...latest.steps.map(step => step.failure)]
          .flatMap(failure => failure ? [failure.kind] : []).join(', ') || 'Task failed'
      }
      result.elapsedMs = Date.now() - start
      results.push(result)
      save()
    }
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
        if (ok) entry.revised = revised.body
        else entry.error = revised.revisionFailure?.kind ?? 'Revision failed'
      } catch (error) {
        entry.error = error instanceof Error ? error.message : String(error)
      }
      entry.elapsedMs = Date.now() - start
      revisions.push(entry)
      save()
    }
    revising = true
    const drafts = (await read()).drafts
    const withQuestions = drafts.slice().reverse().find(draft => draft.questions?.length)
    if (withQuestions?.questions) {
      const known: [RegExp, string][] = [
        [/海外|國外|運送|出貨|寄送|宅配|取貨|ship|deliver|pickup/i, '可在營業時間到店取貨，也可選台灣本島宅配。'],
        [/營業|幾點|時間|hours|time/i, '週二到週日 11:00 到 19:00，週一公休。'],
        [/退|取消|return|refund/i, '網購有 7 天鑑賞期。收到商品後請先透過 LINE 聯絡我們。'],
        [/價格|茶杯|茶壺|茶盤|price/i, '白瓷茶杯 NT$380、青釉茶壺 NT$1,280、手作茶盤 NT$720。'],
        [/付款|pay/i, '銀行轉帳或貨到付款。'],
        [/語氣|tone/i, '親切'],
        [/下單|聯絡|訂購|contact|order/i, '從 LINE 預訂或到蝦皮賣場下單。'],
      ]
      const answers = withQuestions.questions.map(({ q }) =>
        known.find(([pattern]) => pattern.test(q))?.[1] ?? '這項目前還未提供，請標「待確認」。')
      await revise(withQuestions, { answers })
    }
    const current = (await read()).drafts
    const selected = current.find(draft => draft.id !== withQuestions?.id) ?? current[0]
    if (selected) await revise(selected, { instruction: '短一點，不要用驚嘆號' })
  } finally {
    save()
    try {
      await app?.close()
    } finally {
      if (server.listening) {
        server.closeAllConnections()
        await new Promise<void>(done => server.close(() => done()))
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }
})
