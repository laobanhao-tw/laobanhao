import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { csvDeposits, decodeCsv, detectColumns, needsPicker, parseNotices, paymentHints, type Columns, type DepositRow } from '../shared/deposits'
import { taipeiDate, validAmount, validDate, validLast, type Entry, type FinanceAction, type FinanceView } from '../shared/finance'
import { helpPages, type LineItem } from '../shared/model'
import type { Key } from '../shared/i18n'
import { Modal } from './Controls'
import { act, t, useOffice } from './state'

type Panel = 'waiting' | 'deposits' | 'financeSettings'
type Popup = 'mailSetup' | 'paymentAdd' | 'paymentEdit' | 'bankEnable' | 'bankAddress' | 'financeClear' | 'depositPaste' | 'depositColumns' | 'depositPreview'
type State = { data?: FinanceView; panel?: Panel; popup?: Popup; item?: LineItem; rows?: DepositRow[]; previewId?: number; error?: Key; busy?: boolean }
export const useFinance = create<State>(() => ({}))
const set = useFinance.setState
const dismiss = () => set({ popup: undefined, error: undefined, rows: undefined, item: undefined })
export function openFinance(item?: LineItem) {
  set({ panel: 'waiting', item, popup: item ? 'paymentAdd' : undefined, error: undefined })
  if (!useFinance.getState().data) void run({ type: 'read' })
}
async function run(action: FinanceAction) {
  const read = action.type === 'read'
  if (useFinance.getState().busy && action.type !== 'mailOff' && action.type !== 'clear') return false
  if (!read) set({ busy: true, error: undefined })
  try {
    const data = await window.office.finance!(action)
    if (typeof data === 'string') { set({ error: data }); return false }
    set(read ? { data } : { data, error: undefined })
    return true
  } catch {
    if (read) set({ data: undefined })
    set({ error: action.type === 'receipt' ? 'receiptFailed' :
      action.type === 'open' || action.type === 'address' ? 'bankFailed' : 'financeError' })
    return false
  } finally {
    if (!read) set({ busy: false })
  }
}
function preview(rows: DepositRow[]) {
  set(s => ({ rows, panel: 'waiting', popup: 'depositPreview', previewId: (s.previewId ?? 0) + 1, error: undefined }))
}
const dollars = (amount: number) => 'NT$' + amount.toLocaleString('en-US')
const time = (value: number) => new Date(value).toLocaleString(useOffice.getState().lang, {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Taipei',
})
function Description({ row }: { row: DepositRow }) {
  return <span>{row.date} · {dollars(row.amount)}{row.last && ' · ' + t('depositLast') + ' ' + row.last} {row.memo}</span>
}
function PaymentFields({ entry, item }: { entry?: Entry; item?: LineItem }) {
  const [name, rename] = useState(entry?.name ?? item?.name ?? '')
  const [note, write] = useState(entry?.note ?? '')
  const [hints] = useState(() => entry ?? paymentHints(item?.message ?? ''))
  const [amount, change] = useState(String(hints.amount ?? ''))
  const [last, digits] = useState(hints.last)
  const busy = useFinance(s => s.busy)
  return <form autoComplete="off" onSubmit={async e => {
    e.preventDefault()
    if (await run({ type: 'save', id: entry?.id, payment: { name, amount: Number(amount), last, note, lineId: item?.id } })) dismiss()
  }}>
    <label>{t('paymentName')}<input required maxLength={160} value={name} onChange={e => rename(e.target.value)} /></label>
    <div className="finance-pair">
      <label>{t('paymentAmount')}<input inputMode="numeric" pattern="[0-9]+" maxLength={7} required value={amount} onChange={e => change(e.target.value)} /></label>
      <label>{t('paymentDigits')}<input inputMode="numeric" pattern="[0-9]{5}" maxLength={5} value={last} onChange={e => digits(e.target.value)} /></label>
    </div>
    <p>{t('paymentHint')}</p>
    <label>{t('paymentNote')}<textarea rows={3} maxLength={1000} value={note} onChange={e => write(e.target.value)} /></label>
    <footer><button type="button" onClick={dismiss}>{t('cancel')}</button>
      <button className="primary" disabled={busy || !name.trim() || !validAmount(Number(amount)) || !validLast(last)}>{t('save')}</button></footer>
  </form>
}

