import { beforeEach, describe, expect, it } from 'vitest'
import { defaultConfig } from '../../src/config/parse'
import type { CompareConfig } from '../../src/config/types'
import { fileMismatch, reopenHandle } from '../../src/persist/files'
import {
  addPreset,
  addRecent,
  configKey,
  exportPresets,
  FH_PREFIX,
  gcFiles,
  loadPresets,
  loadRecent,
  memoryKv,
  parsePresetsJson,
  pushRecent,
  RECENT_MAX,
  referencedKeys,
  saveLast,
  summarize,
  useKv,
  type Kv,
} from '../../src/persist/store'
import { isTyping } from '../../src/ui/shortcuts'

function cfg(a: string, b = 'https://x.org/b.pmtiles'): CompareConfig {
  const c = defaultConfig()
  c.a.tiles = { kind: 'url', url: a }
  c.b.tiles = { kind: 'url', url: b }
  c.a.replace = { mode: 'auto' }
  c.b.replace = { mode: 'auto' }
  return c
}

let kv: Kv
beforeEach(() => {
  kv = memoryKv()
  useKv(kv)
})

describe('recent list', () => {
  it('dedupes by config (view ignored), most recent first, capped', () => {
    const a = cfg('https://x.org/a.pmtiles')
    let list = addRecent([], { ...a, view: { zoom: 1, lat: 0, lng: 0 } }, 1)
    list = addRecent(list, cfg('https://x.org/c.pmtiles'), 2)
    list = addRecent(list, { ...a, view: { zoom: 5, lat: 1, lng: 1 } }, 3)
    expect(list.map((e) => e.openedAt)).toEqual([3, 2])
    expect(list[0]?.config.view?.zoom).toBe(5)
    for (let i = 0; i < 20; i++) list = addRecent(list, cfg(`https://x.org/${i}.pmtiles`), 10 + i)
    expect(list).toHaveLength(RECENT_MAX)
  })

  it('keys ignore IDB keys of files, but not their name/size', () => {
    const c1 = defaultConfig()
    c1.a.tiles = { kind: 'file', file: { name: 'a.pmtiles', size: 1, lastModified: 2, handleKey: 'k1' } }
    const c2 = structuredClone(c1)
    ;(c2.a.tiles as { file: { handleKey: string } }).file.handleKey = 'k2'
    expect(configKey(c1)).toBe(configKey(c2))
    ;(c2.a.tiles as { file: { size: number } }).file.size = 3
    expect(configKey(c1)).not.toBe(configKey(c2))
  })

  it('summarises a config', () => {
    const c = cfg('https://x.org/base.pmtiles', 'https://x.org/t/{z}/{x}/{y}.pbf')
    c.b.style = { kind: 'example', id: 'cartes-app-outdoors' }
    expect(summarize(c)).toBe('base.pmtiles · generic ⇄ t · cartes-app-outdoors')
  })

  it('round-trips through the store and drops invalid entries', async () => {
    await pushRecent(cfg('https://x.org/a.pmtiles'))
    await kv.set('mvtc:recent', [
      ...((await kv.get<unknown[]>('mvtc:recent')) ?? []),
      { config: { a: { tiles: { kind: 'url', url: 'javascript:x' } } } },
    ])
    expect(await loadRecent()).toHaveLength(1)
  })
})

describe('presets', () => {
  it('export strips IDB keys; import validates and gives new ids', async () => {
    const c = cfg('https://x.org/a.pmtiles')
    c.b.tiles = { kind: 'file', file: { name: 'b.pmtiles', size: 9, lastModified: 1, handleKey: FH_PREFIX + 'x' } }
    const p = await addPreset('mine', c)
    const json = exportPresets(await loadPresets())
    expect(json).not.toContain(FH_PREFIX)
    const back = parsePresetsJson(json)
    expect(back[0]?.name).toBe('mine')
    expect(back[0]?.id).not.toBe(p.id)
    expect(back[0]?.config.b.tiles).toEqual({ kind: 'file', file: { name: 'b.pmtiles', size: 9, lastModified: 1 } })
    expect(() => parsePresetsJson('{"nope":1}')).toThrow()
    expect(parsePresetsJson(JSON.stringify({ presets: [{ name: 'bad', config: { v: 9 } }] }))).toEqual([])
  })
})

describe('file handles', () => {
  it('garbage-collects handles and styles no config refers to', async () => {
    const c = defaultConfig()
    c.a.tiles = { kind: 'file', file: { name: 'a', size: 1, lastModified: 1, handleKey: 'mvtc:fh:keep' } }
    c.b.style = { kind: 'file', file: { name: 's', size: 1, lastModified: 1, contentKey: 'mvtc:style:keep' } }
    expect([...referencedKeys([c])].sort()).toEqual(['mvtc:fh:keep', 'mvtc:style:keep'])
    await saveLast(c)
    for (const k of ['mvtc:fh:keep', 'mvtc:fh:old', 'mvtc:style:keep', 'mvtc:style:old']) await kv.set(k, 1)
    expect(await gcFiles()).toBe(2)
    expect((await kv.keys()).sort()).toEqual(['mvtc:fh:keep', 'mvtc:last', 'mvtc:style:keep'])
  })

  const file = new File(['x'], 'a.pmtiles', { lastModified: 5 })
  const handle = (query: PermissionState, request: PermissionState = 'granted', fail = false) => ({
    queryPermission: async () => query,
    requestPermission: async () => request,
    getFile: async () => {
      if (fail) throw new DOMException('gone', 'NotFoundError')
      return file
    },
  })

  it('re-opens a granted handle, prompts only when interactive', async () => {
    expect(await reopenHandle(handle('granted'), false)).toEqual({ file })
    expect(await reopenHandle(handle('prompt'), false)).toEqual({ needsPermission: true })
    expect(await reopenHandle(handle('prompt'), true)).toEqual({ file })
    expect(await reopenHandle(handle('prompt', 'denied'), true)).toEqual({ missing: true })
    expect(await reopenHandle(handle('granted', 'granted', true), true)).toEqual({ missing: true })
    expect(await reopenHandle(undefined, true)).toEqual({ missing: true })
  })

  it('compares a re-picked file with the saved reference', () => {
    expect(fileMismatch({ name: 'a.pmtiles', size: 1, lastModified: 5 }, file)).toEqual([])
    expect(fileMismatch({ name: 'a.pmtiles', size: 2, lastModified: 6 }, file)).toEqual(['size', 'date'])
    expect(fileMismatch({ name: 'a.pmtiles', size: 0, lastModified: 0 }, file)).toEqual([])
  })
})

describe('shortcuts', () => {
  it('are off in text fields only', () => {
    const el = (tagName: string, type = '') => ({ tagName, type, isContentEditable: false }) as unknown as EventTarget
    expect(isTyping(el('INPUT', 'text'))).toBe(true)
    expect(isTyping(el('INPUT', 'search'))).toBe(true)
    expect(isTyping(el('INPUT', 'checkbox'))).toBe(false)
    expect(isTyping(el('SELECT'))).toBe(true)
    expect(isTyping(el('BUTTON'))).toBe(false)
    expect(isTyping(null)).toBe(false)
  })
})
