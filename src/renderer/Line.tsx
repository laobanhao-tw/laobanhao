import { memberName } from '../shared/officeFlow'
import { openFinance } from './Finance'
import { useEffect, useRef, useState } from 'react'
import { helpPages, type Draft, type LineAction, type LineIssue, type LineItem, type LineSent, type LineView } from '../shared/model'
import { Modal } from './Controls'
import { act, t, useOffice } from './state'

const tab = { tab: 'Messaging API' }
function useLineAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<LineIssue>()
  async function run(action: LineAction) {
    if (busy) return false
    setBusy(true)
    try {
      const problem = await window.office.line(action)
      setError(problem)
      return !problem
    } catch {
      setError('lineNetwork')
      return false
    } finally { setBusy(false) }
  }
  return { busy, error, run }
}
function Help({ console = false }: { console?: boolean }) {
  const id = useOffice(s => s.data?.line?.basicId)
  const manager = id ? helpPages.lineManager + 'account/' + id + '/setting/response' : helpPages.lineManager
  return <button className="small" onClick={() => act(window.office.openHelp(
    console ? helpPages.lineDevelopers : manager), 'openError')}>
    {t(console ? 'lineConsole' : 'lineManager')}
  </button>
}

export function LineSettings({ close }: { close: () => void }) {
  const line = useOffice(s => s.data?.line)
  const { busy, error, run } = useLineAction()
  const [automatic, choose] = useState(line?.automatic ?? true)
  const [secret, setSecret] = useState('')
  const [channelId, setChannelId] = useState('')
  const [manual, showManual] = useState(false)
  const [website, setWebsite] = useState('')
  const [holding, setHolding] = useState(line?.holding ?? t('lineDefault'))
  const [links, setLinks] = useState(line?.links.join('\n') ?? '')
  const [saved, mark] = useState(false)
  useEffect(() => {
    if (line) {
      setSecret(''); setChannelId(''); choose(line.automatic)
      setLinks(line.links.join('\n')); setHolding(line.holding)
    }
  }, [line?.basicId])
  const issue = error ?? line?.issue
  const invalid = manual && ((!/^\d{5,20}$/.test(channelId.trim()) && !!channelId.trim()) ||
    (!/^[0-9a-f]{32}$/i.test(secret.trim()) && !!secret.trim()))
  return <Modal title={t('lineConnect')} close={close} wide>
    <div className="line-setup">
      {line && <div className="row">
        <strong>{line.name} · {line.basicId}</strong>
        {line.dropped > 0 && <small>{t('lineDropped', { count: line.dropped })}</small>}
      </div>}
      {line && !line.active && !busy && <div className="line-step"><p role="alert">{t('lineOff', tab)}</p><Help console /></div>}
      <div className="line-modes">
        {[true, false].map(value => <div key={String(value)}>
          <button aria-pressed={automatic === value} disabled={busy} onClick={() => { choose(value); mark(false) }}>
            {t(value ? 'lineAuto' : 'lineManual')}
          </button>
          <p>{t(value ? 'lineAutoHelp' : 'lineManualHelp')}</p>
        </div>)}
      </div>
      {!line && <>
        <label>{t('lineWebsite')}<input type="url" placeholder="https://" value={website} onChange={e => setWebsite(e.target.value)} /></label>
        <div className="line-step">
          <p>{t('lineSetupHelp')}</p>
          <button className="primary" disabled={busy} onClick={() =>
            run({ type: 'setup', automatic, website: website.trim() })}>{t('lineSetup')}</button>
        </div>
        <div><button className="plain" aria-expanded={manual} disabled={busy} onClick={() => showManual(!manual)}>
          {t('lineManualSetup')}
        </button></div>
        {manual && <>
          <ol>
            <li><div><p>{t('lineStep1', tab)}</p><Help /></div></li>
            <li><p>{t('lineStep2')}</p></li>
            <li><p>{t('lineStep3')}</p></li>
          </ol>
          <div className="line-fields">
            <label>Channel ID<input inputMode="numeric" autoComplete="off" value={channelId} onChange={e => setChannelId(e.target.value)} /></label>
            <label>Channel secret<input type="password" autoComplete="off" value={secret} onChange={e => setSecret(e.target.value)} /></label>
          </div>
        </>}
      </>}
      {automatic && (manual || (line && !line.automatic)) && <div className="line-step"><p>{t('lineDouble')}</p><Help /></div>}
      {line && <div className="line-fields">
        <label>{t('lineHold')}<textarea rows={3} maxLength={500} value={holding} onChange={e => { setHolding(e.target.value); mark(false) }} /></label>
        <label>{t('lineLinks')}<textarea rows={3} value={links} onChange={e => { setLinks(e.target.value); mark(false) }} /></label>
      </div>}
      <p>{t('linePrivacy')}</p>
      <p>{t('lineAI')}</p>
      <p>{t('lineOpen')}</p>
    </div>
    {(line || manual || issue) && <footer className="line-footer">
      {line && <button disabled={busy} onClick={async () => {
        if (await run({ type: 'disconnect' })) close()
      }}>{t('lineDisconnect')}</button>}
      {invalid && !line ? <p role="alert">{t('lineCredentials')}</p> : issue && issue !== 'lineOff' ? <p role="alert">{t(issue, tab)}</p> : saved && <p role="status">{t('lineSaved')}</p>}
      {!line ? manual && <button className="primary" disabled={busy || invalid || !secret.trim() || !channelId.trim()} onClick={() =>
        run({ type: 'connect', channelId, secret, website: website.trim(), automatic })}>{t(busy ? 'lineWorking' : 'lineStart')}</button>
        : <button className="primary" disabled={busy} onClick={async () => {
          mark(false)
          if (!await run({ type: 'settings', settings: { automatic, holding: holding.trim(),
            links: links.split('\n').map(s => s.trim()).filter(Boolean) } })) return
          if (!line.active) await run({ type: 'retry' })
          else mark(true)
        }}>{t(line.active ? 'save' : 'lineRetry')}</button>}
    </footer>}
  </Modal>
}