const headers = { date: 'depositDate', amount: 'depositAmount', last: 'depositLast', memo: 'depositMemo' } as const
function ColumnPicker({ csv }: { csv: string[][] }) {
  const [cols, change] = useState(() => detectColumns(csv[0]))
  const indices = Object.values(cols).filter(i => i >= 0)
  return <>
    {(Object.keys(headers) as (keyof Columns)[]).map(key => <label key={key}>{t(headers[key])}
      <select value={cols[key]} onChange={e => change({ ...cols, [key]: Number(e.target.value) })}>
        <option value={-1}>{t(key === 'date' || key === 'amount' ? 'depositChoose' : 'depositSkip')}</option>
        {csv[0].map((name, i) => <option key={i} value={i}>{i + 1} · {name}</option>)}
      </select></label>)}
    <footer><button className="primary" disabled={cols.amount < 0 || cols.date < 0 || new Set(indices).size !== indices.length}
      onClick={() => preview(csvDeposits(csv, cols))}>{t('depositCheck')}</button></footer>
  </>
}
function Paste() {
  const [text, change] = useState('')
  return <>
    <p>{t('depositHelp')}</p>
    <label>{t('depositNotice')}<textarea autoComplete="off" spellCheck={false} rows={8} value={text} onChange={e => change(e.target.value)} /></label>
    <footer><button className="primary" disabled={!text.trim()} onClick={() => {
      try { preview(parseNotices(text)) } catch { set({ error: 'depositLimit' }) }
    }}>{t('depositCheck')}</button></footer>
  </>
}

