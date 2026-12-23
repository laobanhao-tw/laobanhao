import { ShopDialog, Today, type ShopTab, type TodayLinks } from './Shop'
import { FirstDay, Latest, submitMessage, Thread } from './Conversation'
import { memberName, questionCount } from '../shared/officeFlow'
import { todaySummary } from '../shared/shop'
import { BusinessDialog } from './Business'
import { ReadingDialog } from './Screenshots'
import { useTaskScreenshots } from './TaskScreenshots'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { freeSeats, helpPages, remainingSeats, seatLimit, shirts, type OfficeView, type Office, type Draft, type Revision, type Member, type Profile } from '../shared/model'
import { memberRole } from '../shared/roles'
import { channelLabel } from '../shared/i18n'
import { DesktopOnly, InstallHelp, ReloadBar, web } from './Phone'
import { Jobs, Points, Problem } from './Cloud'
import { Broadcast, LineCard, LineSettings, LineStatus, SentCard } from './Line'
import { Finance, openFinance } from './Finance'
import { Editor } from './Editor'
import { OpenQuestions, RememberPrompt, ReviseField } from './DraftLoop'
import { draftVersion } from '../core/draftLoop'
import { Setup } from './Setup'
import { Floor } from './office/Floor'
import { Person } from './look/Person'
import { Engines, Errors, Languages, Logo, Modal } from './Controls'
import { act, report, t, update, useOffice } from './state'

