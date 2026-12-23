/**
 * Trusted hosts (design §10): a style or tile URL makes the visitor's browser request any host.
 * When the page opens from a share link pointing at hosts the user never accepted, a banner
 * lists them with [Load] / [Cancel]. Configs typed by the user are not asked about.
 */
import type { CompareConfig } from '../config/types'
import { t } from '../i18n'
import { byId, clear, h } from './dom'

const KEY = 'mvtc:trustedHosts'

function hostOf(url: string): string | undefined {
  try {
    return new URL(url.replace(/^pmtiles:\/\//, '')).host
  } catch {
    return undefined
  }
}

/** Hosts a config will fetch from directly (tiles and style URLs), minus the page's own host. */
export function hostsOf(config: CompareConfig, ownHost = location.host): string[] {
  const urls: string[] = []
  for (const s of [config.a, config.b]) {
    if (s.tiles.kind === 'url') urls.push(s.tiles.url)
    if (s.style.kind === 'url') urls.push(s.style.url)
  }
  return [...new Set(urls.map(hostOf).filter((x): x is string => !!x && x !== ownHost))].sort()
}

export function loadTrusted(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function trust(hosts: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...loadTrusted(), ...hosts])]))
  } catch {
    // not persisted: the banner will show again next time
  }
}

export function untrustedHosts(config: CompareConfig): string[] {
  const trusted = new Set(loadTrusted())
  return hostsOf(config).filter((h) => !trusted.has(h))
}

/** Shows the banner; resolves true on Load (and remembers the hosts), false on Cancel. */
export function askTrust(hosts: string[]): Promise<boolean> {
  const banner = byId('trust-banner')
  clear(banner)
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      banner.hidden = true
      if (ok) trust(hosts)
      resolve(ok)
    }
    const load = h('button', { type: 'button', id: 'trust-load', on: { click: () => done(true) } }, t('trust.load'))
    banner.append(
      h('span', null, t('trust.banner', { hosts: hosts.join(', ') })),
      load,
      h('button', { type: 'button', id: 'trust-cancel', on: { click: () => done(false) } }, t('common.cancel')),
    )
    banner.hidden = false
    load.focus()
  })
}
