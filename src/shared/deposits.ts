export type DepositRow = { date: string; amount: number; last: string; memo: string; source?: string }
export type Columns = { date: number; amount: number; last: number; memo: number }

const BYTE_LIMIT = 5 * 1024 * 1024
const ROW_LIMIT = 20_000
const credit = /存入|收入|貸方|入款|入金|入帳(?![戶帳])|轉入(?!帳號)|匯入(?!帳號)|存款(?:金額|通知|交易)|收到(?:一筆)?(?:匯款|轉帳|款項)|(?:^|\s)credit(?:\s|$)/i
const debit = /交易失敗|轉入失敗|尚未入帳|預約轉入|取消入帳|沖正|支出|支取|提出|提款|領款|提領|付出|轉出(?!入|帳號)|匯出(?!帳號)|扣款|扣帳|出帳|借方|(?:^|\s)(?:debit|withdrawal)(?:\s|$)/i
const balance = /(?:可用|帳戶|本次|交易後)?餘[額款]|(?:available\s+)?balance/i
const auth = /密碼|驗證碼|動態通行碼|登入(?:通知|提醒|認證)|認證碼|交易授權碼|安全碼|\b(?:otp|pin|passcode|password|verification\s+code|security\s+code|cookie|session(?:id|token))\b/i
const missing = /^(?:[-−\u2014–]+|\*+|無|n\/?a)?$/i
const money = '(?:[0-9]{1,3}(?:[, ][0-9]{3})+|[0-9]+)(?:\\.[0-9]+)?'
const twd = '(?:(?<![A-Za-z])(?:NT(?:\\s*\\$|(?=\\s+\\d))|TWD|NTD|\\$)|新[臺台]幣)'
const amountField = /(?:金額|存入|收入|入帳|轉入|匯入|存款)(?:\s*[:=]\s*|\s+)$/i

function normalized(value: string) {
  return value.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, '')
}

function amountOf(value: string): number | undefined {
  const match = normalized(value).trim().match(new RegExp(`^(?:${twd}\\s*)?\\+?\\s*(${money})(?:\\s*元)?$`, 'i'))
  if (!match) return
  const amount = Number(match[1].replace(/[, ]/g, ''))
  if (Number.isSafeInteger(amount) && amount > 0) return amount
}

function dateOf(value: string) {
  const date = normalized(value)
  const parts = date.match(/(?<!\d)(?:民國\s*)?(\d{2,4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?:日)?(?!\d)/)
    ?? date.match(/(?:^|(?:交易日(?:期)?|入帳日(?:期)?|日期)\s*[:=])\s*(\d{3,4})(\d{2})(\d{2})(?:\s|$)/)
  if (!parts) return ''
  const year = Number(parts[1]) + (parts[1].length < 4 ? 1911 : 0)
  const month = Number(parts[2])
  const day = Number(parts[3])
  const stamp = new Date(Date.UTC(year, month - 1, day))
  if (year < 1912 || stamp.getUTCFullYear() !== year || stamp.getUTCMonth() !== month - 1 || stamp.getUTCDate() !== day) return ''
  return stamp.toISOString().slice(0, 10)
}

function accountLast(value: string) {
  const digits = normalized(value).trim().replace(/[\s-]/g, '')
  return /^[xX*•●\d]*\d{5}$/.test(digits) ? digits.slice(-5) : ''
}

function statedLast(text: string) {
  const labelled = Array.from(text.matchAll(/(?:後|末)\s*(?:五|5)\s*碼\s*(?:為|是|[:=])?\s*(\d{5})(?!\d)/g), match => match[1])
  const unique = [...new Set(labelled)]
  return unique.length === 1 ? unique[0] : ''
}

function memoOf(value: string) {
  const memo = normalized(value)
  if (auth.test(memo) || balance.test(memo)) return ''
  const clean = memo.replace(/(?:https?:\/\/|www\.)\S+/gi, '')
    .replace(/(?:(?:匯款|轉帳|對方)?帳號\s*)?(?:後|末)\s*(?:五|5)\s*碼\s*(?:為|是|[:=])?\s*\d{5}(?!\d)/g, '')
    .replace(/\d(?:[\s-]*\d){4,}/g, '')
    .split(/\s+/).filter(word => word && !word.includes('@')).join(' ')
  return [...clean].slice(0, 80).join('')
}

function decodeText(bytes: Uint8Array) {
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  for (const encoding of bom ? ['utf-8'] : ['utf-8', 'big5']) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
      if (!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u0080-\u009f\ufffd]/.test(text)) return text
    } catch { /* Try the other supported encoding if the file has no BOM. */ }
  }
  throw new Error('csvEncoding')
}

