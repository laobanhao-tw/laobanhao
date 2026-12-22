import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { freeSeats, helpPages, remainingSeats, seatLimit, shirts, type OfficeView, type Office, type Failure, type Draft, type Hire, type Member, type Profile } from '../shared/model'
import { findRole } from '../shared/roles'
import { channelLabel } from '../shared/i18n'
import { Jobs, Points, Problem } from './Cloud'
import { Setup } from './Setup'
import { Floor } from './office/Floor'
import { freshSeed, Person } from './look/Person'
import { Engines, Errors, Identity, Languages, Logo, Modal } from './Controls'
import { act, report, t, update, useOffice } from './state'

type Close = { close: () => void }
function Editor({ member, profile, close }: { member?: Member; profile: Profile } & Close) {
  const office = useOffice(s => s.data!)
  const [data, set] = useState<Hire>(() =>
    member ?? {
      name: '',
      roleId: '',
      engine: profile.defaultEngine,
      look: { seed: freshSeed(useOffice.getState().data!.members.map(m => m.look.seed)), shirt: shirts[1] },
    },
  )
  const remaining = remainingSeats(office.members, office.cloud?.seats)
  const [available, ready] = useState(false)
  return (
    <Modal title={t(member ? 'edit' : 'hire')} close={close}>
      {!member && office.cloud?.packs.map(pack => {
        if (!pack.businessKind || !pack.suggested?.length) return null
        const needed = new Set(pack.suggested.filter(id => !office.members.some(m => m.roleId === id))).size
        return (
          <section className="suggestion" key={pack.id}>
            <strong>{pack.name[profile.language]}</strong>
            <button disabled={!needed || needed > remaining}
              onClick={async () => { if (await act(window.office.hireTeam(pack.id))) close() }}>
              {t('packTeam')}
            </button>
          </section>
        )
      })}
      <Identity value={data} change={set} />
      <h3>{t('engine')}</h3>
      <Engines value={data.engine} change={(engine) => set({ ...data, engine })} ready={ready} />
      <footer>
        <button onClick={close}>{t('cancel')}</button>
        <button
          className="primary"
          disabled={!data.name.trim() || !findRole(data.roleId, office.cloud?.packs) || !available}
          onClick={async () => {
            if (await act(window.office.member(data, member?.id))) close()
          }}
        >
          {t(member ? 'save' : 'hire')}
        </button>
      </footer>
    </Modal>
  )
}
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
function Settings({ profile, close }: { profile: Profile } & Close) {
  const cloud = useOffice(s => s.data?.cloud)
  const [points, prefer] = useState(!!profile.usePoints)
  const [engine, change] = useState(profile.defaultEngine)
  const [lang, language] = useState(profile.language)
  const [available, ready] = useState(false)
  return (
    <Modal title={t('settings')} close={close}>
      {cloud && <Points value={points} change={prefer} />}
      <h3>{t('language')}</h3>
      <Languages value={lang} change={language} />
      <h3>{t('defaultEngine')}</h3>
      <Engines value={engine} change={change} ready={ready} settings />
      <SoftwareUpdate />
      <footer>
        <button onClick={close}>{t('cancel')}</button>
        <button
          className="primary"
          disabled={!available}
          onClick={async () => {
            if (await act(window.office.settings(lang, engine, cloud ? points : undefined))) close()
          }}
        >
          {t('save')}
        </button>
      </footer>
    </Modal>
  )
}
function failureMessage(failure?: Failure) {
  return failure ? t(failure.kind, { engine: t(failure.engine) }) : t('taskError')
}
function History({ data, close }: { data: Office } & Close) {
  return (
    <Modal title={t('tasks')} close={close} wide>
      {!data.tasks.length && <p>{t('noTasks')}</p>}
      {data.tasks.map((task) => (
        <article className="history" key={task.id}>
          <div className="row">
            <time>{new Date(task.createdAt).toLocaleString(data.profile!.language)}</time>
            <small>{t(task.status)}</small>
          </div>
          <h3>{task.text}</h3>
          {task.steps.map((step, i) => (
            <section key={i}>
              <strong>{data.members.find((m) => m.id === step.memberId)?.name}</strong> · {t(step.status)}
              <p>{step.instruction}</p>
              {step.failure && <Problem failure={step.failure} />}
              <div className="body">{step.result}</div>
            </section>
          ))}
          {task.summary && (
            <p>
              <strong>{t('summary')}</strong> {task.summary}
            </p>
          )}
          {task.status === 'problem' && !task.steps.some((s) => s.failure) && (
            <Problem failure={task.failure} />
          )}
        </article>
      ))}
    </Modal>
  )
}
function DraftActions({ draft, body, close }: { draft: Draft; body: string; close?: () => void }) {
  const [copied, set] = useState(false)
  useEffect(() => set(false), [body])
  async function save(status: Draft['status']) {
    if (await act(window.office.draft(draft.id, body, status))) close?.()
  }
  return (
    <div className="actions">
      {draft.status === 'new' && (
        <button className="plain" onClick={() => save('dismissed')} disabled={!body.trim()}>
          {t('dismiss')}
        </button>
      )}
      <button
        disabled={!body.trim()}
        onClick={async () => set(await act(window.office.copyDraft(draft.id, body), 'copyError'))}
      >
        {t(copied ? 'copied' : 'copy')}
      </button>
      {close && (
        <button disabled={!body.trim()} onClick={() => save(draft.status)}>
          {t('save')}
        </button>
      )}
      {draft.status === 'new' && (
        <button className={close ? 'primary' : undefined} disabled={!body.trim()} onClick={() => save('approved')}>
          {t('approve')}
        </button>
      )}
    </div>
  )
}
function DraftCard({ draft, member }: { draft: Draft; member: Member }) {
  const [open, show] = useState(false)
  const [body, edit] = useState(draft.body)
  const lang = useOffice(s => s.lang)
  const title = draft.channel ? channelLabel(draft.channel, lang) : draft.title
  const help = draft.channel && <p className="hint">{t('paste', { channel: title })}</p>
  return (
    <article className="card">
      <div className="row">
        <Person {...member.look} />
        <div>
          <strong>{title}</strong>
          {title !== member.name && <small>{member.name}</small>}
        </div>
      </div>
      <p className="snippet">{draft.body}</p>
      <button
        className="link"
        onClick={() => {
          edit(draft.body)
          show(true)
        }}
      >
        {t('review')}
      </button>
      {help}
      <DraftActions draft={draft} body={draft.body} />
      {open && (
        <Modal title={title} close={() => show(false)} wide>
          <label>
            {t('draft')}
            <textarea aria-label={t('draft')} rows={12} value={body} onChange={(e) => edit(e.target.value)} />
          </label>
          {help}
          <DraftActions draft={draft} body={body} close={() => show(false)} />
        </Modal>
      )}
    </article>
  )
}
function Inbox({ data }: { data: Office }) {
  const [tab, select] = useState<Draft['status']>('new')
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
        <b className="count">{data.drafts.filter((d) => d.status === 'new').length}</b>
      </div>
      <div className="tabs">
        {(['new', 'approved', 'dismissed'] as const).map((key) => (
          <button key={key} aria-pressed={tab === key} onClick={() => select(key)}>
            {t(key)}
          </button>
        ))}
      </div>
      <div className="cards">
        {failures.map((failure, i) => (
          <Problem key={i} failure={failure} />
        ))}
        {visible.map((d) => (
          <DraftCard key={d.id} member={data.members.find((m) => m.id === d.memberId)!} draft={d} />
        ))}
        {!visible.length && !failures.length && (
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
              {m.name} · {findRole(m.roleId, data.cloud?.packs)?.name[data.profile!.language] ?? m.roleId}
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
  const [panel, set] = useState<'hire' | 'tasks' | 'settings' | Member>()
  const software = useOffice(s => s.data?.update)
  const [dismissed, dismiss] = useState<string>()
  const [text, write] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const cloud = useOffice(s => s.data?.cloud)
  const task = data.tasks[0]
  const full = remainingSeats(data.members, cloud?.seats) <= 0
  const busy = task?.status === 'working'
  const assistant = data.members.find((m) => m.isAssistant)!
  const close = () => set(undefined)
  return (
    <>
      <header>
        <Logo />
        <strong className="business">{profile.businessName}</strong>
        <nav>
          <button onClick={() => set('hire')}>
            <span aria-hidden="true">＋</span>
            {t('hire')}
          </button>
          <button onClick={() => set('tasks')}>{t('tasks')}</button>
          <button onClick={() => set('settings')}>{t('settings')}</button>
          <Languages
            value={profile.language}
            change={(l) => act(window.office.settings(l, profile.defaultEngine))}
          />
        </nav>
      </header>
      <main className="workspace">
        <div className="left">
          <Floor members={data.members} furniture={data.furniture} task={task} edit={set} />
          <section className="composer">
            <div className="row">
              <Person {...assistant.look} />
              <h3>{t('ask')}</h3>
              <small>
                {assistant.name} · {t(cloud && assistant.engine === 'demo' ? 'play' : assistant.engine)}
              </small>
            </div>
            <div aria-live="polite">
              {task && (
                <p className="summary">
                  {busy ? t('progress') : task.status === 'problem'
                    ? failureMessage(task.failure ?? task.steps.find((s) => s.failure)?.failure)
                    : task.summary}
                </p>
              )}
            </div>
            {cloud?.packError && <p role="alert">{t('packError')}</p>}
            <Jobs fill={value => { write(value); box.current?.focus() }} />
            <div className="row">
              <textarea
                ref={box}
                rows={2}
                aria-label={t('ask')}
                placeholder={t(profile.businessKind === 'personal' ? 'personalPlaceholder' : 'placeholder')}
                value={text}
                onChange={(e) => write(e.target.value)}
              />
              <button
                className="primary"
                disabled={!text.trim() || busy}
                onClick={async () => {
                  if (await act(window.office.submit(text), 'taskError')) write('')
                }}
              >
                {t('send')}
                <span aria-hidden="true">↗</span>
              </button>
            </div>
          </section>
        </div>
        <Inbox data={data} />
      </main>
      <div aria-live="polite">
        {software && (software.status === 'ready' || software.status === 'manual') && dismissed !== software.version &&
          <SoftwareUpdate dismiss={() => dismiss(software.version)} />}
      </div>
      {panel === 'settings' && <Settings profile={profile} close={close} />}
      {panel === 'tasks' && <History data={data} close={close} />}
      {panel === 'hire' && full && <FullOffice data={data} edit={set} close={close} />}
      {((panel === 'hire' && !full) || typeof panel === 'object') && (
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
      <Errors />
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
