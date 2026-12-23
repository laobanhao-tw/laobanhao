import type { RequestListener } from 'node:http'
import { validReading } from '../src/shared/screenshots'
import { fakeLine } from './lineFake'

const bilingual = (zh: string, en: string) => ({ 'zh-TW': zh, en })
export const shopRole = {
  id: 'neighborhood-shop-counter', department: 'shop', icon: '🏪',
  name: bilingual('門市小幫手', 'Shop Assistant'),
  summary: bilingual('撰寫門市通知與商品預訂回覆。', 'Draft shop notices and replies to preorders.'),
  does: [bilingual('撰寫預訂回覆。', 'Draft preorder replies.')],
  wontDo: [bilingual('不替店家確認庫存。', 'Leave stock confirmation to the owner.')],
  instructions: bilingual('請用台灣的口吻寫門市通知，提醒老闆先核對庫存。', 'Draft shop notices and remind the owner to confirm stock.'),
}
export const preorder = {
  id: 'preorder-reply', roleId: shopRole.id,
  title: bilingual('回覆商品預訂', 'Reply to a preorder'),
  prompt: bilingual('幫我寫一段週末手工果醬的預訂回覆，請客人留下口味、數量和取貨時間。', 'Draft a weekend jam preorder reply asking for flavor, quantity, and pickup time.'),
}
export const pack = {
  id: 'neighborhood-shop', version: 1, name: bilingual('小店日常擴充包', 'Neighborhood Shop Pack'),
  summary: bilingual('準備門市公告和預訂回覆。', 'Prepare shop notices and preorder replies.'),
  businessKind: 'retail', roles: [shopRole], suggested: [shopRole.id], templates: [preorder],
}
export const updatedTitle = bilingual('回覆門市預訂', 'Reply to a shop preorder')
const token = 'hbt_' + 'a'.repeat(43)
export const code = 'HB-ABCD2-EFGH3-JKMN4'
export const freeJob = '幫我整理春日雜貨店週末開店的準備工作。'
export const freeDraft = '週末開店前，請核對收銀備用金和進貨單，再把限量果醬放到櫃檯。'
export const packDraft = '想預訂週末的手工果醬嗎？請告訴我們口味、數量和取貨時間，我們確認庫存後會再回覆。'
export const questionDraft = freeDraft + '\n【需要老闆回答】\n哪天開店？｜週六／週日｜建議：週六\n取貨地點在哪裡？'
export const revisedDraft = '週六開店，請到市集入口取貨。'
export const freeSummary = '開店準備清單已整理好，請先核對門市庫存。'
export const packSummary = '果醬預訂回覆已寫好，請確認取貨時間再使用。'
export const screenshotDraft = '取貨時間：週六下午 2 點'
export const busyJob = '幫我寫一段臨時休店公告。'