function Deposits({ rows, data, importing = false }: { rows: DepositRow[]; data: FinanceView; importing?: boolean }) {
  const [page, turn] = useState(0)
  const cutoff = taipeiDate(Date.now() - 180 * 86400000)
  const key = (r: DepositRow) => JSON.stringify([r.date, r.amount, r.last, r.memo])
  const [existing] = useState(() => new Set(importing ? data.deposits.map(key) : []))
  const [skipped, skip] = useState(() => new Set(rows.flatMap((r, i) =>
    (r.date && r.date < cutoff) || existing.has(key(r)) ? [i] : [])))
  const [dates, change] = useState<Record<number, string>>({})
  const busy = useFinance(s => s.busy)
  const entries = new Map(data.entries.map(e => [e.depositId, e]))
  if (!rows.length) return <p role="status">{t(importing ? 'depositNone' : 'depositEmpty')}</p>
  if (importing && rows.length > 20000) return <p role="alert">{t('depositLimit')}</p>
  const selected = importing ? rows.flatMap((r, i) => skipped.has(i) ? [] : [{ ...r, date: dates[i] ?? r.date }]) : []
  return <>
    {importing && <p>{t('depositReview')}</p>}
    <table className="finance-table">
      <thead><tr>{importing && <th />}{Object.values(headers).map(h => <th key={h}>{t(h)}</th>)}{!importing && <th>{t('finance')}</th>}</tr></thead>
      <tbody>{rows.slice(page * 50, page * 50 + 50).map((r, index) => {
        const i = page * 50 + index
        const entry = entries.get(data.deposits[i]?.id)
        return <tr key={i}>
          {importing && <td><input type="checkbox" aria-label={t('depositInclude', { row: i + 1 })} checked={!skipped.has(i)}
            disabled={!!r.date && r.date < cutoff} onChange={e => {
              const next = new Set(skipped)
              if (e.target.checked) next.delete(i)
              else next.add(i)
              skip(next)
            }} /></td>}
          <td>{r.date || <input type="date" aria-label={t('depositDate')} min={cutoff} value={dates[i] ?? ''} onChange={e => change({ ...dates, [i]: e.target.value })} />}</td>
          <td>{dollars(r.amount)}</td><td>{r.last || '·'}</td><td>{r.memo}
            {existing.has(key(r)) && <small>{t('depositDuplicate')}</small>}</td>
          {!importing && <td>{entry ? entry.name + ' · ' + t(entry.status) : t('depositUnmatched')}</td>}
        </tr>
      })}</tbody>
    </table>
    {rows.length > 50 && <div className="row"><button disabled={!page} onClick={() => turn(page - 1)}>‹</button>
      {page + 1} / {Math.ceil(rows.length / 50)}<button disabled={(page + 1) * 50 >= rows.length} onClick={() => turn(page + 1)}>›</button></div>}
    {importing && <footer>{t('depositSelected', { count: selected.length })}
      <button className="primary" disabled={busy || !selected.length || selected.some(r => !validDate(r.date) || r.date < cutoff)}
        onClick={async () => { if (await run({ type: 'import', rows: selected })) dismiss() }}>{t('depositImport')}</button></footer>}
  </>
}
function Risk({ mailbox = false }: { mailbox?: boolean }) {
  const [checks, change] = useState([false, false, false])
  const { busy, error, data } = useFinance()
  const saved = data?.mail
  const risks = mailbox ? ['mailRisk1', 'mailRisk2', 'mailRisk3'] as const : ['bankRisk1', 'bankRisk2', 'bankRisk3'] as const
  return <form autoComplete="off" onSubmit={async e => {
    e.preventDefault()
    if (mailbox) {
      const form = new FormData(e.currentTarget)
      const senders = String(form.get('senders')).split('\n').map(s => s.trim()).filter(Boolean)
      if (await run({ type: 'mail', user: String(form.get('user')).trim(), pass: String(form.get('pass')), senders, checks })) dismiss()
    } else if (await run({ type: 'enable', checks })) { dismiss(); set({ panel: 'waiting' }) }
  }}>
    {mailbox ? <>
      <div className="finance-pair">
        <label>{t('mailUser')}<input name="user" type="email" autoComplete="off" required maxLength={254} defaultValue={saved?.user} /></label>
        <label>{t('mailPass')}<input name="pass" type="password" autoComplete="off" required pattern="( *[a-zA-Z]){16} *" /></label>
      </div>
      <div className="finance-line">
        <button type="button" className="link" onClick={() => act(window.office.openHelp(helpPages.appPasswords), 'openError')}>{t('mailHelp')}</button>
        <small>{t('mailSteps')}</small>
      </div>
      <label>{t('mailSenders')}<textarea name="senders" required rows={2} autoComplete="off"
        placeholder={t('mailLines')} defaultValue={saved?.senders.join('\n')} /></label>
      <p>{t('mailSenderHelp')}</p>
    </> : <p>{t('bankIntro')}</p>}
    {risks.map((key, i) =>
      <label key={key} className="finance-check"><input type="checkbox" checked={checks[i]} onChange={e =>
        change(checks.map((v, n) => n === i ? e.target.checked : v))} />{t(key)}</label>)}
    {mailbox && error && <p role="alert">{t(error)}</p>}
    <footer><button type="button" onClick={dismiss}>{t('cancel')}</button>
      <button className="primary" disabled={busy || !checks.every(Boolean)}>{t(mailbox ? 'save' : 'bankConsent')}</button></footer>
  </form>
}
function Address() {
  const [url, change] = useState('')
  const [host, confirm] = useState('')
  return host ? <>
    <strong className="bank-host">{host}</strong>
    <h3>{t('bankHost')}</h3>
    <footer><button onClick={() => confirm('')}>{t('back')}</button>
      <button className="primary" onClick={async () => { if (await run({ type: 'address', url, host })) dismiss() }}>{t('bankConfirm')}</button></footer>
  </> : <>
    <label>{t('bankAddress')}<input type="url" autoComplete="off" placeholder="https://" value={url} onChange={e => change(e.target.value.trim())} /></label>
    <p>{t('bankAddressHelp')}</p>
    <footer><button className="primary" disabled={!url} onClick={async () => {
      try {
        const u = new URL(url)
        if (u.username || u.password || u.search || u.hash) throw Error()
        confirm(await window.office.bankHost!(url))
        set({ error: undefined })
      } catch { set({ error: 'bankAddressHelp' }) }
    }}>{t('next')}</button></footer>
  </>
}