export function decodeCsv(bytes: Uint8Array): string[][] {
  if (bytes.byteLength > BYTE_LIMIT) throw new Error('csvTooLarge')
  const input = decodeText(bytes)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let state: 'unquoted' | 'quoted' | 'closed' = 'unquoted'
  function endField() {
    row.push(field)
    field = ''
    state = 'unquoted'
  }
  function endRow() {
    endField()
    if (row.length > 1 || row[0].trim()) rows.push(row)
    if (rows.length > ROW_LIMIT + 1) throw new Error('csvTooManyRows')
    row = []
  }
  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    if (state === 'quoted') {
      if (char !== '"') field += char
      else if (input[i + 1] === '"') { field += '"'; i++ }
      else state = 'closed'
    } else if (char === ',') endField()
    else if (char === '\r' || char === '\n') {
      endRow()
      if (char === '\r' && input[i + 1] === '\n') i++
    } else if (char === '"' && state === 'unquoted' && !field.trim()) {
      field = ''
      state = 'quoted'
    } else if (state === 'closed' && /^[ \t]$/.test(char)) continue
    else if (state === 'closed' || char === '"') throw new Error('csvMalformed')
    else field += char
  }
  if (state === 'quoted') throw new Error('csvMalformed')
  endRow()
  return rows
}

function headerOf(value: string) {
  return normalized(value).toLowerCase().trim()
    .replace(/\s*\((?:nt\$|ntd|twd|元|新[臺台]幣)\)\s*$/i, '').replace(/\s/g, '')
}

const aliases = {
  date: [/^(?:交易日期?|交易時間|入帳日期?|記帳日期?|帳務日期?|存入日期?)$/, /^(?:日期|date|transactiondate)$/],
  amount: [/^(?:存入|收入|轉入|匯入|入帳|貸方|入款)(?:金額)?$|^(?:credit|creditamount|deposit|depositamount)$/,
    /^(?:交易金額|金額|amount|transactionamount)$/],
  last: [/^(?:(?:匯款|對方|轉出入?)?帳號)?(?:末|後)(?:五|5)碼$/, /^(?:對方|轉出入?|匯款人|付款人)帳(?:號|戶)$|^(?:senderaccount|counterpartyaccount)$/],
  memo: [/^(?:摘要|備註|交易摘要|交易備註|交易說明|memo|description|remark)$/],
} satisfies Record<keyof Columns, RegExp[]>

function candidates(headers: string[], patterns: RegExp[]) {
  for (const pattern of patterns) {
    const indices = headers.flatMap((header, i) => pattern.test(header) ? [i] : [])
    if (indices.length) return indices
  }
  return []
}

export function detectColumns(headers: string[]): Columns {
  const names = headers.map(headerOf)
  const index = (key: keyof Columns) => {
    const choices = candidates(names, aliases[key])
    return choices.length === 1 ? choices[0] : -1
  }
  return { date: index('date'), amount: index('amount'), last: index('last'), memo: index('memo') }
}

export function needsPicker(headers: string[]) {
  const names = headers.map(headerOf)
  return Object.entries(aliases).some(([key, patterns]) => {
    const count = candidates(names, patterns).length
    return count > 1 || (!count && (key === 'date' || key === 'amount'))
  })
}

export function csvDeposits(rows: string[][], cols: Columns): DepositRow[] {
  const [header = [], ...data] = rows
  const names = header.map(headerOf)
  const withdrawals = names.flatMap((name, i) => debit.test(name) ? [i] : [])
  const kinds = names.flatMap((name, i) => /^(?:交易類別|交易種類|交易類型|交易別|交易項目|收支|收支別|存提款別|借貸別|類別|type)$/.test(name) ? [i] : [])
  const currency = names.findIndex(name => /^(?:幣別|幣種|currency)$/.test(name))
  if (cols.amount < 0 || balance.test(names[cols.amount] ?? '') || withdrawals.includes(cols.amount)) return []
  if (data.length > ROW_LIMIT) throw new Error('csvTooManyRows')
  return data.flatMap(row => {
    if (row.length > header.length) return []
    const cell = (i: number) => normalized(row[i] ?? '').trim()
    const amountText = cell(cols.amount)
    const amount = amountOf(amountText) ?? (credit.test(amountText) ? onlyAmount(amountsIn(amountText)) : undefined)
    const rawDate = cell(cols.date)
    const date = dateOf(rawDate)
    const memo = cell(cols.memo)
    if (!amount || (!date && !missing.test(rawDate)) || debit.test(amountText) || debit.test(memo) || balance.test(memo) ||
        row.some(value => auth.test(normalized(value))) ||
        (currency >= 0 && cell(currency) && !/^(?:TWD|NTD|NT\$|新?[臺台]幣)$/i.test(cell(currency))) ||
        kinds.some(i => debit.test(cell(i)) || balance.test(cell(i)) || auth.test(cell(i))) ||
        withdrawals.some(i => !missing.test(cell(i)) && !/^[+-]?0(?:\.0+)?$/.test(cell(i)))) return []
    const last = cell(cols.last)
    return [{ date, amount, last: accountLast(last) || statedLast(last + '\n' + memo), memo: memoOf(memo) }]
  })
}

