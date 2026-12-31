import { english } from './en'

export type Language = 'auto' | 'zh' | 'en'
export const languageKey = 'soar.fpv.language'
export function preferredLanguage(): Language {
  try {
    const v = localStorage.getItem(languageKey)
    if (v === 'zh' || v === 'en') return v
  } catch {
    /* The preference can still change inside the current tab. */
  }
  return 'auto'
}
export function resolveLanguage(pref: Language, system: string) {
  if (pref !== 'auto') return pref
  return /^zh(?:-|$)/i.test(system) ? 'zh' : 'en'
}
export let language: Language = preferredLanguage()
export const isEnglish = () => resolveLanguage(language, globalThis.navigator?.language ?? 'zh') === 'en'
export function setLanguage(pref: Language, persist = true) {
  language = pref
  if (persist)
    try {
      localStorage.setItem(languageKey, pref)
    } catch {
      /* Session only. */
    }
  document.documentElement.lang = isEnglish() ? 'en' : 'zh-CN'
  document.title = isEnglish() ? 'SoarFPV · Flight simulator' : 'SoarFPV · 飞行模拟器'
}
export function tr(source: string): string {
  if (!isEnglish()) return source
  if (Object.hasOwn(english, source)) return english[source]
  // The server validates all Unicode callsigns and supplies the limit in its error.
  if (source.endsWith(' 行程不足，请重新采样')) return tr(source.split(' 行程')[0]) + tr(' 行程不足，请重新采样')
  const match = /^昵称需为 1 至 (\d+) 个字符/.exec(source)
  if (match) return 'Use 1–' + match[1] + ' letters, numbers, spaces, dots, underscores or hyphens.'
  return source
}
