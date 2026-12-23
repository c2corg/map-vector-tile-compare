/**
 * "★ presets & recent" menu (design §5, US5): recent comparisons (automatic), named presets
 * (save / rename / delete / export / import), the demo and the synthetic fixtures.
 */
import type { CompareConfig } from '../config/types'
import { t } from '../i18n'
import {
  addPreset,
  deletePreset,
  exportPresets,
  importPresets,
  loadPresets,
  loadRecent,
  renamePreset,
} from '../persist/store'
import { byId, clear, h } from './dom'
import { log } from './status'

export interface PresetsHost {
  current(): CompareConfig
  open(config: CompareConfig, name?: string): void
  /** False when demo/demo.json is not deployed: the demo entry is hidden. */
  demoAvailable(): boolean
  openDemo(): void
  openFixtures(): void
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = h('a', { href: url, download: name })
  // not bubbling to document: its click listener would close the menu
  a.addEventListener('click', (e) => e.stopPropagation())
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function setupPresetsMenu(host: PresetsHost): { refresh: () => Promise<void> } {
  const button = byId('presets-btn')
  const menu = byId('presets-menu')
  button.hidden = false
  const close = () => {
    menu.hidden = true
    button.setAttribute('aria-expanded', 'false')
  }
  const importInput = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    hidden: true,
    id: 'presets-import-input',
  })
  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0]
    importInput.value = ''
    if (!file) return
    try {
      log('info', t('presets.imported', { n: await importPresets(await file.text()) }))
    } catch (e) {
      log('error', t('presets.importFailed', { detail: e instanceof Error ? e.message : String(e) }))
    }
    await fill()
  })
  document.body.appendChild(importInput)

  async function fill(): Promise<void> {
    const [recent, presets] = await Promise.all([loadRecent(), loadPresets()])
    clear(menu)
    menu.appendChild(h('h5', null, t('presets.recent')))
    if (!recent.length) menu.appendChild(h('p', null, t('presets.none')))
    for (const r of recent) {
      menu.appendChild(
        h(
          'div',
          { class: 'menu-item recent-item' },
          h(
            'button',
            {
              type: 'button',
              class: 'main',
              title: new Date(r.openedAt).toLocaleString(),
              on: {
                click: () => {
                  close()
                  host.open(r.config)
                },
              },
            },
            r.summary,
          ),
        ),
      )
    }
    menu.appendChild(h('h5', null, t('presets.presets')))
    if (!presets.length) menu.appendChild(h('p', null, t('presets.none')))
    for (const p of presets) {
      menu.appendChild(
        h(
          'div',
          { class: 'menu-item preset-item', dataset: { id: p.id } },
          h(
            'button',
            {
              type: 'button',
              class: 'main',
              on: {
                click: () => {
                  close()
                  host.open(p.config, p.name)
                },
              },
            },
            p.name,
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'icon-button preset-rename',
              title: t('common.rename'),
              'aria-label': `${t('common.rename')} ${p.name}`,
              on: {
                click: async () => {
                  const name = prompt(t('presets.namePrompt'), p.name)
                  if (name?.trim()) await renamePreset(p.id, name.trim())
                  await fill()
                },
              },
            },
            '✎',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'icon-button preset-delete',
              title: t('common.delete'),
              'aria-label': `${t('common.delete')} ${p.name}`,
              on: {
                click: async () => {
                  await deletePreset(p.id)
                  await fill()
                },
              },
            },
            '🗑',
          ),
        ),
      )
    }
    const action = (id: string, label: string, fn: () => void | Promise<void>) =>
      h(
        'div',
        { class: 'menu-item' },
        h('button', { type: 'button', class: 'main', id, on: { click: () => void fn() } }, label),
      )
    menu.append(
      h('hr'),
      action('preset-save', t('presets.saveCurrent'), async () => {
        const name = prompt(t('presets.namePrompt'))
        if (!name?.trim()) return
        await addPreset(name.trim(), host.current())
        await fill()
      }),
      action('preset-export', t('presets.export'), async () =>
        download('map-vector-tile-compare-presets.json', exportPresets(await loadPresets())),
      ),
      action('preset-import', t('presets.import'), () => importInput.click()),
      ...(host.demoAvailable()
        ? [
            action('preset-demo', t('presets.demo'), () => {
              close()
              host.openDemo()
            }),
          ]
        : []),
      action('preset-fixtures', t('presets.fixtures'), () => {
        close()
        host.openFixtures()
      }),
    )
  }

  button.addEventListener('click', async (e) => {
    e.stopPropagation()
    if (!menu.hidden) return close()
    await fill()
    const r = button.getBoundingClientRect()
    menu.style.top = `${r.bottom + 2}px`
    menu.style.left = `${Math.max(0, Math.min(r.left, window.innerWidth - 420))}px`
    menu.hidden = false
    button.setAttribute('aria-expanded', 'true')
    menu.querySelector<HTMLElement>('button')?.focus()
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
  return { refresh: async () => void (!menu.hidden && (await fill())) }
}
