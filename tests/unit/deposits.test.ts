import { expect, it } from 'vitest'
import { csvDeposits, decodeCsv, detectColumns, needsPicker, parseNotices, paymentHints } from '../../src/shared/deposits'
import type { DepositRow } from '../../src/shared/deposits'

const bytes = (text: string) => new TextEncoder().encode(text)
const deposit = (amount: number, date = '', last = '', memo = ''): DepositRow => ({ amount, date, last, memo })

it.each([
  ['bank email with a balance and a sender account',
    '主旨：銀行存款入帳通知\n交易日期：2026/05/28 09:15\n入帳金額：NT$1,280\n對方帳號：000-123456789\n可用餘額：NT$25,690\n備註：春日書店訂單',
    [deposit(1280, '2026-05-28', '56789', '春日書店訂單')]],
  ['LINE alert with a ROC date and leading zeros',
    '入帳通知｜115/5/29 10:20 轉入 NT$1,280，後五碼：00458',
    [deposit(1280, '2026-05-29', '00458')]],
  ['mobile bank notice with an English currency',
    '跨行匯入通知\n交易日：2026-05-30\nTWD 1280\n匯款帳號末5碼：12917',
    [deposit(1280, '2026-05-30', '12917')]],
  ['copied bank table without column names',
    '115/06/02\tATM轉入\t1,280\t匯款帳號末5碼：18113',
    [deposit(1280, '2026-06-02', '18113')]],
  ['full-width LINE text with a calendar date',
    '您有一筆轉入收入\n入帳日：民國１１５年６月３日\n金額：１，２８０元\n末五碼為００２０３',
    [deposit(1280, '2026-06-03', '00203')]],
  ['undated short bank alert',
    '帳戶入帳 800元，帳號末5碼是 00009。',
    [deposit(800, '', '00009')]],
  ['bank table copied as innerText',
    '交易日\t支出\t存入\t摘要\t對方帳號\t餘額\n115/06/04\t\t1,280\t網銀轉入\t******23802\t55,280\n115/06/04\t500\t\t跨行提款\t\t54,780',
    [deposit(1280, '2026-06-04', '23802', '網銀轉入')]],
  ['bank table with directions in its amount cells and account endings in its memo',
    '日期\t金額\t摘要\n2026/12/23\t轉入 NT$1,280\t帳號末5碼 12345\n2026/12/23\t轉出 NT$1,280\t帳號末5碼 12345',
    [deposit(1280, '2026-12-23', '12345')]],
  ['consecutive alerts with an undated notice',
    '銀行入帳通知\n交易日期：2026.06.05\n入帳金額：新台幣 1,280\n後五碼：12345\n銀行入帳通知\n金額：NT$500\n末五碼：00674',
    [deposit(1280, '2026-06-05', '12345'), deposit(500, '', '00674')]],
  ['compact statement date and a labeled amount',
    '銀行存入通知\n交易日：1150606\n存入：1,280.00',
    [deposit(1280, '2026-06-06')]],
  ['copied list row with labeled plain amount',
    '2026/06/08 ATM轉入 1,280 後五碼 31875',
    [deposit(1280, '2026-06-08', '31875')]],
] as const)('parses %s', (_, text, expected) => {
  expect(parseNotices(text)).toEqual(expected)
})

it('excludes outgoing amounts, balances, malformed amounts and auth notices', () => {
  for (const text of [
    '轉出通知\n轉帳金額：NT$1,280\n後五碼 01234',
    '入帳通知\n可用餘額 NT$1,280\n對方帳號：5512345',
    '入帳通知 金額：NT$-1,280',
    '轉入失敗 NT$1,280',
    '預約轉入 NT$1,280，尚未入帳',
    '入帳通知 金額：-1,280元',
    '入帳通知 金額：(NT$1,280)',
    '入帳通知 金額：12,80元',
    '入帳通知 金額：1,280.25',
    '登入驗證碼：123456，入帳通知金額 NT$1,280',
    '銀行登入提醒\n入帳通知金額：NT$1,280\nOTP：254153',
  ]) expect(parseNotices(text), text).toEqual([])
})

it('returns a clean memo and drops phone numbers, long account numbers and links', () => {
  const [row] = parseNotices('入帳 NT$1,280\n摘要：補款 09-3111-2222 0012345678 https://example.test')
  expect(row.memo).toBe('補款')
  const [long] = parseNotices('入帳 1,280元\n備註：' + '測'.repeat(90))
  expect(long.memo).toHaveLength(80)
})

it('handles long unstructured and whitespace-heavy text within a bank page', () => {
  expect(parseNotices('入帳通知\n' + '1 '.repeat(85_000) + '\n金額：NT$1,280\n備註：' + 'a'.repeat(30_000)))
    .toEqual([deposit(1280, '', '', 'a'.repeat(80))])
  expect(paymentHints('金額：' + ' '.repeat(185_000) + 'NT$1,280')).toEqual({ amount: 1280, last: '' })
})

it('uses explicit local payment hints and omits missing or conflicting values', () => {
  expect(paymentHints('您好，已轉帳 NT$１，２８０，帳號末5碼 ００４２３')).toEqual({ amount: 1280, last: '00423' })
  expect(paymentHints('我匯了 1,280元\n後五碼是 02345')).toEqual({ amount: 1280, last: '02345' })
  expect(paymentHints('已轉 TWD 1280，末五碼：12121')).toEqual({ amount: 1280, last: '12121' })
  expect(paymentHints('轉帳金額 NT 1,280，末五碼：12121')).toEqual({ amount: 1280, last: '12121' })
  expect(paymentHints('原價 1300 元，已付款 1200 元，末五碼 123456')).toEqual({ last: '' })
  expect(paymentHints('請問訂單 05672 到哪了？')).toEqual({ last: '' })
  expect(paymentHints('已匯款，後五碼 00006')).toEqual({ last: '00006' })
  expect(paymentHints('可用餘額 NT$2000，帳號 00006')).toEqual({ last: '' })
  expect(paymentHints('NT$10,000,000')).toEqual({ last: '' })
  expect(paymentHints('驗證碼 123456，已匯 NT$1,280')).toEqual({ last: '' })
})

