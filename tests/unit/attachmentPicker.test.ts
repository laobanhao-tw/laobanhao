// @vitest-environment jsdom
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ScreenshotArea } from '../../src/renderer/Screenshots'
import { useOffice } from '../../src/renderer/state'

it('gates the picker, paste and drop before reading bytes, keeps text local and handles stale PDF access', async () => {
  const see = vi.fn(async () => ({ error: 'paidOnly' }))
  vi.stubGlobal('office', { see })
  const container = document.createElement('div')
  const root = createRoot(container)
  const change = vi.fn()
  const file = new File(['茶杯,380'], 'menu.csv')
  const bytes = vi.spyOn(file, 'arrayBuffer')
  try {
    flushSync(() => root.render(createElement(ScreenshotArea, { value: '甲乙', maxLength: 100, change })))
    const box = container.querySelector('textarea')!
    const button = container.querySelector('button')!
    const transfer = (type: 'paste' | 'drop', files: File[]) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, type === 'paste' ? 'clipboardData' : 'dataTransfer', { value: { files } })
      box.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(transfer('paste', [])).toBe(false)
    for (const trigger of [() => button.click(), () => transfer('paste', [file]), () => transfer('drop', [file])]) {
      trigger()
      expect(useOffice.getState().readingDialog).toBe('locked')
      useOffice.setState({ readingDialog: undefined })
    }
    expect(bytes).not.toHaveBeenCalled()
    expect(change).not.toHaveBeenCalled()
    flushSync(() => useOffice.setState({ data: {
      profile: null, canSee: true, tasks: [], drafts: [], members: [], furniture: [],
    } }))
    box.setSelectionRange(1, 1)
    expect(transfer('paste', [file])).toBe(true)
    await vi.waitFor(() => expect(change).toHaveBeenCalledWith('甲茶杯,380乙', { start: 1, end: 1, caret: 7 }))
    expect(see).not.toHaveBeenCalled()
    expect(transfer('drop', [new File(['%PDF-1.4'], 'menu.pdf')])).toBe(true)
    await vi.waitFor(() => expect(useOffice.getState().readingDialog).toBe('locked'))
    expect(see).toHaveBeenCalledWith({ images: [], files: ['data:application/pdf;base64,JVBERi0xLjQ='] })
    expect(change).toHaveBeenCalledTimes(1)
  } finally {
    root.unmount()
    useOffice.setState({ data: undefined, readingDialog: undefined })
    vi.unstubAllGlobals()
  }
})
