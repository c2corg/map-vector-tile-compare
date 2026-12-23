/**
 * Keyboard shortcuts (design §3): 1–4 zoom, S/D/B modes, Space blink toggle, X swap, I diff,
 * Esc closes the drawer / popup / menus, ? help. Off while a form field has focus.
 */
export interface ShortcutHandlers {
  zoom(index: number): void
  mode(mode: 'swipe' | 'side-by-side' | 'blink'): void
  blinkToggle(): boolean
  swap(): void
  toggleDiff(): void
  escape(): void
  help(): void
}

export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'file'].includes(type)
  }
  return false
}

export function setupShortcuts(h: ShortcutHandlers): void {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return h.escape()
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
    if (document.querySelector('dialog[open]')) return
    const k = e.key.toLowerCase()
    if (['1', '2', '3', '4'].includes(k)) h.zoom(Number(k) - 1)
    else if (k === 's') h.mode('swipe')
    else if (k === 'd') h.mode('side-by-side')
    else if (k === 'b') h.mode('blink')
    else if (k === ' ') {
      if (!h.blinkToggle()) return
    } else if (k === 'x') h.swap()
    else if (k === 'i') h.toggleDiff()
    else if (k === '?') h.help()
    else return
    e.preventDefault()
  })
}