function LedgerList({ data, edit }: { data: FinanceView; edit: (entry: Entry) => void }) {
  const busy = useFinance(s => s.busy)
  const [ready, mark] = useState('')
  const deposits = new Map(data.deposits.map(d => [d.id, d]))
  const entries = new Map(data.entries.map(e => [e.id, e]))
  function decide(id: string, depositId: string, name?: string) {
    return <div className="actions" key={id}>
      <button disabled={busy} className={name ? '' : 'primary'} onClick={() => run({ type: 'confirm', id, depositId })}>
        {name && name + ' · '}{t('paymentConfirm')}</button>
      <button disabled={busy} className="plain" onClick={() => run({ type: 'reject', id, depositId })}>{t('paymentReject')}</button>
    </div>
  }
  return <>
    {!!data.choices.length && <h3>{t('paymentDecide')}</h3>}
    {data.choices.map(({ deposit, ids }) => <section className="finance-row" key={deposit.id}>
      <Description row={deposit} />
      {ids.map(id => {
        const e = entries.get(id)!
        return decide(id, deposit.id, e.name + (e.last ? ' · ' + e.last : '') + ' · ' + time(e.created))
      })}
    </section>)}
    {!data.entries.length && <p>{t('paymentEmpty')}</p>}
    {data.entries.map(e => {
      const match = e.depositId && deposits.get(e.depositId)
      return <section key={e.id} className="finance-row">
        <div className="finance-line"><strong>{e.name}</strong><b>{dollars(e.amount)}</b>
          <strong className={'payment-' + e.status}>{t(e.status)}</strong></div>
        <div className="finance-line"><time>{time(e.created)}</time>
          {e.last && <small>{t('depositLast')} {e.last}</small>}{e.lineId && <small>LINE</small>}
          {['waiting', 'possible'].includes(e.status) && <div className="actions">
            <button className="link" onClick={() => edit(e)}>{t('paymentEdit')}</button>
            <button className="plain" disabled={busy} onClick={() => run({ type: 'cancel', id: e.id })}>{t('paymentCancel')}</button>
          </div>}</div>
        {e.note && <p>{e.note}</p>}
        {match && <div className="finance-line"><Description row={match} />
          {e.status === 'possible' && decide(e.id, match.id)}</div>}
        {e.status === 'paid' && (ready === e.id ? <p role="status">{t('receiptReady')}</p> :
          <button className="link" disabled={busy} onClick={async () => {
            if (await run({ type: 'receipt', id: e.id })) mark(e.id)
          }}>{t('receiptCreate')}</button>)}
      </section>
    })}
  </>
}
function Options({ data }: { data: FinanceView }) {
  const { mail } = data
  const busy = useFinance(s => s.busy)
  return <>
    <label className="finance-check">
      <input type="checkbox" checked={data.automatic} onChange={e => run({ type: 'auto', enabled: e.target.checked })} />
      <span>{t('financeAuto')}<small>{t('financeAutoHelp')}</small></span>
    </label>
    <div className="finance-line">
      <button role="switch" aria-checked={!!data.acknowledged}
        onClick={() => data.acknowledged ? run({ type: 'disable' }) : set({ popup: 'bankEnable' })}>{t('bankWindow')}</button>
      {data.acknowledged && <time>{time(data.acknowledged)}</time>}
      {data.acknowledged && data.address && <button onClick={() => set({ popup: 'bankAddress' })}>{t('bankRemember')}</button>}
    </div>
    <p>{t('bankInstructions')}</p>
    <section className="finance-row">
      <h3>{t('mailTitle')}</h3>
      <p>{t('mailIntro')}</p>
      {mail && <>
        <div className="finance-line"><strong>{mail.user}</strong>
          {mail.checked && <time>{t('mailChecked', { time: time(mail.checked) })}</time>}</div>
        <p>{t('mailSenders')} · {mail.senders.join(', ')}</p>
        {mail.skipped > 0 && <p role="status">{t('mailSkipped', { count: mail.skipped })}</p>}
        {mail.error && <p role="alert">{t(mail.error)}</p>}
      </>}
      <div className="finance-line">
        {(!mail || mail.error === 'mailAuth') && <button onClick={() => set({ popup: 'mailSetup', error: undefined })}>{t('mailSetup')}</button>}
        {mail && <>
          <button disabled={busy || mail.error === 'mailAuth'} onClick={() => run({ type: 'mailCheck' })}>{t('mailCheck')}</button>
          <button className="plain finance-delete" onClick={() => run({ type: 'mailOff' })}>{t('mailOff')}</button>
        </>}
      </div>
    </section>
    <button className="plain finance-delete" onClick={() => set({ popup: 'financeClear' })}>{t('financeClear')}</button>
  </>
}

