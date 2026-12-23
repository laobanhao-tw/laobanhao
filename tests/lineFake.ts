import { createCipheriv, createECDH, createHmac, hkdfSync, randomBytes } from 'node:crypto'

// Independent sender for the relay wire format, including the GCM tag appended to ciphertext.
export function seal(publicKey: string, signature: string, body: string) {
  const pair = createECDH('prime256v1')
  const epk = pair.generateKeys('base64')
  const bits = pair.computeSecret(Buffer.from(publicKey, 'base64'))
  const key = hkdfSync('sha256', bits, '', 'huoban-line-v1', 32)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key), iv)
  const bytes = cipher.update(JSON.stringify({ signature, body }), 'utf8')
  const ct = Buffer.concat([bytes, cipher.final(), cipher.getAuthTag()]).toString('base64')
  return JSON.stringify({ v: 1, epk, iv: iv.toString('base64'), ct })
}

export const channelId = '2001234567'
export const secret = '0123456789abcdef'.repeat(2)
export const access = 'test-line-access'
export const answer = '週六可以取貨，請告訴我們方便的時間。'
export const refund = '我想要退款，該怎麼辦？'
export const routine = '週六可以取貨嗎？'
export const refundDraft = '請提供訂單編號，我們會幫你確認退款進度。'
type Send = (status: number, body: object) => void
type Delivery = { route: string; text: string; replyToken?: string; to?: string }
export function fakeLine(account: string) {
  let publicKey = ''
  let lastId = 0
  const used = new Set<string>()
  const fake = {
    issues: 0, legacyCalls: 0, rejectCalls: [] as number[],
    endpoint: '', rejectClear: false, active: true, deleted: false, exhausted: false, profileCalls: 0, pollCalls: 0,
    sent: [] as Delivery[], rows: [] as { id: number; sealed: string; receivedAt: number }[], prompts: [] as string[],
    enqueue(messages: { id: string; text?: string; user?: string; age?: number }[], bad = false) {
      const events = messages.map(({ id, text, user, age }) => ({
        type: 'message', webhookEventId: id, timestamp: Date.now() - (age ?? 0),
        source: { type: 'user', userId: user ?? 'U123' }, replyToken: 'reply-' + id,
        message: { id, type: text === undefined ? 'image' : 'text', text },
      }))
      const body = JSON.stringify({ destination: 'Ubot', events }, null, 2)
      const signature = createHmac('sha256', bad ? 'incorrect' : secret).update(body).digest('base64')
      fake.rows.push({ id: ++lastId, receivedAt: Date.now(), sealed: seal(publicKey, signature, body) })
    },
    handle(origin: string, route: string, auth: string | undefined, raw: string, send: Send) {
      if (route === 'POST /oauth2/v3/token') {
        const form = new URLSearchParams(raw)
        if (auth || form.get('grant_type') !== 'client_credentials' || form.get('client_id') !== channelId ||
            form.get('client_secret') !== secret) return send(400, {})
        return send(200, { token_type: 'Bearer', access_token: 'stateless-' + ++fake.issues, expires_in: 900 })
      }
      const isLine = route.includes(' /v2/bot/')
      if (isLine) {
        if (auth === 'Bearer ' + access) fake.legacyCalls++
        else if (!fake.issues || auth !== 'Bearer stateless-' + fake.issues) return send(401, {})
        if (fake.rejectCalls.length) return send(fake.rejectCalls.shift()!, {})
      } else if (auth !== 'Bearer ' + account) return send(401, { error: 'bad_token' })
      const body = raw ? JSON.parse(raw) : {}
      if (!isLine && (raw.includes(secret) || raw.includes(access) || raw.includes('stateless-'))) throw Error('Credential leak')
      if (route === 'POST /api/line/connections') {
        if (Object.keys(body).join() !== 'publicKey' || Buffer.from(body.publicKey, 'base64').length !== 65)
          throw Error('Invalid connection')
        publicKey = body.publicKey
        return send(201, { id: 17, hookUrl: origin + '/api/line/hook/' + 'x'.repeat(43) })
      }
      if (route === 'GET /api/line/connections') return send(200, { connections: fake.deleted ? [] : [{ id: 17, pending: fake.rows.length }] })
      if (route === 'DELETE /api/line/connections/17') {
        fake.deleted = true
        fake.rows = []
        return send(204, {})
      }
      if (route.startsWith('GET /api/line/events?')) {
        fake.pollCalls++
        const params = new URLSearchParams(route.split('?')[1])
        if (params.get('connection') !== '17' || params.get('limit') !== '50') throw Error('Invalid poll')
        const rows = fake.rows.filter(r => r.id > Number(params.get('after')))
        return send(200, { events: rows.slice(0, 50), more: rows.length > 50 })
      }
      if (route === 'POST /api/line/events/ack' && body.connection === 17) {
        fake.rows = fake.rows.filter(r => r.id > body.upTo)
        return send(204, {})
      }
      if (route === 'POST /api/work') {
        fake.prompts.push(body.prompt)
        const quote = JSON.parse(body.prompt.split('<quoted-conversation>\n')[1].split('\n</quoted-conversation>')[0])
        const review = quote.quotedCustomerText.includes('退款')
        return send(200, { text: JSON.stringify({ draft: review ? refundDraft : answer, check: review ? '需要老闆' : '常見問題' }) })
      }
      if (route === 'GET /v2/bot/info') return send(200, { displayName: '春日雜貨店', basicId: '@haru', userId: 'Ubot' })
      if (route.startsWith('GET /v2/bot/profile/')) {
        fake.profileCalls++
        return send(200, { displayName: '小晴' })
      }
      if (route === 'PUT /v2/bot/channel/webhook/endpoint') {
        if (body.endpoint === '' && fake.rejectClear) return send(400, {})
        fake.endpoint = body.endpoint
        return send(200, {})
      }
      if (route === 'GET /v2/bot/channel/webhook/endpoint') return send(200, { endpoint: fake.endpoint, active: fake.active })
      if (route === 'POST /v2/bot/channel/webhook/test') return send(200, { success: fake.active })
      if (route === 'GET /v2/bot/message/quota') return send(200, { type: 'limited', value: 200 })
      if (route === 'GET /v2/bot/message/quota/consumption') return send(200, { totalUsage: 8 })
      if (/^POST \/v2\/bot\/message\/(reply|push|broadcast)$/.test(route)) {
        const method = route.split('/').at(-1)!
        if (method === 'reply') {
          if (!body.replyToken || used.has(body.replyToken)) return send(400, {})
          used.add(body.replyToken)
        } else if (fake.exhausted) return send(429, {})
        if (body.messages.length !== 1 || body.messages[0].type !== 'text') throw Error('Expected one text')
        fake.sent.push({ route: method, text: body.messages[0].text, replyToken: body.replyToken, to: body.to })
        return send(200, {})
      }
      throw Error('Unexpected fake LINE request')
    },
  }
  return fake
}
