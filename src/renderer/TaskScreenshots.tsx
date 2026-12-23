import { useState } from 'react'
import { attachmentText, fileKind } from './screenshotInput'
import { readAttachments, ScreenshotIssue, useScreenshotPicker } from './Screenshots'
import { t } from './state'

type Attachment = {
  id: string
  name: string
  picture: boolean
  jpeg?: string
  text?: string
  issue?: Awaited<ReturnType<typeof readAttachments>>['issue']
}

function shortName(name: string) {
  const chars = Array.from(name)
  // ponytail: keep the extension and both ends of long names visible in phone chips.
  return chars.length > 20 ? chars.slice(0, 10).join('') + '…' + chars.slice(-9).join('') : name
}

export function useTaskScreenshots(disabled: boolean) {
  const [items, setItems] = useState<Attachment[]>([])
  const remove = (id: string) => setItems(current => current.filter(item => item.id !== id))
  const picker = useScreenshotPicker(files => {
    const batch = files.map(file => ({ id: crypto.randomUUID(), file }))
    setItems(current => [...current, ...batch.map(({ id, file }) => ({
      id, name: file.name, picture: fileKind(file) === 'image',
    }))])
    function update(id: string, fields: Partial<Attachment>) {
      setItems(current => current.map(item => item.id === id ? { ...item, ...fields } : item))
    }
    // Each removable task entry needs its own transcript.
    for (const { id, file } of batch) {
      void readAttachments([file], jpeg => update(id, { jpeg })).then(result => {
        if (result.issue?.key === 'paidOnly') remove(id)
        else update(id, result)
      })
    }
  }, disabled)
  const { text, truncated } = attachmentText(items)
  return {
    area: picker.area,
    pending: items.some(item => !item.text),
    text,
    clear: () => { setItems([]); picker.setIssue(undefined) },
    controls: (
      <>
        {picker.controls}
        {!!items.length && (
          <ul className="screenshot-list">
            {items.map(item => (
              <li key={item.id}>
                {item.jpeg && <img src={item.jpeg} alt="" />}
                {!item.picture && <span title={item.name}>📄 {shortName(item.name)}</span>}
                <span role="status">{t(item.issue ? 'screenshotFailed' : item.text ? 'screenshotRead' : 'screenshotReading')}</span>
                {item.issue?.key !== 'screenshotFailed' && <ScreenshotIssue issue={item.issue} />}
                <button type="button" className="small" aria-label={t('screenshotRemove')} disabled={disabled}
                  onClick={() => remove(item.id)}>×</button>
              </li>
            ))}
          </ul>
        )}
        {truncated && <p role="status">{t('screenshotTruncated')}</p>}
      </>
    ),
  }
}
