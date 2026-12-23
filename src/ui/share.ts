/**
 * Share button (design §8): copies the page URL with the full config in the hash. Local files
 * are never encoded; if a side uses one, a dialog explains that the receiver will have to pick it.
 */
import type { CompareConfig, SideId } from '../config/types'
import { filesIn } from '../config/url-state'
import { t } from '../i18n'
import { byId, clear, h } from './dom'
import { log } from './status'

/** Shows a small modal dialog; resolves to the index of the clicked button (-1 on Esc). */
export function choose(message: string, buttons: string[]): Promise<number> {
  const dlg = byId<HTMLDialogElement>('dialog')
  clear(dlg)
  return new Promise((resolve) => {
    const actions = h('div', { class: 'dialog-actions' })
    buttons.forEach((label, i) => {
      actions.appendChild(
        h(
          'button',
          {
            type: 'button',
            dataset: { index: String(i) },
            on: {
              click: () => {
                dlg.close()
                resolve(i)
              },
            },
          },
          label,
        ),
      )
    })
    dlg.append(h('p', null, message), actions)
    dlg.addEventListener('cancel', () => resolve(-1), { once: true })
    dlg.showModal()
    ;(actions.firstElementChild as HTMLElement | null)?.focus()
  })
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** Share flow; `href` is the URL to copy (the current location with the config hash). */
export async function share(config: CompareConfig, href: () => string): Promise<void> {
  const files = filesIn(config)
  if (files.length) {
    const sides: SideId[] = []
    if (config.a.tiles.kind === 'file' || config.a.style.kind === 'file') sides.push('A')
    if (config.b.tiles.kind === 'file' || config.b.style.kind === 'file') sides.push('B')
    const choice = await choose(t('share.localFiles', { sides: sides.join(', '), names: files.join(', ') }), [
      t('share.copyAnyway'),
      t('common.cancel'),
    ])
    if (choice !== 0) return
  }
  const ok = await copyText(href())
  log(ok ? 'info' : 'warn', ok ? t('share.copied') : t('share.copyFailed'))
}
