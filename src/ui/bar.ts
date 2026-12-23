/**
 * Top bar (legacy `#bar`): side chips, zoom, mode, diff, share, language, About menu. Also the
 * static strings of index.html (`data-i18n*` attributes) and the corner labels on the maps.
 */
import type { CompareMode, DiffDirection, SideId } from '../config/types'
import { SIDES } from '../config/types'
import { getLang, LANGS, setLang, t, type Lang, type MessageKey } from '../i18n'
import type { App } from '../app'
import { byId, clear, h } from './dom'

export const REPO_URL = 'https://github.com/c2corg/map-vector-tile-compare'

/** Fills every element carrying data-i18n / data-i18n-title / -placeholder / -aria-label. */
export function applyStaticStrings(root: ParentNode = document): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as MessageKey)
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-title]'))
    el.title = t(el.dataset.i18nTitle as MessageKey)
  for (const el of root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]'))
    el.placeholder = t(el.dataset.i18nPlaceholder as MessageKey)
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-aria-label]'))
    el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel as MessageKey))
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-lang]'))
    b.setAttribute('aria-pressed', String(b.dataset.lang === getLang()))
}

export function chipText(app: App, side: SideId): string {
  const s = app.sides[side]
  const tiles = s.tilesLabel || (app.sideConfig(side).tiles.kind === 'none' ? '' : t('side.empty'))
  const style = s.styleLabel
  if (s.status === 'empty' && !tiles) return `${side}: ${t('side.empty')}`
  return `${side}: ${[tiles, style].filter(Boolean).join(' · ')}`
}

/** Refreshes chips, corner labels, mode radios and diff controls from the app state. */
export function renderBar(app: App): void {
  for (const side of SIDES) {
    const chip = byId(side === 'A' ? 'chip-a' : 'chip-b')
    chip.textContent = chipText(app, side) + ' ⚙'
    chip.dataset.status = app.sides[side].status
    chip.title = t('side.configure', { side })
    const container = app.maps[side].getContainer()
    let label = container.querySelector<HTMLElement>('.corner-label')
    if (!label) {
      label = h('div', { class: 'corner-label' })
      container.appendChild(label)
    }
    label.textContent = chipText(app, side)
  }
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="mode"]'))
    r.checked = r.value === app.config.mode
  byId<HTMLInputElement>('diff-toggle').checked = app.config.diff.enabled
  byId<HTMLSelectElement>('diff-direction').value = app.config.diff.direction
  const blink = byId('blink-label')
  blink.textContent = app.controller.blinkSide
  document.title = `${t('app.title')} — ${chipText(app, 'A')} ⇄ ${chipText(app, 'B')}`
}

function setupMenu(button: HTMLElement, menu: HTMLElement, fill: () => void): { close: () => void } {
  const close = () => {
    menu.hidden = true
    button.setAttribute('aria-expanded', 'false')
  }
  button.addEventListener('click', (e) => {
    e.stopPropagation()
    if (!menu.hidden) return close()
    fill()
    const r = button.getBoundingClientRect()
    menu.style.top = `${r.bottom + 2}px`
    menu.style.left = `${Math.min(r.left, window.innerWidth - 400)}px`
    menu.hidden = false
    button.setAttribute('aria-expanded', 'true')
    menu.querySelector<HTMLElement>('button, a, input')?.focus()
  })
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target as Node)) close()
  })
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      close()
      button.focus()
    }
  })
  return { close }
}

export function shortcutsHelp(): HTMLElement {
  const rows: [string, MessageKey][] = [
    ['1–4', 'help.zoom'],
    ['S / D / B', 'help.modes'],
    ['Space', 'help.blink'],
    ['X', 'help.swap'],
    ['I', 'help.diff'],
    ['Esc', 'help.esc'],
    ['?', 'help.help'],
  ]
  return h(
    'div',
    { id: 'shortcuts-help' },
    h('h5', null, t('help.title')),
    ...rows.map(([k, key]) => h('p', null, h('kbd', null, k), ' ', t(key))),
  )
}

export interface BarHandlers {
  openDrawer(side: SideId, from: HTMLElement): void
  share(): void
  onLangChange(lang: Lang): void
}

export function setupBar(app: App, handlers: BarHandlers): { openAbout: () => void } {
  for (const side of SIDES) {
    const chip = byId(side === 'A' ? 'chip-a' : 'chip-b')
    chip.addEventListener('click', () => handlers.openDrawer(side, chip))
  }
  byId('swap-btn').addEventListener('click', () => app.swap())
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
    r.addEventListener('change', () => r.checked && app.setMode(r.value as CompareMode))
  }
  byId<HTMLInputElement>('diff-toggle').addEventListener('change', (e) =>
    app.setDiff((e.target as HTMLInputElement).checked),
  )
  byId<HTMLSelectElement>('diff-direction').addEventListener('change', (e) =>
    app.setDiff(true, (e.target as HTMLSelectElement).value as DiffDirection),
  )
  byId('diff-help').addEventListener('click', () => {
    byId('diff-help').title = t('diff.help')
    alertBox(t('diff.help'))
  })
  byId('share-btn').addEventListener('click', () => handlers.share())
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-lang]')) {
    b.addEventListener('click', () => {
      const lang = b.dataset.lang as Lang
      if (!LANGS.includes(lang)) return
      setLang(lang)
      handlers.onLangChange(lang)
    })
  }
  const aboutMenu = byId('about-menu')
  const about = setupMenu(byId('about-btn'), aboutMenu, () => {
    clear(aboutMenu)
    aboutMenu.append(
      h('p', null, t('app.aboutText')),
      h('p', null, h('a', { href: REPO_URL, target: '_blank', rel: 'noopener noreferrer' }, t('app.github'))),
      h('p', null, t('app.credit')),
      shortcutsHelp(),
    )
  })
  void about
  return { openAbout: () => byId('about-btn').click() }
}

/** A tiny non-blocking message box (the <dialog>), used for help texts. */
export function alertBox(text: string): void {
  const dlg = byId<HTMLDialogElement>('dialog')
  clear(dlg)
  const ok = h('button', { type: 'button', on: { click: () => dlg.close() } }, 'OK')
  dlg.append(h('p', null, text), h('div', { class: 'dialog-actions' }, ok))
  dlg.showModal()
  ok.focus()
}