type Close = { close: () => void }
function SoftwareUpdate({ dismiss }: { dismiss?: () => void }) {
  const { currentVersion, update } = useOffice(s => s.data!)
  if (!update) return null
  const { status, notes, version = '', percent = 0 } = update
  const manual = status === 'manual'
  const ready = status === 'ready'
  const title = dismiss ? t('updateTitle', { version }) : t('softwareUpdate')
  return (
    <section className={dismiss ? 'update-toast' : 'update-settings'} aria-label={title}>
      {dismiss ? (
        <>
          <div className="row">
            <h3>{title}</h3>
            <button className="plain x" aria-label={t('close')} onClick={dismiss}>×</button>
          </div>
          {!!notes?.length && <ul>{notes.map((note, i) => <li key={i}>{note}</li>)}</ul>}
        </>
      ) : (
        <>
          <h3>{title}</h3>
          <div className="row">
            <span>{t('currentVersion', { version: currentVersion! })}</span>
            <button disabled={['checking', 'downloading', 'ready'].includes(status)}
              onClick={() => act(window.office.checkUpdate(), 'update_error')}>{t('checkUpdate')}</button>
          </div>
          <p role="status">{t(`update_${status}`, { version, percent })}</p>
        </>
      )}
      {manual && (
        <>
          <ol>{t('updateSteps').split('\n').map(step => <li key={step}>{step}</li>)}</ol>
          <p>{t('updateKeep')}</p>
          <button className="primary" onClick={() => act(window.office.openHelp(helpPages.updates), 'openError')}>
            {t('updateDownload')}
          </button>
        </>
      )}
      {ready && (
        <div className="actions">
          {dismiss && <button onClick={dismiss}>{t('updateLater')}</button>}
          <button className="primary" onClick={() => act(window.office.installUpdate(), 'update_error')}>
            {t('updateNow')}
          </button>
        </div>
      )}
    </section>
  )
}
function Settings({ profile, close, openShop }: { profile: Profile; openShop: (tab: ShopTab) => void } & Close) {
  const cloud = useOffice(s => s.data?.cloud)
  const [businessOpen, showBusiness] = useState(false)
  const [lineOpen, showLine] = useState(false)
  const [notifications, setNotifications] = useState(profile.notifyOnCompletion !== false)
  const [points, prefer] = useState(!!profile.usePoints)
  const [engine, change] = useState(profile.defaultEngine)
  const [lang, language] = useState(profile.language)
  const [available, ready] = useState(false)
  return (
    <Modal title={t('settings')} close={close}>
      {!web && <button className="line-connect" onClick={() => openFinance()}>{t('finance')}</button>}
      <button className="line-connect" onClick={() => showBusiness(true)}>{t('businessFacts')}</button>
      <div className="row shop-actions shop-settings">
        {(['today', 'schedules', 'todos', 'usage', 'documents', 'backup'] as const).map(tab =>
          <button key={tab} onClick={() => openShop(tab)}>{t(tab)}</button>)}
      </div>
      {businessOpen && <BusinessDialog business={profile.business} close={() => showBusiness(false)} />}
      {web && <InstallHelp />}
      {web && <DesktopOnly line />}
      {!web && cloud && <button className="line-connect" onClick={() => showLine(true)}>{t('lineConnect')}</button>}
      {lineOpen && <LineSettings close={() => showLine(false)} />}
      {cloud && <Points value={points} change={prefer} />}
      <h3>{t('language')}</h3>
      <Languages value={lang} change={language} />
      <h3>{t('defaultEngine')}</h3>
      <Engines value={engine} change={change} ready={ready} settings />
      {!web && <label className="row notify-setting">
        <input type="checkbox" checked={notifications} onChange={event => setNotifications(event.target.checked)} />
        {t('notifyOnCompletion')}
      </label>}
      <SoftwareUpdate />
      <footer>
        <button onClick={close}>{t('cancel')}</button>
        <button
          className="primary"
          disabled={!available}
          onClick={async () => {
            if (await act(window.office.settings(lang, engine, cloud ? points : undefined, web ? undefined : notifications))) close()
          }}
        >
          {t('save')}
        </button>
      </footer>
    </Modal>
  )
}
function History({ data, close }: { data: Office } & Close) {
  return (
    <Modal title={t('tasks')} close={close} wide>
      {!data.tasks.length && <p>{t('noTasks')}</p>}
      {data.tasks.map((task) => (
        <article className="history" key={task.id}>
          <div className="row">
            <time>{new Date(task.createdAt).toLocaleString(data.profile!.language)}</time>
            {task.scheduleId && <small>{t('scheduled')}</small>}
            <small>{t(task.interrupted ? 'interrupted' : task.status)}</small>
          </div>
          <h3>{task.text}</h3>
          {task.screenshotText && <>
            <h4>{t('screenshotContents')}</h4>
            <p className="screenshot-text">{task.screenshotText}</p>
          </>}
          {task.steps.map((step, i) => (
            <section key={i}>
              <strong>{memberName(data, step.memberId)}</strong> · {t(step.status)}
              <p>{step.instruction}</p>
              {step.failure && <Problem failure={step.failure} />}
              {!task.interrupted && step.status === 'problem' && <button
                disabled={data.tasks.some(task => task.status === 'working')}
                onClick={() => act(window.office.retryStep(task.id, i), 'taskError')}>{t('retryStep')}</button>}
              <div className="body">{step.result}</div>
            </section>
          ))}
          {task.summary && (
            <p>
              <strong>{t('summary')}</strong> {task.summary}
            </p>
          )}
          {task.interrupted && <button disabled={data.tasks.some(task => task.status === 'working')}
            onClick={() => act(window.office.redoTask(task.id), 'taskError')}>{t('redoTask')}</button>}
          {!task.interrupted && task.status === 'problem' && !task.steps.some((s) => s.failure) && (
            <Problem failure={task.failure} />
          )}
        </article>
      ))}
    </Modal>
  )
}
function DraftActions({ draft, body, editing, disabled, handled }: {
  draft: Draft
  body: string
  editing?: boolean
  disabled: boolean
  handled: (action: 'copy' | 'save' | Draft['status']) => void
}) {
  const [copied, set] = useState(false)
  useEffect(() => set(false), [body])
  async function save(status: Draft['status'], action: 'save' | Draft['status'] = status) {
    if (await act(window.office.draft(draft.id, body, status))) handled(action)
  }
  return (
    <div className="actions">
      {draft.status === 'new' && (
        <button className="plain" onClick={() => save('dismissed')} disabled={disabled}>{t('dismiss')}</button>
      )}
      <button disabled={disabled} onClick={async () => {
        const ok = await act(window.office.copyDraft(draft.id, body), 'copyError')
        set(ok)
        if (ok) handled('copy')
      }}>{t(copied ? 'copied' : 'copy')}</button>
      {editing && <button disabled={disabled} onClick={() => save(draft.status, 'save')}>{t('save')}</button>}
      {draft.status === 'new' && (
        <button className={editing ? 'primary' : undefined} disabled={disabled} onClick={() => save('approved')}>
          {t('approve')}
        </button>
      )}
    </div>
  )
}
function DraftCard({ draft, member, former, visible, showNew, target }: {
  draft: Draft; member: Member; former?: boolean; visible: boolean; showNew: () => void; target?: { id: string }
}) {
  const [open, show] = useState(false)
  useEffect(() => { if (target?.id === draft.id) show(true) }, [target, draft.id])
  const [back, step] = useState(0)
  const [edited, edit] = useState<string>()
  const [pending, setPending] = useState(false)
  const [offer, setOffer] = useState<{ rule: string; close?: boolean }>()
  const lang = useOffice(s => s.lang)
  const title = draft.channel ? channelLabel(draft.channel, lang) : draft.title
  const help = draft.channel && <p className="hint">{t('paste', { channel: title })}</p>
  const stored = draftVersion(draft, back)
  const body = edited ?? stored
  const busy = pending || !!draft.revising
  const disabled = busy || !body.trim()
  const versions = draft.versions?.length ?? 0
  function close() {
    show(false)
    edit(undefined)
    setOffer(undefined)
  }
  async function revise(revision: Revision, typed = false) {
    setPending(true)
    setOffer(undefined)
    try {
      const ok = await window.office.reviseDraft(draft.id, body, revision)
      if (ok) {
        showNew()
        step(0)
        edit(undefined)
        if (!former && typed && 'instruction' in revision) setOffer({ rule: revision.instruction })
      }
      return ok
    } catch {
      report('saveError')
      return false
    } finally {
      setPending(false)
    }
  }
  const questions = !back && draft.questions?.length ? (
    <OpenQuestions key={JSON.stringify(draft.questions)} questions={draft.questions} disabled={disabled}
      skip={() => window.office.skipQuestions(draft.id)} send={revision => void revise(revision)} />
  ) : null
  const changes = <>
    {!!versions && <div className="draft-options" aria-label={t('draft')}>
      <button disabled={busy || back >= versions} onClick={() => { step(back + 1); edit(undefined) }}>{t('previousVersion')}</button>
      <button disabled={busy || !back} onClick={() => { step(back - 1); edit(undefined) }}>{t('nextVersion')}</button>
    </div>}
    <ReviseField disabled={disabled} revise={(instruction, typed) => revise({ instruction }, typed)} />
    {busy && <p role="status">{t('revisingDraft')}</p>}
    {!busy && draft.revisionFailure && <Problem failure={draft.revisionFailure} />}
    {offer && <RememberPrompt memberId={member.id} instruction={offer.rule} close={() => {
      if (offer.close) close()
      else setOffer(undefined)
    }} />}
  </>
  return <>
    {visible && <article className="card">
      <div className="row">
        <Person {...member.look} />
        <div>
          <strong>{title}</strong>
          {(former || title !== member.name) && <small>{former ? t('formerName', { name: member.name }) : member.name}</small>}
        </div>
      </div>
      {!open && questions}
      <p className="snippet">{stored}</p>
      <button className="link" disabled={busy} onClick={() => show(true)}>{t('review')}</button>
      {help}
      {!open && changes}
      <DraftActions draft={draft} body={stored} disabled={busy || !stored.trim()} handled={action => {
        if (action !== 'copy') step(0)
      }} />
      {draft.status === 'approved' && !busy && <Broadcast draft={draft} />}
    </article>}
    {open && <Modal title={title} close={close} wide>
      {former && <p>{t('formerName', { name: member.name })}</p>}
      {!!draft.omittedDocuments?.length && <p className="hint">{t('docOmitted', { titles: draft.omittedDocuments.join('、') })}</p>}
      {questions}
      <label>
        {t('draft')}
        <textarea aria-label={t('draft')} rows={12} value={body} disabled={busy} onChange={event => edit(event.target.value)} />
      </label>
      {help}
      {changes}
      <DraftActions draft={draft} body={body} editing disabled={disabled} handled={action => {
        if (!former && (action === 'approved' || action === 'copy') && body.trim() !== stored.trim()) {
          setOffer({ rule: '', close: action === 'approved' })
          if (action === 'approved') { step(0); edit(undefined) }
        } else if (action !== 'copy') {
          step(0)
          close()
        }
      }} />
    </Modal>}
  </>
}
function QuestionCount({ count }: { count: number }) {
  return <b className="count question-count" aria-label={t('openQuestionCount', { count })}>
    <span aria-hidden="true">? </span>{count}
  </b>
}
function Inbox({ data, target }: { data: OfficeView; target?: { id: string; line?: boolean } }) {
  const line = data.line?.active ? data.line : undefined
  const [selected, select] = useState<Draft['status'] | 'lineSent'>('new')
  useEffect(() => {
    const draft = data.drafts.find(draft => draft.id === target?.id)
    if (target?.line) select('new')
    else if (draft) select(draft.status)
  }, [target])
  const tab = !line && selected === 'lineSent' ? 'new' : selected
  const waiting = line?.items.filter(i => i.status === 'new').length ?? 0
  const items = line?.items.filter(i => i.status === tab) ?? []
  const sent = tab === 'lineSent' ? line?.sent ?? [] : []
  const tabs = line ? ['new', 'lineSent', 'approved', 'dismissed'] as const : ['new', 'approved', 'dismissed'] as const
  const approved = data.drafts.filter(d => d.status === 'approved').length
  const [previous, remember] = useState(approved)
  useEffect(() => {
    if (approved === previous) return
    const timer = setTimeout(() => remember(approved), 900)
    return () => clearTimeout(timer)
  }, [approved, previous])
  const latest = data.tasks[0]
  const failures = latest?.failure ? [latest.failure] : latest?.steps.flatMap((s) => s.failure ?? []) ?? []
  const visible = data.drafts.filter((d) => d.status === tab)
  const questions = questionCount(data.drafts)
  return (
    <aside>
      {approved > previous && (
        <div key={approved} className="confetti" aria-hidden="true">
          {Array.from({ length: 24 }, (_, i) => (
            <i key={i} style={{
              background: shirts[i % shirts.length],
              '--dx': Math.cos(i * 2.4) * (94 + i * 4) + 'px',
              '--dy': Math.sin(i * 2.4) * (80 + i * 4) - 35 + 'px',
            } as CSSProperties} />
          ))}
        </div>
      )}
      <div className="row">
        <h2>{t('inbox')}</h2>
        <b className="count">{waiting + data.drafts.filter((d) => d.status === 'new').length}</b>
        {!!questions && <QuestionCount count={questions} />}
      </div>
      {line && <p className="line-today">{t('lineToday', { count: line.today, cap: line.cap })}</p>}
      {line && line.today >= line.cap && <p role="status">{t(line.cap === 50 ? 'lineFreeCap' : 'linePackCap')}</p>}
      {line?.issue && <p role="alert">{t(line.issue, { tab: 'Messaging API' })}</p>}
      <div className="tabs">
        {tabs.map((key) => (
          <button key={key} aria-pressed={tab === key} onClick={() => select(key)}>
            {t(key)}
          </button>
        ))}
      </div>
      <div className="cards">
        {failures.map((failure, i) => (
          <Problem key={i} failure={failure} />
        ))}
        {sent.map(item => <SentCard key={item.id} item={item} />)}
        {line && items.map(item => <LineCard key={item.id} item={item} line={line} focus={target?.line && target.id === item.id ? target : undefined} />)}
        {data.drafts.map(draft => {
          const member = data.members.find(m => m.id === draft.memberId)
          return <DraftCard key={draft.id} member={member ?? data.formerMembers!.find(m => m.id === draft.memberId)!}
            former={!member} draft={draft} target={target} visible={draft.status === tab} showNew={() => select('new')} />
        })}
        {!visible.length && !items.length && !sent.length && !failures.length && (
          <div className="empty">
            <svg aria-hidden="true" width="104" height="86" viewBox="0 0 104 86">
              <ellipse cx="52" cy="76" rx="45" ry="6" fill="#eee7d8" />
              <path d="M10 51L23 24H81L94 51V73H10Z" fill="#a4c9bb" stroke="#386e65" strokeWidth="2" />
              <g transform="rotate(-8 50 36)">
                <rect
                  x="28"
                  y="9"
                  width="49"
                  height="53"
                  rx="5"
                  fill="#fff8e6"
                  stroke="#af895d"
                  strokeWidth="2"
                />
                <path
                  d="M36 22H68M36 31H61M36 40H54"
                  stroke="#c9a374"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </g>
              <path
                d="M10 48H36Q38 61 52 61T68 48H94V69Q94 75 88 75H16Q10 75 10 69Z"
                fill="#70ae9d"
                stroke="#386e65"
                strokeWidth="2"
              />
              <path d="M81 6L85 14L92 17L85 20L81 28L78 20L70 17L78 14Z" fill="#db6838" />
            </svg>
            <h3>{t(tab === 'new' ? 'empty' : `empty_${tab}`)}</h3>
            {tab === 'new' && <p>{t('emptyHelp')}</p>}
          </div>
        )}
      </div>
    </aside>
  )
}
function FullOffice({ data, edit, close }: { data: OfficeView; edit: (m: Member) => void } & Close) {
  const team = data.members.filter(m => !m.isAssistant)
  const [id, select] = useState(team[0].id)
  const limit = seatLimit(data.cloud?.seats)
  return (
    <Modal title={t('seatsFull')} close={close}>
      <p>{t('freeOffice', { count: freeSeats })}</p>
      {limit > freeSeats && <p>{t('currentSeats', { count: limit })}</p>}
      <label className="swap">
        {t('chooseMember')}
        <select value={id} onChange={e => select(e.target.value)}>
          {team.map(m => (
            <option key={m.id} value={m.id}>
              {m.name} · {memberRole(m, data.cloud?.packs)?.name[data.profile!.language] ?? m.roleId}
            </option>
          ))}
        </select>
      </label>
      {!data.pricing && <p>{t('noPricing')}</p>}
      <footer>
        <button disabled={!data.pricing} onClick={() => data.pricing && act(window.office.openHelp(data.pricing), 'openError')}>
          {t('largerOffice')}
        </button>
        <button className="primary" onClick={() => edit(team.find(m => m.id === id)!)}>{t('swap')}</button>
      </footer>
    </Modal>
  )
}
function Desktop({ data }: { data: OfficeView }) {
  const profile = data.profile!
  const [panel, set] = useState<'hire' | 'full' | 'tasks' | 'settings' | 'business' | Member>()
  const software = useOffice(s => s.data?.update)
  const [dismissed, dismiss] = useState<string>()
  const [drafts, showDrafts] = useState(false)
  const [target, focusDraft] = useState<{ id: string; line?: boolean }>()
  const [shopTab, setShop] = useState<ShopTab | undefined>(() =>
    data.shopDesktop && data.shop?.schedules?.some(job => job.missed) ? 'schedules' : undefined)
  const [taskTarget, focusTask] = useState<{ id: string }>()
  const [thread, showThread] = useState(false)
  const threadButton = useRef<HTMLButtonElement>(null)
  function closeThread() {
    showThread(false)
    focusTask(undefined)
    setTimeout(() => threadButton.current?.focus())
  }
  function openDraft(id: string) {
    if (web) { showThread(false); showDrafts(true) }
    focusDraft({ id })
  }
  const jump = () => { set(undefined); setShop(undefined) }
  const links: TodayLinks = {
    open: setShop,
    drafts: () => {
      const draft = data.drafts.find(d => d.status === 'new')
      if (draft) { jump(); openDraft(draft.id) }
    },
    questions: () => {
      const draft = data.drafts.find(d => d.status === 'new' && d.questions?.length)
      if (draft) { jump(); openDraft(draft.id) }
    },
    payments: () => { jump(); openFinance() },
    line: () => {
      const id = data.line?.items.find(item => item.status === 'new')?.id
      if (id) { jump(); focusDraft({ id, line: true }) }
    },
  }
  function openTask(id: string) {
    jump()
    showDrafts(false)
    showThread(true)
    focusTask({ id })
  }
  const [text, write] = useState('')
  const [submitting, submit] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const cloud = useOffice(s => s.data?.cloud)
  useEffect(() => {
    if (!web || !box.current || !matchMedia('(max-width: 1023px)').matches) return
    const area = box.current
    area.style.height = 'auto'
    area.style.height = area.scrollHeight + 2 + 'px'
  }, [text, drafts])
  const task = data.tasks.find(task => task.status === 'working') ?? data.tasks.find(task => task.status !== 'queued')
  const full = remainingSeats(data.members, cloud?.seats) <= 0
  const screenshots = useTaskScreenshots(submitting)
  const assistant = data.members.find((m) => m.isAssistant)!
  const close = () => set(undefined)
  const summary = todaySummary(data, data.shopDesktop ? data.shopNow ?? Date.now() : Date.now())
  const waitingToday = summary.drafts + summary.questions + (summary.todo ?? 0) +
    (data.shop?.schedules?.filter(job => job.paused).length ?? 0)
  const who = `${assistant.name} · ${t((assistant.engine ?? profile.defaultEngine) === 'demo' && cloud && !web ? 'play' : assistant.engine ?? profile.defaultEngine)}`
  return (
    <>
      <header className={drafts ? 'show-drafts' : undefined}>
        <Logo />
        <strong className="business">{profile.businessName}</strong>
        {data.line?.active && <LineStatus line={data.line} />}
        <nav>
          <button onClick={() => set(full ? 'full' : 'hire')}>
            <span aria-hidden="true">＋</span>
            {t('hire')}
          </button>
          <button onClick={() => set('tasks')}>{t('tasks')}</button>
          <button onClick={() => setShop('today')}>{t('today')}{waitingToday > 0 && <> <b className="count">{waitingToday}</b></>}</button>
          <button onClick={() => set('settings')}>{t('settings')}</button>
          <Languages
            value={profile.language}
            change={(l) => act(window.office.settings(l, profile.defaultEngine))}
          />
        </nav>
      </header>
      <main className={drafts ? 'workspace show-drafts' : 'workspace'}>
        <div className={thread ? 'left thread-open' : 'left'}>
          {thread && <Thread data={data} openDraft={openDraft} close={closeThread} target={taskTarget}
            today={<Today data={data} links={links} />}>{who}</Thread>}
          <Floor members={data.members} furniture={data.furniture} drafts={data.drafts} task={task} edit={set} />
          <section className="composer">
            <div className="row conversation-bar">
              <Person {...assistant.look} />
              {data.tasks.length ? <Latest data={data} openRef={threadButton} open={() => showThread(true)} /> : <>
                {web ? <h3>{t('conversation')}</h3> : <button className="link small" ref={threadButton}
                  aria-label={t('openThread')} onClick={() => showThread(true)}>{t('conversation')}</button>}
                <small>{who}</small>
              </>}
            </div>
            <FirstDay data={data} business={() => set('business')}
              fill={value => { write(value); box.current?.focus() }}
              review={() => { if (data.drafts[0]) openDraft(data.drafts[0].id) }} />
            {cloud?.packError && <p role="alert">{t('packError')}</p>}
            <Jobs fill={value => { write(value); box.current?.focus() }} />
            <div className="row compose-input">
              <textarea
                {...screenshots.area}
                ref={box}
                rows={2}
                aria-label={t('ask')}
                placeholder={t(profile.businessKind === 'personal' ? 'personalPlaceholder' : 'placeholder')}
                value={text}
                onChange={(e) => write(e.target.value)}
              />
              <button
                className="primary"
                disabled={!text.trim() || submitting || screenshots.pending}
                onClick={async () => {
                  submit(true)
                  if (await submitMessage(text, screenshots.text || undefined)) {
                    write('')
                    screenshots.clear()
                    showThread(false)
                  }
                  submit(false)
                }}
              >
                {t('send')}
                <span aria-hidden="true">↗</span>
              </button>
            </div>
            {screenshots.controls}
          </section>
        </div>
        <Inbox data={data} target={target} />
      </main>
      {web && <nav className="phone-tabs">
        <button aria-pressed={!drafts && panel !== 'settings'} onClick={() => showDrafts(false)}>{t('office')}</button>
        <button aria-pressed={drafts && panel !== 'settings'} onClick={() => showDrafts(true)}>
          {t('phoneDrafts')}
          {questionCount(data.drafts) > 0 ? <QuestionCount count={questionCount(data.drafts)} />
            : <b className="count">{data.drafts.filter(d => d.status === 'new').length}</b>}
        </button>
        <button aria-pressed={panel === 'settings'} onClick={() => set('settings')}>{t('settings')}</button>
      </nav>}
      <div aria-live="polite">
        {software && (software.status === 'ready' || software.status === 'manual') && dismissed !== software.version &&
          <SoftwareUpdate dismiss={() => dismiss(software.version)} />}
      </div>
      {!web && <Finance />}
      {panel === 'settings' && <Settings profile={profile} close={close} openShop={setShop} />}
      {shopTab && <ShopDialog key={shopTab} tab={shopTab} links={links} openTask={openTask} close={() => setShop(undefined)} />}
      {panel === 'business' && <BusinessDialog business={profile.business} close={close} />}
      {panel === 'tasks' && <History data={data} close={close} />}
      {panel === 'full' && <FullOffice data={data} edit={set} close={close} />}
      {(panel === 'hire' || typeof panel === 'object') && (
        <Editor profile={profile} close={close} member={panel === 'hire' ? undefined : panel} />
      )}
    </>
  )
}
function App() {
  const { data, lang } = useOffice()
  useEffect(() => {
    document.documentElement.lang = lang
    document.title = t('brand')
  }, [lang])
  useEffect(() => {
    const stop = window.office.onChange(update)
    window.office
      .read()
      .then(update)
      .catch(() => report('loadError'))
    return stop
  }, [])
  return (
    <>
      {data && (data.profile ? <Desktop data={data} /> : <Setup />)}
      {web && <ReloadBar />}
      <ReadingDialog />
      <Errors />
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
