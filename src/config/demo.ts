/**
 * The demo (design §12 "Demo data", Q3): `./demo/demo.json` is a CompareConfig plus `name` and
 * `attribution`, deployed next to the app from the orphan branch `demo-data`. The synthetic
 * fixtures (public/fixtures/) stay available as a second demo, used by the e2e tests.
 */
import { sanitizeAttribution } from '../style/prepare'
import { ConfigError, defaultConfig, parseCompareConfig } from './parse'
import type { CompareConfig } from './types'

/** Where the demo preset is deployed, relative to the page. */
export const DEMO_JSON = './demo/demo.json'
const MAX_NAME = 200
const MAX_ATTRIBUTION = 1000

export interface Demo {
  config: CompareConfig
  name?: string
  /** Sanitised HTML (text and https links only, see sanitizeAttribution), for maplibre `customAttribution`. */
  attribution?: string
}

/** The synthetic fixtures (public/fixtures/a.pmtiles and b.pmtiles), resolved against `base`. */
export function fixturesConfig(base: string): CompareConfig {
  const cfg = defaultConfig()
  cfg.a.tiles = { kind: 'url', url: new URL('./fixtures/a.pmtiles', base).href }
  cfg.b.tiles = { kind: 'url', url: new URL('./fixtures/b.pmtiles', base).href }
  return cfg
}

/**
 * Validates a fetched demo.json. Its relative URLs resolve against `demoUrl` (demo.json's own
 * absolute URL); `name` and `attribution` are optional strings.
 */
export function parseDemo(raw: unknown, demoUrl: string): Demo | ConfigError {
  const config = parseCompareConfig(raw, demoUrl)
  if (config instanceof ConfigError) return config
  const obj = raw as Record<string, unknown>
  const demo: Demo = { config }
  if (typeof obj.name === 'string' && obj.name.trim()) demo.name = obj.name.trim().slice(0, MAX_NAME)
  if (typeof obj.attribution === 'string') {
    const html = sanitizeAttribution(obj.attribution.slice(0, MAX_ATTRIBUTION), true).trim()
    if (html) demo.attribution = html
  }
  return demo
}

/**
 * True when a side shows one of the demo's tile sets (it then gets the demo's attribution, also
 * after a reload or a swap, since the tiles URL is in the hash).
 */
export function isDemoTiles(side: CompareConfig['a'], demo: Demo | undefined): boolean {
  if (!demo || side.tiles.kind !== 'url') return false
  const url = side.tiles.url
  return [demo.config.a, demo.config.b].some((d) => d.tiles.kind === 'url' && d.tiles.url === url)
}
