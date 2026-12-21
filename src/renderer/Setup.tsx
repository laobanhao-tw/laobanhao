import type { Key } from '../shared/i18n'
import { Furniture } from './office/Furniture'
import { useState } from 'react'
import { kinds, shirts, type Engine, type Hire, type Profile } from '../shared/model'
import { roles, suggested } from '../shared/roles'
import { Logo, Languages, Identity, Engines } from './Controls'
import { DeskArt } from './look/Person'
import { useOffice, t, act } from './state'

const titles = ['welcome', 'owner', 'business', 'assistant', 'team', 'pick'] as const
const hints = ['intro', 'ownerHelp', 'businessHelp', 'assistantHelp', 'teamHelp', 'pickHelp'] as const
function Preview({ assistant }: { assistant: Hire }) {
  return (
    <div className="preview" aria-hidden="true">
      <svg viewBox="0 0 440 330">
        <defs>
          <pattern id="tile" width="55" height="55" patternUnits="userSpaceOnUse">
            <rect width="55" height="55" fill="#f5e8ca" />
            <path d="M0 55V0H55" fill="none" stroke="#dcc8a6" strokeWidth="2" />
            <path d="M10 10h11m12 32h8" stroke="#ebd9b8" strokeWidth="2" strokeLinecap="round" />
          </pattern>
          <Furniture />
        </defs>
        <rect width="440" height="330" fill="url(#tile)" />
        <rect x="53" y="60" width="334" height="220" rx="26" fill="#cf8655" />
        <rect
          x="60"
          y="67"
          width="320"
          height="206"
          rx="22"
          fill="#edaf76"
          stroke="#f6d89c"
          strokeWidth="3"
        />
        <path d="M72 93H368M72 249H368" stroke="#ffe0b3" strokeDasharray="6 6" strokeWidth="3" />
        <use href="#tree" x="38" y="42" />
        <use href="#tree" x="403" y="293" />
        <use href="#shelf" x="317" y="4" />
        <use href="#shelf" x="24" y="289" />
        <rect x="132" y="4" width="149" height="21" rx="3" fill="#fffdf7" stroke="#b6ac8e" strokeWidth="2" />
        {[137, 184, 231].map((x) => (
          <rect key={x} x={x} y="8" width="43" height="12" fill="#91c9c9" />
        ))}
        <circle cx="220" cy="197" r="36" fill="#c8935b" />
        <circle cx="220" cy="193" r="35" fill="#ffe0ac" />
        <use href="#tree" transform="translate(220 191) scale(.55)" />
      </svg>
      <div className="show-a">
        <DeskArt {...assistant.look} />
      </div>
      <div className="show-b">
        <DeskArt seed={40} shirt={shirts[2]} />
      </div>
      <div className="show-c">
        <DeskArt seed={5} shirt={shirts[1]} />
      </div>
    </div>
  )
}
export function Setup() {
  const language = useOffice((s) => s.lang)
  const [step, go] = useState(0)
  const [ownerName, owner] = useState('')
  const [businessName, company] = useState('')
  const [businessKind, kind] = useState<Profile['businessKind']>('retail')
  const [team, select] = useState(suggested[businessKind])
  const [a, assistant] = useState<Hire>({
    name: t('defaultName'),
    engine: 'demo',
    roleId: 'assistant',
    look: { seed: 17, shirt: shirts[0] },
  })
  const [defaultEngine, engine] = useState<Engine>('demo')
  const [available, ready] = useState(true)
  const [saving, setSaving] = useState(false)
  const enabled = [true, ownerName.trim(), businessName.trim(), a.name.trim(), true, available][step]
  async function advance() {
    if (step < 5) return go(step + 1)
    setSaving(true)
    const others = team.map((id, i) => ({
      name: t(('desk_' + id) as Key),
      roleId: id,
      engine: defaultEngine,
      look: { seed: 40 + i * 29, shirt: shirts[(i + 2) % shirts.length] },
    }))
    await act(
      window.office.setup({ ownerName, businessName, businessKind, language, defaultEngine }, [
        { ...a, engine: defaultEngine },
        ...others,
      ]),
    )
    setSaving(false)
  }
  return (
    <main className="setup">
      <section className="welcome">
        <Logo />
        <div>
          <Preview assistant={a} />
          <h2>{t('tagline')}</h2>
          <p>{t('tagHelp')}</p>
        </div>
      </section>
      <section className="wizard">
        <div className="steps">
          <strong>{t('step', { current: step + 1 })}</strong>
          <div>
            {titles.map((title, i) => (
              <i key={title} className={i <= step ? 'active' : ''} />
            ))}
          </div>
        </div>
        <h1>{t(titles[step])}</h1>
        <p>{t(hints[step])}</p>
        <div className="options" key={step}>
          {step === 0 && (
            <Languages
              value={language}
              change={(lang) => {
                if (a.name === t('defaultName')) {
                  useOffice.setState({ lang })
                  assistant({ ...a, name: t('defaultName') })
                } else useOffice.setState({ lang })
              }}
            />
          )}
          {step === 1 && (
            <label>
              {t('ownerName')}
              <input autoFocus value={ownerName} onChange={(e) => owner(e.target.value)} />
            </label>
          )}
          {step === 2 && (
            <>
              <label>
                {t('businessName')}
                <input autoFocus value={businessName} onChange={(e) => company(e.target.value)} />
              </label>
              <label>
                {t('businessKind')}
                <select
                  value={businessKind}
                  onChange={(e) => {
                    const v = e.target.value as Profile['businessKind']
                    kind(v)
                    select(suggested[v])
                  }}
                >
                  {kinds.map((k) => (
                    <option value={k} key={k}>
                      {t(k)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {step === 3 && <Identity value={a} change={assistant} />}
          {step === 4 && (
            <div className="team">
              {roles
                .filter((r) => r.id !== 'assistant')
                .sort(
                  (a, b) =>
                    Number(suggested[businessKind].includes(b.id)) -
                    Number(suggested[businessKind].includes(a.id)),
                )
                .map((r) => (
                  <label key={r.id}>
                    <input
                      type="checkbox"
                      checked={team.includes(r.id)}
                      onChange={(e) =>
                        select(e.target.checked ? [...team, r.id] : team.filter((id) => id !== r.id))
                      }
                    />
                    <span>
                      {r.name[language]}
                      <small>{r.summary[language]}</small>
                    </span>
                  </label>
                ))}
            </div>
          )}
          {step === 5 && <Engines value={defaultEngine} change={engine} ready={ready} />}
        </div>
        <footer>
          {step > 0 && <button onClick={() => go(step - 1)}>{t('back')}</button>}
          <button className="primary" disabled={!enabled || saving} onClick={advance}>
            {t(step === 5 ? 'start' : 'next')}
            <span aria-hidden="true">→</span>
          </button>
        </footer>
      </section>
    </main>
  )
}
