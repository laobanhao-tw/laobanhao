import { ShopDialog } from './Shop'
import { useEffect, useId, useState } from 'react'
import {
  claudeModels, engines, hasModelChoice, instructionsLimit, remainingSeats, shirts, validModelName,
  type Availability, type Engine, type Hire, type Member, type Profile,
} from '../shared/model'
import { learnedTextLimit, memoryLimit } from '../shared/business'
import { memberRole } from '../shared/roles'
import { heldDuties } from '../shared/officeFlow'
import { submitMessage } from './Conversation'
import { bookkeeper } from '../shared/finance'
import { openFinance } from './Finance'
import { Appearance, Modal } from './Controls'
import { screenshotRange } from './screenshotInput'
import { ScreenshotArea } from './Screenshots'
import { RolePicker } from './RolePicker'
import { freshSeed } from './look/Person'
import { act, t, useOffice } from './state'

export function Editor({ member, profile, close }: { member?: Member; profile: Profile; close: () => void }) {
  const office = useOffice(s => s.data!)
  const [data, set] = useState<Hire>(() => member ?? {
    name: '',
    roleId: '',
    look: { seed: freshSeed(office.members.map(m => m.look.seed)), shirt: shirts[1] },
  })
  const [schedules, showSchedules] = useState(false)
  const [rule, setRule] = useState('')
  const memory = data.memory ?? []
  const [available, setAvailable] = useState<Availability>()
  const [nextRole, ask] = useState<Pick<Hire, 'roleId' | 'customPosition'>>()
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const assistant = office.members.find(m => m.isAssistant)!
  const [replacement, setReplacement] = useState(assistant.id)
  const duties = member ? heldDuties(office, member.id) : []
  const [saving, setSaving] = useState(false)
  const noteId = useId()
  const lang = profile.language
  const job = memberRole(data, office.cloud?.packs)
  const engine = data.engine ?? profile.defaultEngine
  const defaultText = job?.instructions[lang] ?? ''
  const instructions = data.instructions ?? defaultText
  const invalidModel = data.model !== undefined && !validModelName(data.model)
  const remaining = remainingSeats(office.members, office.cloud?.seats)

  useEffect(() => {
    void act(window.office.detect().then(setAvailable), 'checkError')
  }, [])

  function changeRole(next: Pick<Hire, 'roleId' | 'customPosition'>) {
    if (nextRole || (next.roleId === data.roleId && JSON.stringify(next.customPosition) === JSON.stringify(data.customPosition))) return
    if (data.instructions !== undefined) ask(next)
    else set({ ...data, ...next, screenshotInstructions: undefined })
  }

  return (
    <Modal title={t(member ? 'edit' : 'hire')} close={close} wide>
      {member && <div className="direct-task">
        <label>{t('directTo', { name: member.name })}
          <textarea rows={2} value={message} onChange={event => setMessage(event.target.value)} />
        </label>
        <button className="primary" disabled={!message.trim() || sending} onClick={async () => {
          setSending(true)
          if (await submitMessage(message, undefined, member.id)) close()
          else setSending(false)
        }}>{t('sendDirect')}</button>
      </div>}
      {member && <button onClick={() => showSchedules(true)}>{t('schedules')}</button>}
      {schedules && <ShopDialog tab="schedules" memberId={member?.id} close={() => showSchedules(false)} />}
      {window.office.finance && member && bookkeeper(office).id === member.id &&
        <button onClick={() => openFinance()}>{t('finance')}</button>}
      {!member && office.cloud?.packs.map(pack => {
        if (!pack.businessKind || !pack.suggested?.length) return null
        const needed = new Set(pack.suggested.filter(id => !office.members.some(m => m.roleId === id))).size
        return (
          <section className="suggestion" key={pack.id}>
            <strong>{pack.name[lang]}</strong>
            <button disabled={!needed || needed > remaining}
              onClick={async () => { if (await act(window.office.hireTeam(pack.id))) close() }}>
              {t('packTeam')}
            </button>
          </section>
        )
      })}
      <div className="teammate-form">
        <div className="teammate-settings">
          <label>
            {t('name')}
            <input value={data.name} onChange={e => set({ ...data, name: e.target.value })} />
          </label>
          {!member?.isAssistant && <RolePicker selected={[data.roleId]} custom={data}
            change={roleId => changeRole({ roleId, customPosition: roleId === data.roleId ? data.customPosition : undefined })}
            setCustom={customPosition => changeRole({ roleId: data.customPosition ? data.roleId : 'custom:' + crypto.randomUUID(), customPosition })} />}
          <Appearance value={data.look} change={look => set({ ...data, look })} />
          <label>
            {t('teammateAI')}
            <select value={data.engine ?? ''} onChange={e => set({
              ...data, engine: (e.target.value || undefined) as Engine | undefined, model: undefined,
            })}>
              <option value="">{t('inheritAI')}</option>
              {engines.filter(id => id === 'demo' || available?.[id] || id === data.engine).map(id =>
                <option key={id} value={id} disabled={id !== 'demo' && !available?.[id]}>{t(id)}</option>
              )}
            </select>
          </label>
          {hasModelChoice(engine) && (
            <details>
              <summary>{t('advanced')}</summary>
              <label>
                {t('modelName')}
                {engine === 'claude' ? (
                  <select value={data.model ?? ''} onChange={e => set({ ...data, model: e.target.value || undefined })}>
                    <option value="">{t('autoModel')}</option>
                    {claudeModels.map(model => <option value={model} key={model}>{model[0].toUpperCase() + model.slice(1)}</option>)}
                  </select>
                ) : (
                  <input value={data.model ?? ''} placeholder={t('autoModel')} maxLength={64}
                    aria-invalid={invalidModel}
                    onChange={e => set({ ...data, model: e.target.value || undefined })} />
                )}
              </label>
              {invalidModel && <p role="alert">{t('invalidModel')}</p>}
            </details>
          )}
        </div>
        <section className="teammate-work">
          <h3>{t('teammateWork')}</h3>
          {job ? (
            <>
              <p>{job.summary[lang]}</p>
              <ul>{job.does.map(item => <li key={item[lang]}>{item[lang]}</li>)}</ul>
              <h4>{t('roleLimits')}</h4>
              <ul>{job.wontDo.map(item => <li key={item[lang]}>{item[lang]}</li>)}</ul>
              {nextRole && (
                <div className="role-switch" role="group" aria-label={t('switchInstructions')}>
                  <p>{t('switchInstructions')}</p>
                  <div className="actions">
                    <button autoFocus onClick={() => {
                      set({ ...data, ...nextRole })
                      ask(undefined)
                    }}>{t('keepInstructions')}</button>
                    <button onClick={() => {
                      set({ ...data, ...nextRole, instructions: undefined, screenshotInstructions: undefined })
                      ask(undefined)
                    }}>{t('replaceInstructions')}</button>
                  </div>
                </div>
              )}
              <label htmlFor={noteId}>{t('workInstructions')}</label>
              <ScreenshotArea key={data.roleId} id={noteId} value={instructions} maxLength={instructionsLimit} rows={7}
                aria-describedby={noteId + '-help'}
                change={(value, screenshot) => set(current => ({
                  ...current,
                  instructions: value === defaultText && !screenshot ? undefined : value,
                  screenshotInstructions: value === defaultText && !screenshot ? undefined :
                    screenshotRange(current.instructions ?? defaultText, value, current.screenshotInstructions, screenshot),
                }))} />
              <p className="hint" id={noteId + '-help'}>{t('instructionsHelp')}</p>
              <div className="instructions-meta">
                <span>{instructions.length.toLocaleString(lang)} / {instructionsLimit.toLocaleString(lang)}</span>
                {data.instructions !== undefined && (
                  <>
                    <span className="custom-instructions">{t('customInstructions')}</span>
                    <button className="small" onClick={() => set({ ...data, instructions: undefined, screenshotInstructions: undefined })}>
                      {t('resetInstructions')}
                    </button>
                  </>
                )}
              </div>
            </>
          ) : <p className="hint">{t('pickWork')}</p>}
          {job && <section className="learned-list">
            <h4>{t('teammateMemory')}</h4>
            {memory.map((text, i) => (
              <div className="row memory-row" key={i}>
                <p>{text}</p>
                <button className="small" onClick={() => set({ ...data, memory: memory.filter((_, j) => i !== j) })}>
                  {t('deleteMemory')}
                </button>
              </div>
            ))}
            <div className="row memory-row">
              <input value={rule} maxLength={learnedTextLimit} aria-label={t('memoryInput')}
                placeholder={t('memoryInput')} onChange={event => setRule(event.target.value)} />
              <button className="small" disabled={!rule.trim() || memory.length >= memoryLimit}
                onClick={() => { set({ ...data, memory: [...memory, rule] }); setRule('') }}>{t('addMemory')}</button>
            </div>
          </section>}
        </section>
      </div>
      <footer>
        {member && !member.isAssistant && <button className="plain leave-member" onClick={() => setLeaving(true)}>{t('leaveMember')}</button>}
        <button onClick={close}>{t('cancel')}</button>
        <button className="primary" disabled={!data.name.trim() || !job || !!nextRole || invalidModel || saving}
          onClick={async () => {
            setSaving(true)
            if (await act(window.office.member(data, member?.id))) close()
            else setSaving(false)
          }}>
          {t(member ? 'save' : 'hire')}
        </button>
      </footer>
      {member && leaving && <Modal title={t('leaveMember')} close={() => setLeaving(false)}>
        <p>{t('leaveExplanation', { name: member.name })}</p>
        {!!duties.length && <label>
          {t('handOffDuty', { duty: duties.map(duty => t(duty === 'line' ? 'dutyLine' : 'dutyPayments')).join(lang === 'zh-TW' ? '、' : ' and ') })}
          <select value={replacement} onChange={event => setReplacement(event.target.value)}>
            {office.members.filter(m => m.id !== member.id).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>}
        <footer>
          <button onClick={() => setLeaving(false)}>{t('cancel')}</button>
          <button className="primary" disabled={saving} onClick={async () => {
            setSaving(true)
            if (await act(window.office.leaveMember(member.id, duties.length ? replacement : undefined))) close()
            else setSaving(false)
          }}>{t('leaveConfirm')}</button>
        </footer>
      </Modal>}
    </Modal>
  )
}
