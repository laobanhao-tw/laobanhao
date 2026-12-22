import i18next from 'i18next'
import en from '../../resources/locales/en.json'
import zh from '../../resources/locales/zh-TW.json'
import type { Language } from './model'

export type Key = keyof typeof en
void i18next.init({
  showSupportNotice: false,
  resources: { en: { translation: en }, 'zh-TW': { translation: zh } },
  lng: 'zh-TW',
  fallbackLng: false,
  keySeparator: false,
  initImmediate: false,
  interpolation: { escapeValue: false },
})
export const translate = (lng: Language, key: Key, vars: Record<string, string | number> = {}) =>
  i18next.t(key, { ...vars, lng }) as string

const channels = new Map<string, Key>([
  [en.lineChannel, 'lineChannel'], [en.facebookChannel, 'facebookChannel'],
  [en.wechatChannel, 'wechatChannel'], [en.shopeeChannel, 'shopeeChannel'],
])
export function channelLabel(channel: string, lang: Language) {
  const key = channels.get(channel)
  return key ? translate(lang, key) : channel
}
