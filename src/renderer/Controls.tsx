import { useEffect, useState, type ReactNode, useRef } from 'react'
import {
  engines,
  helpPages,
  shirts,
  type Availability,
  type Engine,
  type Hire,
  type Language,
  type Look,
} from '../shared/model'
import { roles } from '../shared/roles'
import { freshSeed, Person } from './look/Person'
import { act, t, useOffice, report } from './state'

export function Logo() {
  return (
    <div className="logo">
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="36" rx="11" fill="#08665e" />
        <path d="M8 15h20v13H8Z" fill="#fff3ce" />
        <path d="M10 8h16l4 8H6Z" fill="#ff9a65" />
        <path d="M15 8h6l1 8h-8Z" fill="#ffdfb0" />
        <path d="M12 21h4v7h-4zm8 0h5v4h-5z" fill="#08665e" />
        <path d="M6 16a4 4 0 0 0 8 0m8 0a4 4 0 0 0 8 0" fill="#dc6538" />
        <path d="M14 16a4 4 0 0 0 8 0" fill="#ffd193" />
      </svg>
      {t('brand')}
    </div>
  )
}
export function Modal({
  title,
  close,
  children,
  wide,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} className={wide ? 'wide' : ''} onCancel={close}>
      <div className="modal-head">
        <h2>{title}</h2>
        <button className="plain x" aria-label={t('close')} onClick={close}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function Errors() {
  const error = useOffice((s) => s.error)
  return error ? (
    <Modal title={t('brand')} close={() => report()}>
      <p role="alert">{t(error)}</p>
    </Modal>
  ) : null
}
export function Languages({ value, change }: { value: Language; change: (l: Language) => void }) {
  return (
    <div className="languages" role="group" aria-label={t('language')}>
      {(['zh-TW', 'en'] as const).map((l) => (
        <button key={l} lang={l} aria-pressed={l === value} onClick={() => change(l)}>
          {t(l)}
        </button>
      ))}
    </div>
  )
}
export function Appearance({ value, change }: { value: Look; change: (v: Look) => void }) {
  const members = useOffice(s => s.data?.members ?? [])
  return (
    <div className="appearance">
      <div className="portrait">
        <Person {...value} />
      </div>
      <div>
        <strong>{t('shirt')}</strong>
        <div className="swatches">
          {shirts.map((shirt, i) => (
            <button
              key={shirt}
              style={{ backgroundColor: shirt }}
              aria-label={t('color', { number: i + 1 })}
              aria-pressed={value.shirt === shirt}
              onClick={() => change({ ...value, shirt })}
            />
          ))}
        </div>
        <button className="small" onClick={() => change({ ...value, seed: freshSeed([value.seed, ...members.map(m => m.look.seed)]) })}>
          {t('generate')}
        </button>
      </div>
    </div>
  )
}
export function Identity({ value, change }: { value: Hire; change: (h: Hire) => void }) {
  const lang = useOffice((s) => s.lang)
  const packs = useOffice(s => s.data?.cloud?.packs)
  return (
    <>
      <label>
        {t('name')}
        <input value={value.name} onChange={(e) => change({ ...value, name: e.target.value })} />
      </label>
      {value.roleId !== 'assistant' && (
        <label>
          {t('role')}
          <select value={value.roleId} onChange={(e) => change({ ...value, roleId: e.target.value })}>
            {roles
              .filter((r) => r.id !== 'assistant')
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name[lang]}
                </option>
              ))}
            {packs?.map(p => (
              <optgroup label={p.name[lang]} key={p.id}>
                {p.roles.map(r => <option key={r.id} value={r.id}>{r.name[lang]}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      <Appearance value={value.look} change={(look) => change({ ...value, look })} />
    </>
  )
}
export function Engines({
  value,
  change,
  ready,
  settings,
}: {
  settings?: boolean
  value: Engine
  change: (e: Engine) => void
  ready: (r: boolean) => void
}) {
  const cloud = useOffice(s => s.data?.cloud)
  const [available, set] = useState<Availability>()
  const [key, setKey] = useState('')
  const [checked, mark] = useState<Engine>()
  const refresh = () => void act(window.office.detect().then((result) => {
    set(result)
    mark(value)
  }), 'checkError')
  useEffect(refresh, [])
  useEffect(() => ready(value === 'demo' || !!available?.[value]), [value, available, ready])
  return (
    <div className="engines">
      {engines.filter(id => cloud || id !== 'builtin').map((id) => (
        <div className="engine" key={id}>
          <button aria-pressed={id === value} onClick={() => { change(id); mark(undefined) }}>
            <span>
              <b>{t(cloud && id === 'demo' ? 'play' : id)}</b>
              {id !== 'demo' && id !== 'builtin' && available?.[id] && <small>{t(id === 'deepseek' ? 'savedKey' : 'ready')}</small>}
            </span>
            <span>{t(`about_${id}`)}</span>
          </button>
          {id !== 'demo' && id !== 'builtin' && value === id && (
            <div className="help">
              <ol>
                {t(`help_${id}`).split('\n').map((step) => <li key={step}>{step}</li>)}
                <li>{t('checkStep')}</li>
              </ol>
              {id === 'deepseek' && (
                <div className="row">
                  <input
                    type="password"
                    autoComplete="off"
                    aria-label={t('key')}
                    placeholder={t('key')}
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                  />
                  <button
                    disabled={!key.trim()}
                    onClick={async () => {
                      if (await act(window.office.saveKey(key), 'keyError')) {
                        setKey('')
                        refresh()
                      }
                    }}
                  >
                    {t('saveKey')}
                  </button>
                </div>
              )}
              <div className="row">
                <button onClick={() => act(window.office.openHelp(helpPages[id]), 'openError')}>
                  {t(`open_${id}`)}
                </button>
                <button onClick={refresh}>{t('check')}</button>
              </div>
              <div role="status">
                {checked === id && available && (id === 'deepseek'
                  ? t(available[id] ? 'savedKey' : 'missingKey')
                  : available[id] ? t('ready') : t('missing'))}
              </div>
              {checked === id && !available?.[id] && id !== 'deepseek' && (
                <p>{t('toolHelp', { demo: t(cloud ? 'play' : 'demo'), tool: { claude: 'Claude Code', chatgpt: 'Codex', antigravity: 'Antigravity (agy)' }[id] })}</p>
              )}
            </div>
          )}
        </div>
      ))}
      {!cloud || (value !== 'demo' && !(settings && value === 'builtin')) ? <p className="hint">{t(value === 'builtin' ? 'cloudPrivacy' : 'privacy', { demo: t(cloud ? 'play' : 'demo') })}</p> : null}
    </div>
  )
}
