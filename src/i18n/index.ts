/**
 * Small in-house i18n (D7): `t(key, vars)` with `en` (default) and `fr`.
 * Language: `?lang=` / hash `lang=`, then localStorage prefs, then navigator.language.
 */
import { en, type MessageKey } from './en'
import { fr } from './fr'

export type Lang = 'en' | 'fr'
export const LANGS: Lang[] = ['en', 'fr']
const DICTS: Record<Lang, Record<MessageKey, string>> = { en, fr }

let current: Lang = 'en'
const listeners = new Set<() => void>()

export function normaliseLang(v: string | null | undefined): Lang | undefined {
  if (!v) return undefined
  const l = v.toLowerCase().slice(0, 2)
  return (LANGS as string[]).includes(l) ? (l as Lang) : undefined
}

export function detectLang(explicit?: string | null, stored?: string | null, nav?: readonly string[]): Lang {
  return (
    normaliseLang(explicit) ??
    normaliseLang(stored) ??
    (nav ?? []).map((l) => normaliseLang(l)).find((l): l is Lang => !!l) ??
    'en'
  )
}

export function getLang(): Lang {
  return current
}

export function setLang(lang: Lang): void {
  current = lang
  if (typeof document !== 'undefined') document.documentElement.lang = lang
  for (const fn of listeners) fn()
}

/** Called after setLang, so the UI can re-render its static strings. */
export function onLangChange(fn: () => void): void {
  listeners.add(fn)
}

export function t(key: MessageKey, vars: Record<string, string | number> = {}): string {
  const s = DICTS[current][key] ?? en[key] ?? key
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
}

export type { MessageKey }
export { en, fr }