export function LineStatus({ line }: { line: LineView }) {
  const { run, error } = useLineAction()
  return <div className="line-status">
    <strong>{t(line.paused ? 'linePaused' : line.automatic ? 'lineOnAuto' : 'lineOnManual')}</strong>
    <button role="switch" aria-checked={line.paused} onClick={() => run({ type: 'pause', paused: !line.paused })}>
      {t('linePause')}
    </button>
    {error && <small role="alert">{t(error, tab)}</small>}
  </div>
}
function quota(line: LineView) {
  return line.left === null ? t('lineUnlimited') : line.left === undefined ? t('lineUnknown') : t('lineLeft', { count: line.left })
}
function Copy({ id, text }: { id: string; text: string }) {
  const [copied, mark] = useState(false)
  useEffect(() => mark(false), [text])
  return <button disabled={!text.trim()} onClick={async () => mark(await act(window.office.copyDraft(id, text), 'copyError'))}>
    {t(copied ? 'copied' : 'copy')}
  </button>
}
export function LineCard({ item, line, focus }: { item: LineItem; line: LineView; focus?: object }) {
  const { busy, error, run } = useLineAction()
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focus) card.current?.focus()
  }, [focus])
  const [edited, edit] = useState<string>()
  const [now, update] = useState(Date.now)
  const member = useOffice(s => s.data && memberName(s.data, item.memberId))
  useEffect(() => edit(undefined), [item.draft])
  const text = edited ?? item.draft
  const free = item.replyUntil > now
  const open = item.status === 'new'
  useEffect(() => {
    if (!open || !free) return
    const timer = setTimeout(() => update(Date.now()), Math.max(0, item.replyUntil - Date.now()) + 10)
    return () => clearTimeout(timer)
  }, [item.replyUntil, free, open])
  const problem = error ?? item.error
  return <article className="card line-card" ref={card} tabIndex={-1}>
    <strong>LINE · <bdi>{item.name}</bdi></strong>
    <p className="body" dir="auto">{item.message}</p>
    {open && <button className="link" onClick={() => openFinance(item)}>{t('paymentLine')}</button>}
    {item.drafting ? <p role="status">{t('progress')}</p> : <>
      {open ? <label>{member} · {t('draft')}
        <textarea rows={4} aria-label={t('draft')} value={text} maxLength={5000} onChange={e => edit(e.target.value)} />
      </label> : <p className="body">{text}</p>}
      {!!item.omittedDocuments?.length && <p className="hint">{t('docOmitted', { titles: item.omittedDocuments.join('、') })}</p>}
      {problem && <p role="alert">{t(problem, tab)}</p>}
      <div className="actions">
        {open && <button className="plain" disabled={busy} onClick={() => run({ type: 'skip', id: item.id, text })}>{t('dismiss')}</button>}
        <Copy id={item.id} text={text} />
        {open && <button className="primary" disabled={busy || line.paused || !text.trim() || text.length > 5000}
          onClick={() => run({ type: 'send', id: item.id, text, route: free ? 'reply' : 'push' })}>{t('lineSend')}</button>}
      </div>
      {open && <small>{free ? t('lineFree') : t('linePaid', { quota: quota(line) })}</small>}
    </>}
  </article>
}

export function SentCard({ item }: { item: LineSent }) {
  const lang = useOffice(s => s.lang)
  return <article className="card line-card">
    <strong><bdi>{item.name}</bdi>{item.automatic && ' · ' + t('lineAutomatic')}</strong>
    <time>{new Date(item.time).toLocaleString(lang)} · {t(item.route === 'broadcast' ? 'lineBroadcast' :
      item.route === 'push' ? 'linePush' : 'lineReply')}</time>
    {item.message && <p className="body" dir="auto">{item.message}</p>}
    {item.holding && <small>{t('lineAcknowledged')}</small>}
    <div className="body">{item.text}</div>
    <div className="actions"><Copy id={item.id} text={item.text} /></div>
  </article>
}
export function Broadcast({ draft }: { draft: Draft }) {
  const line = useOffice(s => s.data?.line)
  const [open, show] = useState(false)
  const [sent, mark] = useState(false)
  const { run, error, busy } = useLineAction()
  if (!line?.active) return null
  return <>
    <button className="link" disabled={line.paused || busy || sent} onClick={() => { show(true); void run({ type: 'quota' }) }}>
      {t(sent ? 'lineSent' : 'lineBroadcast')}
    </button>
    {open && <Modal title={t('lineBroadcast')} close={() => show(false)}>
      <p>{line.name} · {line.basicId}</p>
      <div className="body">{draft.body}</div>
      <h3>{quota(line)}</h3>
      <p>{t('lineCost')}</p>
      {error && <p role="alert">{t(error, tab)}</p>}
      <footer>
        <button onClick={() => show(false)}>{t('cancel')}</button>
        <button className="primary" disabled={busy || line.paused || !line.left && line.left !== null || draft.body.length > 5000}
          onClick={async () => {
            if (await run({ type: 'broadcast', id: draft.id, text: draft.body })) { show(false); mark(true) }
          }}>{t('lineConfirm')}</button>
      </footer>
    </Modal>}
  </>
}