it.each(['', '\ufeff'])('decodes UTF-8 and handles quoted and multiline CSV fields (BOM %s)', bom => {
  const rows = decodeCsv(bytes(bom + '交易日,存入金額,備註,對方帳號\r\n2026/5/28,"1,280.00","網銀轉入, ""補款""\r\n訂單",***00032\r\n'))
  expect(rows).toEqual([
    ['交易日', '存入金額', '備註', '對方帳號'],
    ['2026/5/28', '1,280.00', '網銀轉入, "補款"\r\n訂單', '***00032'],
  ])
  expect(needsPicker(rows[0])).toBe(false)
  expect(csvDeposits(rows, detectColumns(rows[0]))).toEqual([
    deposit(1280, '2026-05-28', '00032', '網銀轉入, "補款" 訂單'),
  ])
})

it('decodes a Big5 bank file', () => {
  // Big5 bytes for 日期,存入.
  const header = [0xa4, 0xe9, 0xb4, 0xc1, 0x2c, 0xa6, 0x73, 0xa4, 0x4a]
  const rows = decodeCsv(new Uint8Array([...header, ...bytes('\n115/05/28,"1,280"\n')]))
  expect(rows[0]).toEqual(['日期', '存入'])
  expect(csvDeposits(rows, detectColumns(rows[0]))).toEqual([deposit(1280, '2026-05-28')])
})

it('detects Taiwan headers and requests a picker for missing or ambiguous columns', () => {
  expect(detectColumns(['交易日', '收入', '摘要', '轉出入帳號'])).toEqual({ date: 0, amount: 1, memo: 2, last: 3 })
  expect(detectColumns([' 日期 ', '轉入金額（新臺幣）', '對方帳號', '金額'])).toEqual({ date: 0, amount: 1, memo: -1, last: 2 })
  expect(needsPicker(['金額', '摘要'])).toBe(true)
  expect(needsPicker(['交易日', '餘額'])).toBe(true)
  expect(needsPicker(['交易日', '存入', '收入'])).toBe(true)
  expect(needsPicker(['交易日', '存入', '摘要', '備註'])).toBe(true)
  expect(needsPicker(['日期', '金額'])).toBe(false)
  expect(detectColumns(['日期', '存入', '收入']).amount).toBe(-1)
  expect(csvDeposits([['未知日期', '進帳款', '說明'], ['115/8/13', '200', '訂單']], {
    date: 0, amount: 1, last: -1, memo: 2,
  })).toEqual([deposit(200, '2026-08-13', '', '訂單')])
})

it('skips withdrawals, foreign currencies, balances, invalid dates and shifted CSV columns', () => {
  const rows = decodeCsv(bytes([
    '交易日,金額,交易類別,幣別,摘要,對方帳號',
    '115/5/1,1280,跨行轉入,新臺幣,訂單,000-7777777777',
    '115/5/3,-1280,網銀,NTD,,12345',
    '115/5/4,1280,跨行提款,TWD,,12345',
    '115/5/5,1280,可用餘額,TWD,,12345',
    '115/5/5,1280,轉入,USD,,12345',
    '115/2/31,1280,轉入,TWD,,12345',
    '115/5/6,1,280,轉入,TWD,,12345',
    '115/5/7,1280,轉入,TWD,交易驗證碼 128018,12345',
    '115/5/8,1280,轉入,TWD,訂單,OTP 582001',
  ].join('\n')))
  expect(csvDeposits(rows, detectColumns(rows[0]))).toEqual([deposit(1280, '2026-05-01', '77777', '訂單')])
  expect(csvDeposits([['日期', '金額', '支出'], ['115/7/1', '1,280', '1,280']], {
    date: 0, amount: 1, last: -1, memo: -1,
  })).toEqual([])
  expect(csvDeposits([['日期', '餘額'], ['115/7/1', '1,280']], {
    date: 0, amount: 1, last: -1, memo: -1,
  })).toEqual([])
})

it('rejects unsupported encodings, broken CSV, and inputs beyond the file limits', () => {
  expect(() => decodeCsv(new Uint8Array([0xff, 0xfe, 0x2c, 0x00]))).toThrow('csvEncoding')
  expect(() => decodeCsv(new Uint8Array([0x81]))).toThrow('csvEncoding')
  expect(() => decodeCsv(new Uint8Array([0xef, 0xbb, 0xbf, 0xa4, 0xe9]))).toThrow('csvEncoding')
  expect(() => decodeCsv(bytes('交易日,存入\n115/05/28,"1,280'))).toThrow('csvMalformed')
  expect(() => decodeCsv(new Uint8Array(5 * 1024 * 1024 + 1))).toThrow('csvTooLarge')
  expect(decodeCsv(bytes('日期,存入\n' + '115/5/28,100\n'.repeat(20_000)))).toHaveLength(20_001)
  expect(() => decodeCsv(bytes('日期,存入\n' + '115/5/28,100\n'.repeat(20_001)))).toThrow('csvTooManyRows')
})