function Screen({ data, panel }: { data: FinanceView; panel: Panel }) {
  const { item, popup, rows, previewId, error, busy } = useFinance()
  const [entry, select] = useState<Entry>()
  // A LINE prefill or a bank read can open both dialogs in the same render.
  // Let the outer dialog enter the top layer first.
  const [mounted, ready] = useState(false)
  useEffect(() => { ready(true) }, [])
  const file = useRef<HTMLInputElement>(null)
  const csv = useRef<string[][]>([])
  useEffect(() => { if (popup !== 'depositColumns') csv.current = [] }, [popup])
  async function load(value: File) {
    try {
      if (value.size > 5 * 1024 * 1024) throw Error()
      const raw = decodeCsv(new Uint8Array(await value.arrayBuffer()))
      if (!raw.length) throw Error()
      if (needsPicker(raw[0])) {
        if (raw[0].length > 512) throw Error()
        csv.current = raw
        set({ popup: 'depositColumns', error: undefined })
      } else preview(csvDeposits(raw, detectColumns(raw[0])))
    } catch { set({ error: 'depositError' }) }
  }
  return <div className="finance" spellCheck={false}>
    <p>{t('financePrivacy')}</p>
    <div className="tabs">{(['waiting', 'deposits', 'financeSettings'] as const).map(key =>
      <button key={key} aria-pressed={panel === key} onClick={() => set({ panel: key, error: undefined })}>{t(key)}</button>)}</div>
    {panel !== 'financeSettings' && <div className="finance-line finance-tools">
      {panel === 'waiting' && <button className="primary" onClick={() => set({ popup: 'paymentAdd' })}>{t('paymentAdd')}</button>}
      <input hidden ref={file} type="file" accept=".csv,text/csv" onChange={e => {
        const picked = e.target.files?.[0]
        e.target.value = ''
        if (picked) void load(picked)
      }} />
      <button onClick={() => file.current?.click()}>{t('depositCsv')}</button>
      <button onClick={() => set({ popup: 'depositPaste' })}>{t('depositPaste')}</button>
      {data.acknowledged && <button onClick={() => data.address ? run({ type: 'open' }) : set({ popup: 'bankAddress' })}>{t('bankOpen')}</button>}
    </div>}
    {!popup && error && <p role="alert">{t(error)}</p>}
    {panel === 'financeSettings' ? <Options data={data} /> : panel === 'deposits' ?
      <Deposits data={data} rows={data.deposits} /> :
      <LedgerList data={data} edit={e => { select(e); set({ popup: 'paymentEdit' }) }} />}
    <p className="finance-later">{t('financeLater')}</p>
    {mounted && popup && <Modal key={popup} title={t(popup)} close={dismiss} wide={popup === 'depositPreview' || popup === 'mailSetup'}>
      {error && popup !== 'mailSetup' && <p role="alert">{t(error)}</p>}
      {popup === 'mailSetup' && <Risk mailbox />}
      {popup === 'bankEnable' && <Risk />}
      {popup === 'bankAddress' && <Address />}
      {popup === 'paymentAdd' && <PaymentFields item={item} />}
      {popup === 'paymentEdit' && <PaymentFields entry={entry} />}
      {popup === 'depositPaste' && <Paste />}
      {popup === 'depositColumns' && <ColumnPicker csv={csv.current} />}
      {popup === 'depositPreview' && <Deposits key={previewId} data={data} rows={rows!} importing />}
      {popup === 'financeClear' && <>
        <p>{t('financeWarning')}</p>
        <footer><button onClick={dismiss}>{t('cancel')}</button>
          <button disabled={busy} className="primary" onClick={async () => {
            if (await run({ type: 'clear' })) {
              csv.current = []
              select(undefined)
              dismiss()
              set({ panel: 'waiting' })
            }
          }}>{t('financeDelete')}</button></footer>
      </>}
    </Modal>}
  </div>
}

export function Finance() {
  const { data, panel, popup, error } = useFinance()
  useEffect(() => {
    void run({ type: 'read' })
    const off = window.office.onBankPreview!(preview)
    const offChange = window.office.onChange(() => {
      if (useFinance.getState().data?.mail) void run({ type: 'read' })
    })
    let today = taipeiDate(Date.now())
    const timer = setInterval(() => {
      const next = taipeiDate(Date.now())
      if (today !== next) { today = next; void run({ type: 'read' }) }
    }, 60000)
    return () => { off(); offChange(); clearInterval(timer) }
  }, [])
  if (!panel) return null
  return <Modal title={t('finance')} wide close={() => { dismiss(); set({ panel: undefined }) }}>
    {data ? <Screen data={data} panel={panel} /> :
      error ? <>
        <p role="alert">{t(error)}</p>
        {popup === 'financeClear' ? <>
          <p>{t('financeWarning')}</p>
          <button onClick={() => run({ type: 'clear' }).then(ok => {
            if (ok) { dismiss(); void run({ type: 'read' }) }
          })}>{t('financeDelete')}</button>
        </> : <button onClick={() => set({ popup: 'financeClear' })}>{t('financeClear')}</button>}
      </> : <p role="status">{t('progress')}</p>}
  </Modal>
}
