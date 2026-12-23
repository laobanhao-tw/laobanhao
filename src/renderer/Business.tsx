import { useId, useState } from 'react'
import { businessFields, businessLimits, learnedTextLimit, type Business, type BusinessField } from '../shared/business'
import { Modal } from './Controls'
import { ScreenshotArea } from './Screenshots'
import { act, t } from './state'

// ponytail: keep organizing input small enough to send as quoted text in one request.
const sourceLimit = 6000
export const setupBusinessFields = ['intro', 'hours', 'channels', 'site'] as const

export function BusinessFields({ fields, value, change, proposed, accept }: {
  fields: readonly BusinessField[]
  value: Business
  change(field: BusinessField, value: string): void
  proposed?: Business
  accept?(field: BusinessField, value: string): void
}) {
  const id = useId()
  return fields.map(field => {
    const props = {
      id: id + field, value: value[field] ?? '', maxLength: businessLimits[field],
      placeholder: t(`example_${field}`), rows: field === 'faq' || field === 'products' ? 3 : 2,
    }
    return (
      <div className="business-input" key={field}>
        <label htmlFor={props.id}>{t(`business_${field}`)}</label>
        {field === 'products' || field === 'faq'
          ? <ScreenshotArea {...props} change={text => change(field, text)} />
          : <textarea {...props} onChange={event => change(field, event.target.value)} />}
        {proposed?.[field] && (
          <div className="suggestion">
            <strong>{t('businessReview')}</strong>
            <p className="screenshot-text">{proposed[field]}</p>
            <button type="button" className="small" onClick={() => accept?.(field, proposed[field]!)}>{t('businessUseSuggestion')}</button>
          </div>
        )}
      </div>
    )
  })
}

export function BusinessDialog({ business, close }: { business?: Business; close: () => void }) {
  const [value, setValue] = useState<Business>(business ?? {})
  const [originalNotes] = useState(() => business?.notes ?? [])
  const notes = value.notes ?? []
  const [source, setSource] = useState('')
  const [proposed, setProposed] = useState<Business>()
  const [organizing, setOrganizing] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  async function organize() {
    setOrganizing(true)
    setFailed(false)
    setProposed(undefined)
    try {
      const answer = await window.office.organizeBusiness(source)
      if (answer && Object.keys(answer).length) setProposed(answer)
      else setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setOrganizing(false)
    }
  }
  function change(field: BusinessField, text: string) {
    setValue(current => ({ ...current, [field]: text }))
  }
  return (
    <Modal title={t('businessFacts')} close={close} wide>
      <section className="business-input">
        <h3>{t('businessOrganize')}</h3>
        <ScreenshotArea value={source} change={setSource} rows={4} maxLength={sourceLimit}
          aria-label={t('businessPaste')} placeholder={t('businessPaste')} />
        <button disabled={!source.trim() || organizing || saving} onClick={organize}>{t('businessOrganize')}</button>
        {failed && <p role="status">{t('businessOrganizeError')}</p>}
      </section>
      <BusinessFields fields={businessFields} value={value} change={change} proposed={proposed}
        accept={(field, text) => {
          change(field, text)
          setProposed(current => ({ ...current, [field]: undefined }))
        }} />
      {!!notes.length && <section className="learned-list">
        <h3>{t('businessNotes')}</h3>
        {notes.map((note, i) => (
          <fieldset key={i}>
            <label>{t('noteQuestion')}
              <input value={note.q} maxLength={learnedTextLimit} onChange={event => {
                const q = event.target.value
                setValue({ ...value, notes: notes.map((n, j) => j === i ? { ...n, q } : n) })
              }} />
            </label>
            <label>{t('noteAnswer')}
              <input value={note.a} maxLength={learnedTextLimit} onChange={event => {
                const a = event.target.value
                setValue({ ...value, notes: notes.map((n, j) => j === i ? { ...n, a } : n) })
              }} />
            </label>
            <button className="small" onClick={() => setValue({ ...value, notes: notes.filter((_, j) => i !== j) })}>
              {t('deleteNote')}
            </button>
          </fieldset>
        ))}
      </section>}
      <footer>
        <button onClick={close}>{t('cancel')}</button>
        <button className="primary" disabled={saving || notes.some(note => !note.q.trim() || !note.a.trim())} onClick={async () => {
          setSaving(true)
          if (await act(window.office.saveBusiness(value, originalNotes))) close()
          else setSaving(false)
        }}>{t('save')}</button>
      </footer>
    </Modal>
  )
}
