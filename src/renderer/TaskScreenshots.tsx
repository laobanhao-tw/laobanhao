import { useState } from 'react'
import { screenshotTextLimit } from '../shared/screenshots'
import { resizeScreenshot } from './screenshotInput'
import { readScreenshots, resizeFailure, ScreenshotIssue, useScreenshotPicker } from './Screenshots'
import { t } from './state'

type Attachment = {
  id: string
  jpeg?: string
  text?: string
  issue?: ReturnType<typeof resizeFailure>
}

export function useTaskScreenshots(disabled: boolean) {
  const [items, setItems] = useState<Attachment[]>([])
  const picker = useScreenshotPicker(files => {
    const batch = files.map(file => ({ id: crypto.randomUUID(), file }))
    setItems(current => [...current, ...batch.map(({ id }) => ({ id }))])
    function update(id: string, fields: Partial<Attachment>) {
      setItems(current => current.map(item => item.id === id ? { ...item, ...fields } : item))
    }
    for (const { id, file } of batch) {
      void (async () => {
        try {
          const jpeg = await resizeScreenshot(file)
          update(id, { jpeg })
          update(id, await readScreenshots([jpeg]))
        } catch (reason) {
          update(id, { issue: resizeFailure(reason) })
        }
      })()
    }
  }, disabled)
  const text = items.flatMap(item => item.text ?? []).join('\n\n')
  return {
    area: picker.area,
    pending: items.some(item => !item.text),
    text: text.slice(0, screenshotTextLimit).replace(/[\ud800-\udbff]$/, ''),
    clear: () => { setItems([]); picker.setIssue(undefined) },
    controls: (
      <>
        {picker.controls}
        {!!items.length && (
          <ul className="screenshot-list">
            {items.map(item => (
              <li key={item.id}>
                {item.jpeg && <img src={item.jpeg} alt="" />}
                <span role="status">{t(item.issue ? 'screenshotFailed' : item.text ? 'screenshotRead' : 'screenshotReading')}</span>
                {item.issue?.key !== 'screenshotFailed' && <ScreenshotIssue issue={item.issue} />}
                <button type="button" className="small" aria-label={t('screenshotRemove')} disabled={disabled}
                  onClick={() => setItems(current => current.filter(other => other.id !== item.id))}>×</button>
              </li>
            ))}
          </ul>
        )}
        {text.length > screenshotTextLimit && <p role="status">{t('screenshotTruncated')}</p>}
      </>
    ),
  }
}
