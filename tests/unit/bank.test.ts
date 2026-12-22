import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import { readRows } from '../../src/main/bank'
import { parseNotices } from '../../src/shared/deposits'

vi.mock('electron', () => ({}))

it('reads complete visible table and list rows only, within a shared UTF-8 byte budget', () => {
  function row(text: string, visible = true, control = false) {
    return {
      checkVisibility: () => visible, closest: () => null, querySelector: () => control,
      get innerText() {
        if (control || !visible) throw Error('Unexpected read')
        return text
      },
    }
  }
  const header = '日期\t金額\t摘要'
  const deposit = '2026/12/23\t轉入 NT$1,280\t帳號末5碼 12345'
  const document = { querySelectorAll(selector: string) {
    expect(selector).toBe('table tr,li,[role=listitem],[role=row]')
    return [row('', false), row('', true, true), row('驗證碼'), row(header), row(deposit), row('入帳 300元')]
  } }
  const text = header + '\n' + deposit + '\n'
  const read = (limit: number) => runInNewContext('(' + readRows.toString() + ')(' + limit + ')', { document, TextEncoder })
  expect(read(Buffer.byteLength(text))).toBe(text)
  expect(read(Buffer.byteLength(text) - 1)).toBe(header + '\n')
  expect(parseNotices(text)).toEqual([{ amount: 1280, date: '2026-12-23', last: '12345', memo: '' }])
})
