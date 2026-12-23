/** Small UI preferences in localStorage (`mvtc:prefs`, design §5). */
export interface Prefs {
  lang?: string
  blinkMs?: number
  zoomButtons?: number[]
  /** inspector: A|B columns (default: on, except in blink mode) */
  inspectorCompare?: boolean
}

const KEY = 'mvtc:prefs'

export function loadPrefs(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown
    return typeof v === 'object' && v ? (v as Prefs) : {}
  } catch {
    return {}
  }
}

export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    // storage full or disabled: preferences are just not kept
  }
}
