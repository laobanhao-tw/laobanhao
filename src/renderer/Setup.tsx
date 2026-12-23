import { ShopDialog } from './Shop'
import type { Business } from '../shared/business'
import { BusinessFields, setupBusinessFields } from './Business'
import { web } from './Phone'
import type { Key } from '../shared/i18n'
import { Furniture, Wall } from './office/Furniture'
import { useState } from 'react'
import { kindGroups, seatLimit, shirts, type Engine, type Hire, type Profile } from '../shared/model'
import { RolePicker } from './RolePicker'
import { findRole, role, roles, suggested } from '../shared/roles'
import { Logo, Languages, Identity, Engines } from './Controls'
import { freshSeed, Person } from './look/Person'
import { DeskArt } from './office/DeskArt'
import { useOffice, t, act } from './state'

const titles = ['welcome', 'owner', 'business', 'businessSetup', 'assistant', 'team', 'pick'] as const
const hints = ['intro', 'ownerHelp', 'businessHelp', 'businessSetupHelp', 'assistantHelp', 'teamHelp', 'pickHelp'] as const
function Preview({ assistant }: { assistant: Hire }) {
  return (
    <div className="preview" aria-hidden="true">
      <Wall />
      <svg viewBox="0 0 440 330" className="scenery">
        <defs>
          <Furniture />
        </defs>
        <rect
          x="49"
          y="126"
          width="342"
          height="163"
          rx="34"
          fill="#ed9d65"
          stroke="#c07348"
          strokeWidth="3"
        />
        <rect
          x="59"
          y="136"
          width="322"
          height="143"
          rx="27"
          fill="none"
          stroke="#fff0be"
          strokeDasharray="7 5"
          strokeWidth="3"
        />
        <use href="#plant" transform="translate(0 62) scale(.78)" />
        <use href="#bookshelf" transform="translate(362 59) scale(.78)" />
        <use href="#sofa" transform="translate(7 228) scale(.99)" />
        <use href="#dispenser" transform="translate(355 226) scale(.96)" />
      </svg>
      <div className="show-a">
        <DeskArt front>
          <Person {...assistant.look} />
        </DeskArt>
      </div>
      <div className="show-b">
        <DeskArt department="marketing">
          <Person seed={40} shirt={shirts[2]} />
        </DeskArt>
      </div>
      <div className="show-c">
        <DeskArt department="commerce">
          <Person seed={15} shirt={shirts[3]} />
        </DeskArt>
      </div>
    </div>
  )
}
function Mascot() {
  return (
    <svg
      className="mascot"
      viewBox="0 0 80 74"
      aria-hidden="true"
      stroke="#80452d"
      strokeWidth="2.6"
      strokeLinejoin="round"
    >
      <path
        d="M9 48L10 11Q11 3 17 8L30 18Q40 15 50 18L63 7Q69 4 70 13L71 48Q63 65 40 65T9 48Z"
        fill="#ffb44d"
      />
      <path d="M23 49Q40 26 57 49V60H23" fill="#fff7dc" stroke="none" />
      <path d="M24 30V36M56 30V36" strokeWidth="5" strokeLinecap="round" />
      <path d="M34 40Q37 45 40 40Q43 45 46 40M35 14L40 23L45 14" fill="none" />
      <rect x="8" y="48" width="64" height="22" rx="4" fill="#faf2d1" />
      <path d="M10 50L40 64L70 50" stroke="#bd885e" fill="none" />
      {[13, 51].map((x) => (
        <rect key={x} x={x} y="44" width="16" height="13" rx="6" fill="#fff3da" />
      ))}
    </svg>
  )
}
export function Setup() {
  const [backingUp, showBackup] = useState(false)
  const language = useOffice((s) => s.lang)
  const cloud = useOffice(s => s.data?.cloud)
  const [step, go] = useState(0)
  const [ownerName, owner] = useState('')
  const [businessName, company] = useState('')
  const [businessKind, kind] = useState<Profile['businessKind']>('retail')
  const [business, describe] = useState<Business>({})
  const [team, select] = useState(suggested[businessKind])
  const [a, assistant] = useState<Hire>({
    name: t('defaultName'),
    roleId: 'assistant',
    look: { seed: 27, shirt: shirts[0] },
  })
  const [defaultEngine, engine] = useState<Engine>(cloud ? 'builtin' : 'demo')
  const [available, ready] = useState(true)
  const [saving, setSaving] = useState(false)
  const personal = businessKind === 'personal'
  const fallback = personal ? t('defaultOffice', { name: ownerName.trim() }) : ''
  const limit = seatLimit(cloud?.seats)
  const validTeam = team.length <= limit && team.every(id => findRole(id, cloud?.packs))
  const enabled = [true, ownerName.trim(), personal || businessName.trim(), true, a.name.trim(), validTeam, available && validTeam][step]
  const last = titles.length - 1
  async function advance() {
    if (step < last) return go(step + 1)
    setSaving(true)
    const used = [a.look.seed]
    const others = team.map((id, i) => {
      const seed = freshSeed(used, [40, 15, 11][i] ?? 40 + i * 29)
      used.push(seed)
      const job = role(id, cloud?.packs)
      return {
        name: roles.includes(job) ? t(('desk_' + id) as Key) : job.name[language],
        roleId: id,
        look: { seed, shirt: shirts[(i + 2) % shirts.length] },
      }
    })
    await act(
      window.office.setup({ ownerName, businessName: businessName.trim() || fallback, businessKind, language, defaultEngine, business }, [
        a,
        ...others,
      ])
    )
    setSaving(false)
  }
  return (
    <main className="setup" data-step={step}>
      <section className="welcome">
        <div>
          <Logo introduction />
          <h2>{t('tagline')}</h2>
        </div>
        <div>
          <Preview assistant={a} />
          <p>{t(web ? 'phoneHint' : 'tagHelp')}</p>
        </div>
      </section>
      <section className="wizard">
        <Mascot />
        <div className="steps">
          <strong>{t('step', { current: step + 1 })}</strong>
          <div>
            {titles.map((title, i) => (
              <i key={title} className={i <= step ? 'active' : ''} />
            ))}
          </div>
        </div>
        <h1>{t(titles[step])}</h1>
        <p>{t(cloud && step === last ? web ? 'phonePick' : 'pickCloud' : hints[step])}</p>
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
          {step === 0 && window.office.backup && <button onClick={() => showBackup(true)}>{t('backupRestore')}</button>}
          {backingUp && <ShopDialog tab="backup" close={() => showBackup(false)} />}
          {step === 1 && (
            <label>
              {t('ownerName')}
              <input autoFocus value={ownerName} onChange={(e) => owner(e.target.value)} />
            </label>
          )}
          {step === 2 && (
            <>
              <label>
                {t('businessKind')}
                <select
                  value={businessKind}
                  onChange={(e) => {
                    const v = e.target.value as Profile['businessKind']
                    if ((v === 'personal') !== personal) company('')
                    kind(v)
                    select(suggested[v])
                  }}
                >
                  {kindGroups.map(([group, options]) => (
                    <optgroup label={t(group)} key={group}>
                      {options.map(k => <option value={k} key={k}>{t(k)}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label>
                {t(personal ? 'officeName' : 'businessName')}
                <input autoFocus placeholder={fallback} value={businessName} onChange={(e) => company(e.target.value)} />
              </label>
            </>
          )}
          {step === 3 && <BusinessFields fields={setupBusinessFields} value={business}
            change={(field, value) => describe(current => ({ ...current, [field]: value }))} />}
          {step === 4 && <Identity value={a} change={assistant} />}
          {step === 5 && (
            <RolePicker selected={team} limit={limit} change={id => select(team.includes(id)
              ? team.filter(item => item !== id) : [...team, id])} />
          )}
          {step === last && <Engines value={defaultEngine} change={engine} ready={ready} />}
        </div>
        <footer>
          {step > 0 && <button onClick={() => go(step - 1)}>{t('back')}</button>}
          {step === 3 && <button onClick={() => { describe({}); go(step + 1) }}>{t('businessSkip')}</button>}
          <button className="primary" disabled={!enabled || saving} onClick={advance}>
            {t(step === last ? 'start' : 'next')}
            <span aria-hidden="true">→</span>
          </button>
        </footer>
      </section>
    </main>
  )
}
