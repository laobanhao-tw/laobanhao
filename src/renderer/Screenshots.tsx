import { useEffect, useRef, useState, type ComponentProps, type ClipboardEvent, type DragEvent } from 'react'
import type { Key } from '../shared/i18n'
import { imageTypes } from '../shared/screenshots'
import { fileError, insertScreenshot, resizeScreenshot } from './screenshotInput'
import { t, useOffice } from './state'

type Message = { key: Key; engine?: 'builtin' }
const message = (key: Key, engine?: 'builtin'): Message => ({ key, engine })
export const resizeFailure = (reason: unknown): Message =>
  message(reason === 'screenshotLarge' ? 'screenshotLarge' : 'screenshotFailed')

export async function readScreenshots(images: string[]) {
  try {
    const result = await window.office.see(images)
    return 'error' in result ? { issue: message(result.error, 'builtin') } : { text: result.text }
  } catch {
    return { issue: message('screenshotFailed') }
  }
}

export function useScreenshotPicker(add: (files: File[]) => void, disabled?: boolean) {
  const canSee = useOffice(s => s.data?.canSee)
  const [online, setOnline] = useState(navigator.onLine)
  const [issue, setIssue] = useState<Message>()
  const [source, setSource] = useState(false)
  const unavailable = !canSee || !online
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
    if (unavailable) return setIssue(message('screenshotUnavailable'))
    const error = fileError(files)
    setIssue(error ? message(error) : undefined)
    if (!error) add(files)
  }
  return {
    issue, setIssue,
    area: {
      onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
        const files = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/'))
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
        <button type="button" className="small" disabled={unavailable || disabled}
          onClick={() => {
            if (matchMedia('(pointer: coarse)').matches) setSource(!source)
            else input.current?.click()
          }}>{t('screenshotAdd')}</button>
        {source && !unavailable && !disabled && (
          <div className="actions">
            <button type="button" className="small" onClick={() => { input.current?.click(); setSource(false) }}>{t('screenshotLibrary')}</button>
            <button type="button" className="small" onClick={() => { camera.current?.click(); setSource(false) }}>{t('screenshotCamera')}</button>
          </div>
        )}
        {[input, camera].map((ref, index) => (
          <input key={index} type="file" hidden ref={ref} multiple={index === 0}
            capture={index === 1 ? 'environment' : undefined} accept={imageTypes.join(',')}
            onChange={event => {
              receive(Array.from(event.currentTarget.files ?? []))
              event.currentTarget.value = ''
            }} />
        ))}
        <p className="hint">{t('screenshotPrivacy')}</p>
        {unavailable && <p className="hint">{t('screenshotUnavailable')}</p>}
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
      const result = await readScreenshots(await Promise.all(files.map(resizeScreenshot)))
      if (result.issue) return picker.setIssue(result.issue)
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
    } catch (reason) {
      picker.setIssue(resizeFailure(reason))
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