export function cloudFake(origin: () => string) {
  const line = fakeLine(token)
  const dailyLimit = 3
  let freeLeftToday = dailyLimit
  let points = 0
  let ownsPack = false
  let version = 1
  let accountsCreated = 0
  let draftLoop = false
  let unchangedRevisions = 0
  let pointRefunds = 0
  const charges: string[] = []
  const workPrompts: string[] = []
  let hold: Promise<void> | undefined
  function holdNextWork() {
    let release!: () => void
    hold = new Promise<void>(resolve => { release = resolve })
    return release
  }
  const packDownloads: number[] = []
  const errors: string[] = []
  const account = () => ({
    reading: points > 0 || (ownsPack && freeLeftToday > 0),
    freeLeftToday, freeDailyLimit: dailyLimit, points, seats: ownsPack ? 4 : undefined,
    packs: ownsPack ? [{ id: pack.id, version, name: pack.name }] : [],
  })
  function respond(route: string, authorization: string | undefined, raw: string, send: (status: number, body: object) => void) {
    try {
      if (route === 'POST /api/accounts') {
        accountsCreated++
        return send(201, { token, ...account() })
      }
      if (route === 'POST /oauth2/v3/token' || route.includes(' /api/line/') || route.includes(' /v2/bot/') ||
          (route === 'POST /api/work' && raw.includes('quotedCustomerText')))
        return line.handle(origin(), route, authorization, raw, send)
      if (authorization !== `Bearer ${token}`) return send(401, { error: 'bad_token' })
      if (route === 'GET /api/account') return send(200, account())
      if (route === `GET /api/packs/${pack.id}`) {
        if (!ownsPack) return send(403, { error: 'not_owned' })
        packDownloads.push(version)
        return send(200, { ...pack, version, templates: version === 1 ? [preorder] : [{ ...preorder, title: updatedTitle }] })
      }
      if (route === 'POST /api/redeem') {
        if (ownsPack || JSON.parse(raw).code !== code) return send(404, { error: 'bad_code' })
        ownsPack = true
        points += 12
        return send(200, account())
      }
      if (route === 'POST /api/work') {
        const { prompt, usePoints, images, files } = JSON.parse(raw) as { prompt: string; usePoints?: boolean; images?: string[]; files?: string[] }
        const reading = images !== undefined || files !== undefined
        if (reading && !account().reading) return send(402, { error: 'paid_only' })
        if (reading && !validReading({ images, files })) return send(400, { error: 'bad_request' })
        if (freeLeftToday === 0 && points === 0)
          return send(402, { error: 'no_allowance', reason: 'account', resetAt: '2030-01-02T00:00:00+08:00' })
        const point = points > 0 && (usePoints === true || freeLeftToday === 0 || (reading && !ownsPack))
        if (point) points--
        else freeLeftToday--
        const fence = prompt.split('<quoted-conversation>\n').at(-1)?.split('\n</quoted-conversation>')[0]
        const work = prompt.includes('<quoted-conversation>\n') && fence ? JSON.parse(fence) : undefined
        if (work?.ownerRequest === busyJob) {
          if (point) {
            points++
            pointRefunds++
          } else freeLeftToday++
          return send(503, { error: 'busy' })
        }
        let text: string
        const roster = work?.team
        if (reading) {
          text = screenshotDraft
        } else if (prompt.startsWith('整理店家的原始資料。')) {
          text = '營業或回覆時間：週六 11:00 到 19:00\n付款方式：銀行轉帳'
        } else if (roster) {
          const teammate = (roster as { id: string; role: string }[]).at(-1)!
          const instruction = work?.ownerRequest === preorder.prompt['zh-TW'] ? preorder.prompt['zh-TW'] : freeJob
          if (instruction !== freeJob && teammate.role !== shopRole.summary['zh-TW']) throw Error('Missing pack role in planner roster')
          text = JSON.stringify([{ to: teammate.id, instruction }])
        } else if (draftLoop && prompt.includes('draft 是要重寫的素材')) {
          const data = JSON.parse(prompt.split('<quoted-conversation>\n').at(-1)!.split('\n</quoted-conversation>')[0])
          if (data.answers) {
            if (data.answers[0]?.a !== '週六' || data.answers[1]?.a !== '市集入口') throw Error('Missing owner answers')
            text = revisedDraft
          } else if (unchangedRevisions > 0) {
            unchangedRevisions--
            text = data.draft
          } else {
            text = data.instruction === '短一點' ? '週六開店。' : '週六見，歡迎來逛逛。'
          }
        } else if (prompt.includes('Summarize in one sentence:')) {
          text = prompt.includes(packDraft) ? packSummary : freeSummary
        } else if (work?.ownerRequest === preorder.prompt['zh-TW']) {
          if (!prompt.includes(shopRole.instructions['zh-TW'])) throw Error('Missing pack role instructions')
          text = packDraft
        } else {
          text = draftLoop ? questionDraft : freeDraft
        }
        const charged = point ? 'point' : 'free'
        charges.push(charged)
        return send(200, { text, charged, ...account() })
      }
      throw Error(`Unexpected mock request ${route}`)
    } catch (error) {
      errors.push(String(error))
      send(400, { error: 'bad_request' })
    }
  }
  const handle: RequestListener = async (request, response) => {
    let raw = ''
    for await (const chunk of request) raw += chunk
    if (request.method === 'POST' && request.url === '/api/work' && !raw.includes('quotedCustomerText')) {
      workPrompts.push(JSON.parse(raw).prompt)
      const pending = hold
      hold = undefined
      await pending
    }
    return respond(`${request.method} ${request.url}`, request.headers.authorization, raw, (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(body))
    })
  }
  const request: typeof fetch = async (input, init) => {
    const req = new Request(input, init)
    const raw = await req.text()
    return new Promise(resolve => {
      respond(req.method + ' ' + new URL(req.url).pathname, req.headers.get('authorization') ?? undefined, raw,
        (status, body) => resolve(Response.json(body, { status })))
    })
  }
  return {
    handle, request, line, charges, packDownloads, errors, dailyLimit, workPrompts, holdNextWork,
    get accountsCreated() { return accountsCreated },
    get pointRefunds() { return pointRefunds },
    set draftLoop(value: boolean) { draftLoop = value },
    set unchangedRevisions(value: number) { unchangedRevisions = value },
    set points(value: number) { points = value },
    set freeLeftToday(value: number) { freeLeftToday = value },
    set version(value: number) { version = value },
  }
}