function amountsIn(text: string) {
  const values: number[] = []
  const beforeBalance = text.split(balance, 1)[0].replace(/\s+/g, ' ')
  const tokens = new RegExp(`(?<![\\d.,+-])(?:${twd}\\s*-?\\s*${money}|${money}\\s*元|[+-]?${money})(?!\\d|[.,]\\d)`, 'gi')
  for (const match of beforeBalance.matchAll(tokens)) {
    const token = match[0]
    const prefix = beforeBalance.slice(Math.max(0, match.index - 48), match.index)
    const amount = amountOf(token)
    if (amount && !/(?:[-−–(]|[A-Z]{3})\s*$/.test(prefix) &&
        (new RegExp(`^${twd}|元$`, 'i').test(token) || amountField.test(prefix))) values.push(amount)
  }
  return values
}

function onlyAmount(amounts: number[]) {
  const unique = [...new Set(amounts)]
  return unique.length === 1 ? unique[0] : undefined
}

export function paymentHints(text: string): { amount?: number; last: string } {
  const clean = normalized(text)
  if (auth.test(clean)) return { last: '' }
  const lines = clean.split(/\r?\n/)
  const amount = onlyAmount(lines.flatMap(amountsIn))
  return { ...(amount && amount <= 9_999_999 ? { amount } : {}), last: statedLast(clean) }
}

export function parseNotices(text: string): DepositRow[] {
  const deposits: DepositRow[] = []
  const lines = normalized(text).split(/\r\n?|\n/)
  let table: { rows: string[][]; columns: Columns } | undefined
  let notice: string[] = []
  let hasAmount = false
  function finishNotice() {
    const block = notice.join('\n')
    if (credit.test(block) && !debit.test(block) && !auth.test(block)) {
      const amount = onlyAmount(notice.flatMap(amountsIn))
      if (amount) {
        const memo = block.match(/(?:摘要|備註|交易說明)\s*[:=][^\S\n]*([^\n]+)/)?.[1] ?? ''
        const sender = block.match(/(?:對方|匯款人|轉出入?|付款人)帳(?:號|戶)\s*[:=][^\S\n]*([xX*•●\d -]+)/)?.[1] ?? ''
        deposits.push({ date: dateOf(block), amount, last: statedLast(block) || accountLast(sender), memo: memoOf(memo) })
      }
    }
    notice = []
    hasAmount = false
  }
  for (const line of lines) {
    if (line.includes('\t')) {
      const cells = line.split('\t').map(cell => cell.trim())
      const cols = detectColumns(cells)
      if (cols.date >= 0 && cols.amount >= 0) {
        finishNotice()
        if (table) deposits.push(...csvDeposits(table.rows, table.columns))
        table = { rows: [cells], columns: cols }
        continue
      }
      if (table) { table.rows.push(cells); continue }
    }
    if (table) {
      deposits.push(...csvDeposits(table.rows, table.columns))
      table = undefined
    }
    const amounts = amountsIn(line)
    if (hasAmount && (/^(?:主旨|subject\s*:)|(?:入帳|轉入|支出|提款|出帳|匯出|轉出|扣款|扣帳|驗證碼|登入)(?:通知|提醒)/i.test(line) ||
        (dateOf(line) && (amounts.length || /^(?:交易|入帳)?日期/.test(line))) ||
        (amounts.length && credit.test(line)))) finishNotice()
    if (!line.trim()) continue
    if (line.includes('\t') && dateOf(line) && (credit.test(line) || debit.test(line))) {
      finishNotice()
      const cells = line.split('\t').map(cell => cell.trim())
      const plain = cells.filter(cell => !dateOf(cell)).map(amountOf).filter((amount): amount is number => amount !== undefined)
      const amount = onlyAmount(amounts.length ? amounts : plain)
      if (amount && credit.test(line) && !debit.test(line) && !auth.test(line)) {
        deposits.push({ date: dateOf(line), amount, last: statedLast(line), memo: '' })
      }
      continue
    }
    notice.push(line)
    hasAmount ||= amounts.length > 0
  }
  if (table) deposits.push(...csvDeposits(table.rows, table.columns))
  finishNotice()
  return deposits
}
