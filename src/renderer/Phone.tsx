import { create } from 'zustand'
import { helpPages } from '../shared/model'
import { act, t, useOffice } from './state'

export const web = document.documentElement.hasAttribute('data-web')
type InstallPrompt = Event & { prompt(): Promise<void> }
const usePhone = create<{ install?: InstallPrompt; waiting?: ServiceWorker }>(() => ({}))

export function initPhone() {
  const viewport = window.visualViewport
  if (viewport) {
    const resize = () => {
      const root = document.documentElement
      root.style.setProperty('--visible', viewport.height + 'px')
      root.style.setProperty('--offset', viewport.offsetTop + 'px')
      root.toggleAttribute('data-keyboard', viewport.height < 500)
    }
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    resize()
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    usePhone.setState({ install: event as InstallPrompt })
  })
  window.addEventListener('appinstalled', () => usePhone.setState({ install: undefined }))
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('./sw.js').then(registration => {
      const check = () => {
        if (registration.waiting && navigator.serviceWorker.controller)
          usePhone.setState({ waiting: registration.waiting })
      }
      check()
      const watch = () => registration.installing?.addEventListener('statechange', check)
      watch()
      registration.addEventListener('updatefound', watch)
    }).catch(() => { /* The online app is still usable with service workers disabled. */ })
  }
}

export function ReloadBar() {
  const waiting = usePhone(s => s.waiting)
  if (!waiting) return null
  return <div className="reload-bar" role="status">
    {t('webUpdate')}
    <button onClick={() => {
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
      waiting.postMessage('activate')
    }}>{t('webReload')}</button>
  </div>
}

export function DesktopOnly({ line = false }: { line?: boolean }) {
  const lang = useOffice(s => s.lang)
  return <section className="desktop-only">
    <h3>{line ? t('lineConnect') : t('computerAI')} · {t('desktopOnly')}</h3>
    {!line && <p>{['Claude', 'ChatGPT', 'Antigravity', 'DeepSeek'].join(lang === 'en' ? ', ' : '、')}</p>}
    <p>{t(line ? 'whyLine' : 'whyComputer')}</p>
    <button className="link" onClick={() => act(window.office.openHelp(helpPages.updates), 'openError')}>
      {t('desktopDownload')}
    </button>
  </section>
}

export function InstallHelp() {
  const install = usePhone(s => s.install)
  return <section className="install">
    <p>{t('separate')}</p>
    <h3>{t('installTitle')}</h3>
    <p>{t('iphone')}</p>
    <p>{t('android')}</p>
    {install && <button onClick={() => {
      usePhone.setState({ install: undefined })
      void act(install.prompt(), 'openError')
    }}>{t('installTitle')}</button>}
  </section>
}
