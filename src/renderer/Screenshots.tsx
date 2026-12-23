import { useEffect, useRef, useState, type ComponentProps, type ClipboardEvent, type DragEvent } from 'react'
import type { Key } from '../shared/i18n'
import { Points } from './Cloud'
import { Modal } from './Controls'
import { accepted, fileError, fileKind, insertScreenshot, prepareFile } from './screenshotInput'
import { act, t, useOffice } from './state'

type Message = { key: Key; engine?: 'builtin' }
const message = (key: Key, engine?: 'builtin'): Message => ({ key, engine })
const locked = () => useOffice.setState({ readingDialog: 'locked' })

export function ReadingDialog() {
  const dialog = useOffice(s => s.readingDialog)
  const profile = useOffice(s => s.data?.profile)
  if (!dialog || !profile) return null
  const close = () => useOffice.setState({ readingDialog: undefined })
  if (dialog === 'points') return (
    <Modal title={t('pointsPacks')} close={close}>
      <Points standalone value={!!profile.usePoints} change={value => void act(window.office.settings(profile.language, profile.defaultEngine, value))} />
    </Modal>
  )
  return (
    <Modal title={t('paidOnly')} close={close}>
      <p className="reading-plan">{t('readingPlan')}</p>
      <footer>
        <button type="button" onClick={close}>{t('readingText')}</button>
        <button type="button" className="primary" onClick={() => useOffice.setState({ readingDialog: 'points' })}>
          {t('readingOptions')}
        </button>
      </footer>
    </Modal>
  )
}

export async function readAttachments(files: File[], thumbnail?: (jpeg: string) => void) {
  try {
    const english = useOffice.getState().lang === 'en'
    const parts = await Promise.all(files.map(file => prepareFile(file, english)))
    const images = parts.flatMap(part => part.jpeg ?? [])
    const pdfs = parts.flatMap(part => part.pdf ?? [])
    let remote = ''
    if (images.length || pdfs.length) {
      if (images.length) thumbnail?.(images[0])
      const result = await window.office.see({ images, files: pdfs })
      if ('error' in result) {
        if (result.error === 'paidOnly') locked()
        return { issue: message(result.error, 'builtin') }
      }
      remote = result.text
    }
    // One transcription covers the whole remote batch. Insert it at the first remote file.
    const text = parts.map(part => {
      if (part.text) return part.text
      const transcript = remote
      remote = ''
      return transcript
    }).filter(Boolean).join('\n\n')
    return { text }
  } catch (reason) {
    return { issue: message(reason === 'screenshotLarge' || reason === 'fileUnreadable' ? reason : 'screenshotFailed') }
  }
}

export function useScreenshotPicker(add: (files: File[]) => void, disabled?: boolean) {
  const canSee = useOffice(s => s.data?.canSee)
  const [online, setOnline] = useState(navigator.onLine)
  const [issue, setIssue] = useState<Message>()
  const [source, setSource] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  function receive(files: File[]) {
    if (!files.length || disabled) return
    if (!canSee) return locked()
    if (!online && files.some(file => ['image', 'pdf'].includes(fileKind(file) ?? '')))
      return setIssue(message('screenshotUnavailable'))
    const error = fileError(files)
    setIssue(error ? message(error) : undefined)
    if (!error) add(files)
  }
  return {
    issue, setIssue,
    area: {
      onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
        const files = Array.from(event.clipboardData.files)
        if (!files.length) return
        event.preventDefault()
        receive(files)
      },
      onDragOver(event: DragEvent<HTMLTextAreaElement>) {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault()
      },
      onDrop(event: DragEvent<HTMLTextAreaElement>) {
        const files = Array.from(event.dataTransfer.files)
        if (!files.length) return
        event.preventDefault()
        receive(files)
      },
    },
    controls: (
      <div className="screenshot-tools">
        <button type="button" className="small" disabled={disabled}
          onClick={() => {
            if (!canSee) return locked()
            if (matchMedia('(pointer: coarse)').matches) setSource(!source)
            else input.current?.click()
          }}>{!canSee && <span aria-hidden="true">🔒</span>}{t('screenshotAdd')}</button>
        {source && canSee && !disabled && (
          <div className="actions">
            <button type="button" className="small" onClick={() => { input.current?.click(); setSource(false) }}>{t('screenshotLibrary')}</button>
            <button type="button" className="small" onClick={() => { camera.current?.click(); setSource(false) }}>{t('screenshotCamera')}</button>
          </div>
        )}
        {[input, camera].map((ref, index) => (
          <input key={index} type="file" hidden ref={ref} multiple={index === 0}
            capture={index === 1 ? 'environment' : undefined} accept={index === 1 ? 'image/*' : accepted.join(',')}
            onChange={event => {
              receive(Array.from(event.currentTarget.files ?? []))
              event.currentTarget.value = ''
            }} />
        ))}
        <p className="hint">{t(canSee ? 'screenshotPrivacy' : 'readingLocked')}</p>
        {canSee && !online && <p className="hint">{t('screenshotUnavailable')}</p>}
        <ScreenshotIssue issue={issue} />
      </div>
    ),
  }
}

export function ScreenshotIssue({ issue }: { issue?: Message }) {
  return issue && <p role="status">{t(issue.key, issue.engine && { engine: t(issue.engine) })}</p>
}

type ScreenshotAreaProps = Omit<ComponentProps<'textarea'>, 'onChange' | 'value' | 'maxLength'> & {
  value: string
  maxLength: number
  change(value: string, screenshot?: { start: number; end: number; caret: number }): void
}
export function ScreenshotArea({ value, maxLength, change, ...props }: ScreenshotAreaProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const update = useRef(change)
  update.current = change
  const [reading, setReading] = useState(false)
  const active = useRef(false)
  const caret = useRef<number>()
  useEffect(() => {
    if (caret.current !== undefined && ref.current) {
      ref.current.setSelectionRange(caret.current, caret.current)
      caret.current = undefined
    }
  }, [value])
  const picker = useScreenshotPicker(async files => {
    if (active.current || !ref.current) return
    const original = ref.current.value
    const start = ref.current.selectionStart
    const end = ref.current.selectionEnd
    active.current = true
    setReading(true)
    try {
      const result = await readAttachments(files)
      if (result.issue) return picker.setIssue(result.issue.key === 'paidOnly' ? undefined : result.issue)
      const area = ref.current
      if (!area) return
      const unchanged = area.value === original
      const from = unchanged ? start : area.selectionStart
      const to = unchanged ? end : area.selectionEnd
      const inserted = insertScreenshot(area.value, result.text, from, to, maxLength)
      if (inserted.caret > from) {
        caret.current = inserted.caret
        update.current(inserted.value, { start: from, end: to, caret: inserted.caret })
      }
      if (inserted.truncated) picker.setIssue(message('screenshotTruncated'))
    } catch {
      picker.setIssue(message('screenshotFailed'))
    } finally {
      active.current = false
      setReading(false)
    }
  }, reading || props.disabled)
  return (
    <>
      <textarea {...props} {...picker.area} ref={ref} value={value} maxLength={maxLength}
        aria-busy={reading} onChange={event => change(event.target.value)} />
      {picker.controls}
      {reading && <p role="status">{t('screenshotReading')}</p>}
    </>
  )
}
