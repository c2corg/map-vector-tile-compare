import { describe, expect, it } from 'vitest'
import { ConfigError, MAX_STRING, parseCompareConfig } from '../../src/config/parse'

const BASE = 'http://localhost/'

describe('parseCompareConfig', () => {
  it('fills defaults and drops unknown fields', () => {
    const cfg = parseCompareConfig(
      { a: { tiles: { kind: 'url', url: 'https://x/a.pmtiles', evil: 1 } }, extra: true },
      BASE,
    )
    expect(cfg).not.toBeInstanceOf(Error)
    if (cfg instanceof Error) return
    expect(cfg.a.tiles).toEqual({ kind: 'url', url: 'https://x/a.pmtiles' })
    expect(cfg.b).toEqual({ tiles: { kind: 'none' }, style: { kind: 'generic' }, replace: { mode: 'none' } })
    expect((cfg as unknown as Record<string, unknown>).extra).toBeUndefined()
    expect(cfg.mode).toBe('swipe')
  })

  it.each(['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'dem-shared://1/2/3'])(
    'rejects %s',
    (url) => {
      expect(parseCompareConfig({ a: { tiles: { kind: 'url', url } } }, BASE)).toBeInstanceOf(ConfigError)
      expect(parseCompareConfig({ a: { style: { kind: 'url', url } } }, BASE)).toBeInstanceOf(ConfigError)
    },
  )

  it('accepts pmtiles:// and resolves relative URLs', () => {
    const cfg = parseCompareConfig(
      {
        a: { tiles: { kind: 'url', url: 'pmtiles://https://x/a.pmtiles' } },
        b: { tiles: { kind: 'url', url: './b.pmtiles' } },
      },
      'https://host/app/',
    )
    if (cfg instanceof Error) throw cfg
    expect(cfg.a.tiles).toEqual({ kind: 'url', url: 'pmtiles://https://x/a.pmtiles' })
    expect(cfg.b.tiles).toEqual({ kind: 'url', url: 'https://host/app/b.pmtiles' })
  })

  it('rejects oversized strings', () => {
    const url = 'https://x.org/' + 'a'.repeat(MAX_STRING)
    expect(parseCompareConfig({ a: { tiles: { kind: 'url', url } } }, BASE)).toBeInstanceOf(ConfigError)
  })

  it('rejects other versions and non-objects', () => {
    expect(parseCompareConfig({ v: 2 }, BASE)).toBeInstanceOf(ConfigError)
    expect(parseCompareConfig('x', BASE)).toBeInstanceOf(ConfigError)
    expect(parseCompareConfig(null, BASE)).toBeInstanceOf(ConfigError)
  })

  it('rejects bad example ids and unknown kinds', () => {
    expect(parseCompareConfig({ a: { style: { kind: 'example', id: '../x' } } }, BASE)).toBeInstanceOf(ConfigError)
    expect(parseCompareConfig({ a: { tiles: { kind: 'ftp' } } }, BASE)).toBeInstanceOf(ConfigError)
  })

  it('clamps the view and ignores a broken one', () => {
    const cfg = parseCompareConfig({ view: { zoom: 99, lat: 100, lng: 0 } }, BASE)
    if (cfg instanceof Error) throw cfg
    expect(cfg.view).toEqual({ zoom: 24, lat: 90, lng: 0 })
    const cfg2 = parseCompareConfig({ view: { zoom: 'x' } }, BASE)
    if (cfg2 instanceof Error) throw cfg2
    expect(cfg2.view).toBeUndefined()
  })

  it('keeps file refs (handles are only keys)', () => {
    const cfg = parseCompareConfig(
      { a: { tiles: { kind: 'file', file: { name: 'a.pmtiles', size: 3, lastModified: 4, handleKey: 'mvtc:fh:1' } } } },
      BASE,
    )
    if (cfg instanceof Error) throw cfg
    expect(cfg.a.tiles).toEqual({
      kind: 'file',
      file: { name: 'a.pmtiles', size: 3, lastModified: 4, handleKey: 'mvtc:fh:1' },
    })
    expect(cfg.a.replace).toEqual({ mode: 'auto' })
  })
})
