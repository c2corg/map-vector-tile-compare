import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { fixturesConfig, isDemoTiles, parseDemo } from '../../src/config/demo'
import { ConfigError } from '../../src/config/parse'

const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
const DEMO_URL = 'https://c2corg.github.io/map-vector-tile-compare/demo/demo.json'

describe('parseDemo', () => {
  it('resolves relative URLs against demo.json and sanitises the attribution', () => {
    const demo = parseDemo(
      {
        v: 1,
        name: ' Chamonix ',
        attribution: OSM + ' <script>x</script><a href="http://insecure.example/">http</a>',
        a: { tiles: { kind: 'url', url: './demo/base.pmtiles' } },
        b: { tiles: { kind: 'url', url: 'after.pmtiles' } },
      },
      'https://example.org/app/demo/demo.json',
    )
    if (demo instanceof ConfigError) throw demo
    expect(demo.name).toBe('Chamonix')
    expect(demo.config.b.tiles).toEqual({ kind: 'url', url: 'https://example.org/app/demo/after.pmtiles' })
    expect(demo.attribution).toContain('OpenStreetMap contributors</a>')
    expect(demo.attribution).not.toMatch(/<script|insecure/)
    expect(demo.attribution).toMatch(/http$/)
    expect(isDemoTiles(demo.config.b, demo)).toBe(true)
    expect(isDemoTiles(fixturesConfig('https://example.org/app/').a, demo)).toBe(false)
    expect((demo.config as unknown as Record<string, unknown>).attribution).toBeUndefined()
  })

  it('rejects an invalid config', () => {
    expect(parseDemo({ a: { tiles: { kind: 'url', url: 'javascript:1' } } }, DEMO_URL)).toBeInstanceOf(ConfigError)
    expect(parseDemo([], DEMO_URL)).toBeInstanceOf(ConfigError)
  })

  const local = path.join(import.meta.dirname, '../../public/demo/demo.json')
  it.skipIf(!fs.existsSync(local))('accepts the demo-data demo.json (npm run demo:fetch)', () => {
    const demo = parseDemo(JSON.parse(fs.readFileSync(local, 'utf8')), DEMO_URL)
    if (demo instanceof ConfigError) throw demo
    expect(demo.attribution).toContain('https://www.openstreetmap.org/copyright')
    expect(isDemoTiles(demo.config.a, demo) && isDemoTiles(demo.config.b, demo)).toBe(true)
  })
})
