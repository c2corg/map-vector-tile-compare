import { describe, expect, it } from 'vitest'
import type { StyleSpecification } from '@maplibre/maplibre-gl-style-spec'
import fs from 'node:fs'
import path from 'node:path'
import {
  fixRelativeAssets,
  prepareStyle,
  resolveRelative,
  sanitizeAttribution,
  sanitizeStyle,
  stripCustomProtocols,
} from '../../src/style/prepare'
import { FALLBACK_GLYPHS } from '../../src/style/generic'

const fixture = (name: string) =>
  JSON.parse(
    fs.readFileSync(path.join(import.meta.dirname, '../../public/fixtures', name), 'utf8'),
  ) as StyleSpecification

describe('resolveRelative', () => {
  it('keeps {fontstack} and {range} tokens', () => {
    expect(resolveRelative('../fonts/{fontstack}/{range}.pbf', 'https://x.org/styles/base/style.json')).toBe(
      'https://x.org/styles/fonts/{fontstack}/{range}.pbf',
    )
    expect(resolveRelative('./t/{z}/{x}/{y}.pbf', 'https://x.org/s/style.json')).toBe(
      'https://x.org/s/t/{z}/{x}/{y}.pbf',
    )
  })
})

describe('fixRelativeAssets', () => {
  it('URL style: resolves glyphs, sprite and sources against the style URL', () => {
    const s = fixture('style-two-vector-sources.json')
    s.glyphs = 'fonts/{fontstack}/{range}.pbf'
    s.sprite = [
      { id: 'a', url: './sprite' },
      { id: 'b', url: 'https://cdn/sprite' },
    ]
    const w = fixRelativeAssets(s, { baseUrl: 'https://x.org/styles/style.json' })
    expect(w).toEqual([])
    expect(s.glyphs).toBe('https://x.org/styles/fonts/{fontstack}/{range}.pbf')
    expect(s.sprite).toEqual([
      { id: 'a', url: 'https://x.org/styles/sprite' },
      { id: 'b', url: 'https://cdn/sprite' },
    ])
    expect((s.sources.extra as { url: string }).url).toBe('https://x.org/styles/tilejson.json')
    expect((s.sources.openmaptiles as { url: string }).url).toBe('pmtiles://REPLACE_ME')
  })

  it('file style: fallback glyphs and sprite removal, with warnings', () => {
    const s = fixture('style-relative-glyphs.json')
    const w = fixRelativeAssets(s)
    expect(s.glyphs).toBe(FALLBACK_GLYPHS)
    expect(s.sprite).toBeUndefined()
    expect(w.map((x) => x.key)).toEqual(['err.glyphsFallback', 'err.spriteRemoved'])
  })
})

describe('stripCustomProtocols', () => {
  it('removes custom-protocol sources and their layers', () => {
    const s = fixture('style-custom-protocol.json')
    s.terrain = { source: 'hillshade' }
    const w = stripCustomProtocols(s)
    expect(s.sources.hillshade).toBeUndefined()
    expect(s.layers.find((l) => l.id === 'hillshade')).toBeUndefined()
    expect(s.terrain).toBeUndefined()
    expect(w[0]).toMatchObject({ key: 'err.customProtocols', vars: { n: 1, protocols: 'dem-shared://', layers: 1 } })
  })

  it('handles the cartes.app example (dem-shared, dem-contour)', () => {
    const s = JSON.parse(
      fs.readFileSync(path.join(import.meta.dirname, '../../public/examples/cartes-app-outdoors.style.json'), 'utf8'),
    )
    const w = stripCustomProtocols(s)
    expect(Object.keys(s.sources)).not.toContain('hillshade')
    expect(Object.keys(s.sources)).not.toContain('contourSource')
    expect(String(w[0]?.vars?.protocols)).toContain('dem-contour://')
  })
})

describe('sanitizeStyle', () => {
  it('removes properties unknown to the pinned style-spec', () => {
    const s = fixture('style-newer-props.json')
    const { removed, errors } = sanitizeStyle(s)
    expect(removed).toEqual(['line-future-glow-radius'])
    expect(errors).toEqual([])
  })

  it('reports remaining errors', () => {
    const s: StyleSpecification = { version: 8, sources: {}, layers: [{ id: 'x', type: 'line', source: 'nope' }] }
    expect(sanitizeStyle(s).errors[0]).toMatch(/source "nope" not found/)
  })
})

describe('sanitizeAttribution', () => {
  it('keeps text and https links only', () => {
    expect(
      sanitizeAttribution('<a href="https://osm.org" target="_blank">OSM</a> | <b>x</b><img src=x onerror=alert(1)>'),
    ).toBe('<a href="https://osm.org" target="_blank" rel="noopener noreferrer">OSM</a> | x')
    expect(sanitizeAttribution('<a href="javascript:alert(1)">x</a>')).toBe('x')
    expect(sanitizeAttribution('<a href="https://a">unclosed')).toBe(
      '<a href="https://a" target="_blank" rel="noopener noreferrer">unclosed</a>',
    )
    expect(sanitizeAttribution('<a href="http://a">plain</a>')).toContain('href="http://a"')
    expect(sanitizeAttribution('<a href="http://a">plain</a>', true)).toBe('plain')
  })
})

describe('prepareStyle', () => {
  it('chains the steps and leaves the input untouched', () => {
    const raw = fixture('style-relative-glyphs.json')
    const copy = structuredClone(raw)
    const p = prepareStyle(raw)
    expect(raw).toEqual(copy)
    expect(p.style.glyphs).toBe(FALLBACK_GLYPHS)
    expect(p.errors).toEqual([])
  })

  it('the cartes.app example validates after preparation', () => {
    const raw = JSON.parse(
      fs.readFileSync(path.join(import.meta.dirname, '../../public/examples/cartes-app-outdoors.style.json'), 'utf8'),
    )
    const p = prepareStyle(raw, { maplibreVersion: '6.22.0' })
    expect(p.errors).toEqual([])
  })
})
