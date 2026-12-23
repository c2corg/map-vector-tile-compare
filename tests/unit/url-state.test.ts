import { describe, expect, it } from 'vitest'
import { defaultConfig, parseCompareConfig } from '../../src/config/parse'
import type { CompareConfig } from '../../src/config/types'
import { encodeValue, parseHash, parseMapValue, toHash } from '../../src/config/url-state'

const BASE = 'https://c2corg.github.io/map-vector-tile-compare/'

describe('parseHash', () => {
  it('reads the legacy #z/lat/lon', () => {
    expect(parseHash('#12.50/45.9/6.8').view).toEqual({ zoom: 12.5, lat: 45.9, lng: 6.8 })
    expect(parseHash('#12.50/45.9/6.8').config).toBeUndefined()
  })

  it('reads map= and the sides', () => {
    const s = parseHash(
      '#map=12.00/45.93000/6.88000&mode=side-by-side&a=https://x.org/base.pmtiles&b=https://x.org/after.pmtiles&b.style=https://x.org/style.json&b.replace=openmaptiles&diff=a-only&hide=building,water',
      '',
      BASE,
    )
    expect(s.view).toEqual({ zoom: 12, lat: 45.93, lng: 6.88 })
    expect(s.config?.mode).toBe('side-by-side')
    expect(s.config?.a.tiles).toEqual({ kind: 'url', url: 'https://x.org/base.pmtiles' })
    expect(s.config?.a.style).toEqual({ kind: 'generic' })
    expect(s.config?.b.style).toEqual({ kind: 'url', url: 'https://x.org/style.json' })
    expect(s.config?.b.replace).toEqual({ mode: 'source', sourceId: 'openmaptiles' })
    expect(s.config?.diff).toEqual({ enabled: true, direction: 'a-only', polygons: false })
    expect(s.config?.hiddenSourceLayers).toEqual(['building', 'water'])
  })

  it('migrates the legacy query string', () => {
    const s = parseHash(
      '',
      '?pmtilesBaseUrl=http://localhost:8090/base.pmtiles&pmtilesAfterUrl=http://localhost:8090/after.pmtiles&style=prod&lon=6.9&lat=45.8&z=11',
      BASE,
    )
    expect(s.legacy).toBe(true)
    expect(s.view).toEqual({ zoom: 11, lat: 45.8, lng: 6.9 })
    expect(s.config?.a.tiles).toEqual({ kind: 'url', url: 'http://localhost:8090/base.pmtiles' })
    expect(s.config?.b.style).toEqual({ kind: 'example', id: 'cartes-app-outdoors' })
  })

  it('reports invalid schemes instead of loading them', () => {
    const s = parseHash('#a=javascript:alert(1)', '', BASE)
    expect(s.config).toBeUndefined()
    expect(s.errors[0]).toMatch(/scheme/)
  })

  it('reads file hints', () => {
    const s = parseHash('#a=file:base.pmtiles&b=none&b.style=example:cartes-app-outdoors', '', BASE)
    expect(s.config?.a.tiles).toEqual({ kind: 'file', file: { name: 'base.pmtiles', size: 0, lastModified: 0 } })
    expect(s.config?.b.tiles).toEqual({ kind: 'none' })
    expect(s.config?.b.replace).toEqual({ mode: 'none' })
  })

  it('keeps + and & inside URLs', () => {
    const cfg = defaultConfig()
    cfg.a.tiles = { kind: 'url', url: 'https://x.org/t/{z}/{x}/{y}.pbf?key=a+b&c=d' }
    const back = parseHash(toHash(undefined, cfg), '', BASE).config
    expect(back?.a.tiles).toEqual(cfg.a.tiles)
  })
})

describe('toHash', () => {
  it('writes only the view without a config', () => {
    expect(toHash({ zoom: 12, lat: 45.93, lng: 6.88 })).toBe('#map=12.00/45.93000/6.88000')
  })
  it('keeps {z}/{x}/{y} and URL punctuation readable', () => {
    expect(encodeValue('https://x.org/{z}/{x}/{y}.pbf')).toBe('https://x.org/{z}/{x}/{y}.pbf')
    expect(encodeValue('a&b#c%d+e')).toBe('a%26b%23c%25d%2Be')
  })
  it('never encodes more than the file name of local files', () => {
    const cfg = defaultConfig()
    cfg.b.tiles = { kind: 'file', file: { name: 'after.pmtiles', size: 123, lastModified: 456, handleKey: 'k' } }
    expect(toHash(undefined, cfg)).toContain('b=file:after.pmtiles')
    expect(toHash(undefined, cfg)).not.toContain('123')
  })
})

// --- round trip on random configs (property-based, without files) --------------------------

function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    return s / 0x7fffffff
  }
}

function randomConfig(r: () => number): CompareConfig {
  const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)]!
  const word = () => pick(['base', 'after', 'a b', 'é&x', 'tiles+1', 'x#y', 'q=1', '%20'])
  const url = () =>
    `https://${pick(['x.org', 'localhost:8090', 'a.b.c'])}/${word()}/${pick(['t.pmtiles', '{z}/{x}/{y}.pbf', 'tiles.json'])}`
  const side = (): CompareConfig['a'] => {
    const tiles = pick<CompareConfig['a']['tiles']>([{ kind: 'none' }, { kind: 'url', url: url() }])
    const style = pick<CompareConfig['a']['style']>([
      { kind: 'generic' },
      { kind: 'example', id: 'cartes-app-outdoors' },
      { kind: 'url', url: `https://s.org/${word()}.json` },
    ])
    const replace =
      tiles.kind === 'none' || style.kind === 'generic'
        ? tiles.kind === 'none'
          ? { mode: 'none' as const }
          : { mode: 'auto' as const }
        : pick<CompareConfig['a']['replace']>([
            { mode: 'auto' },
            { mode: 'none' },
            { mode: 'source', sourceId: word() },
          ])
    const s: CompareConfig['a'] = { tiles, style, replace }
    if (r() < 0.3) s.label = word()
    return s
  }
  const enabled = r() < 0.5
  return {
    v: 1,
    a: side(),
    b: side(),
    mode: pick(['swipe', 'side-by-side', 'blink']),
    diff: { enabled, direction: enabled ? pick(['b-only', 'a-only', 'both']) : 'b-only', polygons: r() < 0.5 },
    hiddenSourceLayers: r() < 0.5 ? [] : [word(), 'poi,x'],
    view: {
      zoom: Math.round(r() * 1800) / 100,
      lat: Math.round((r() * 160 - 80) * 1e5) / 1e5,
      lng: Math.round((r() * 340 - 170) * 1e5) / 1e5,
    },
  }
}

describe('round trip config → hash → parse', () => {
  it('gives the same config on 300 random configs', () => {
    const r = rng(42)
    for (let i = 0; i < 300; i++) {
      const cfg = parseCompareConfig(randomConfig(r), BASE) as CompareConfig
      expect(cfg).not.toBeInstanceOf(Error)
      const back = parseHash(toHash(cfg.view, cfg), '', BASE)
      expect(back.errors).toEqual([])
      expect(back.config).toEqual(cfg)
    }
  })
})

describe('parseMapValue', () => {
  it('accepts bearing and pitch', () => {
    expect(parseMapValue('10/1/2/30/45')).toEqual({ zoom: 10, lat: 1, lng: 2, bearing: 30, pitch: 45 })
    expect(parseMapValue('nope')).toBeUndefined()
  })
})
