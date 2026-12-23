import { create } from 'zustand'
import type { Language, OfficeView } from '../shared/model'
import { translate, type Key } from '../shared/i18n'

type State = { data?: OfficeView; lang: Language; error?: Key; readingDialog?: 'locked' | 'points' }
export const useOffice = create<State>(() => ({ lang: 'zh-TW' }))
export function update(data: OfficeView) {
  useOffice.setState({ data, lang: data.profile?.language ?? useOffice.getState().lang })
}
export const t = (key: Key, vars?: Record<string, string | number>) =>
  translate(useOffice.getState().lang, key, vars)
export async function act(action: Promise<unknown>, error: Key = 'saveError') {
  try {
    await action
    return true
  } catch {
    useOffice.setState({ error })
    return false
  }
}
export const report = (key?: Key) => useOffice.setState({ error: key })
