/**
 * Persistence (design §5): IndexedDB through idb-keyval for the last config, recent list,
 * presets, file handles and local style contents. If IndexedDB is unavailable (some private
 * modes) everything is kept in memory and a one-time notice says so.
 */
import { createStore, del, get, keys, set, type UseStore } from 'idb-keyval'
import { parseCompareConfig, ConfigError } from '../config/parse'
import type { CompareConfig, LocalFileRef, Preset, RecentEntry, SideConfig } from '../config/types'

export const RECENT_MAX = 10
export const MAX_STORED_STYLE = 5 * 1024 * 1024
const K_LAST = 'mvtc:last'
const K_RECENT = 'mvtc:recent'
const K_PRESETS = 'mvtc:presets'
export const FH_PREFIX = 'mvtc:fh:'
export const STYLE_PREFIX = 'mvtc:style:'

/** Minimal key-value backend (IndexedDB, or a Map in memory / in unit tests). */
export interface Kv {
  get<T>(key: string): Promise<T | undefined>
  set(key: string, value: unknown): Promise<void>
  del(key: string): Promise<void>
  keys(): Promise<string[]>
}

export function memoryKv(): Kv {
  const m = new Map<string, unknown>()
  return {
    get: async <T>(k: string) => m.get(k) as T | undefined,
    set: async (k, v) => void m.set(k, v),
    del: async (k) => void m.delete(k),
    keys: async () => [...m.keys()],
  }
}

function idbKv(store: UseStore): Kv {
  return {
    get: <T>(k: string) => get<T>(k, store),
    set: (k, v) => set(k, v, store),
    del: (k) => del(k, store),
    keys: async () => (await keys(store)).map(String),
  }
}

let kv: Kv | undefined
let memoryOnly = false

/** Opens IndexedDB; falls back to memory. Returns false when only memory is available. */
export async function openStore(): Promise<boolean> {
  if (kv) return !memoryOnly
  try {
    if (typeof indexedDB === 'undefined') throw new Error('no IndexedDB')
    const store = createStore('map-vector-tile-compare', 'kv')
    const candidate = idbKv(store)
    await candidate.set('mvtc:probe', 1)
    kv = candidate
  } catch {
    kv = memoryKv()
    memoryOnly = true
  }
  return !memoryOnly
}

/** For unit tests. */
export function useKv(backend: Kv): void {
  kv = backend
  memoryOnly = false
}

function store(): Kv {
  if (!kv) kv = memoryKv()
  return kv
}

// ------------------------------------------------------------------ pure helpers

function refForKey(ref: LocalFileRef): { name: string; size: number; lastModified: number } {
  return { name: ref.name, size: ref.size, lastModified: ref.lastModified }
}

function sideForKey(s: SideConfig): unknown {
  return {
    tiles: s.tiles.kind === 'file' ? { kind: 'file', file: refForKey(s.tiles.file) } : s.tiles,
    style: s.style.kind === 'file' ? { kind: 'file', file: refForKey(s.style.file) } : s.style,
    replace: s.replace,
    label: s.label ?? null,
  }
}

/** Stable key of a config without its view (and without IDB keys), for deduping recents. */
export function configKey(c: CompareConfig): string {
  const json = JSON.stringify({ a: sideForKey(c.a), b: sideForKey(c.b) })
  let h = 0x811c9dc5 // FNV-1a
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

function sideSummary(s: SideConfig): string {
  const tiles =
    s.label ??
    (s.tiles.kind === 'url'
      ? (s.tiles.url
          .split(/[?#]/)[0]!
          .split('/')
          .filter((p) => p && !/^\{/.test(p))
          .pop() ?? s.tiles.url)
      : s.tiles.kind === 'file'
        ? s.tiles.file.name
        : '—')
  const style =
    s.style.kind === 'generic'
      ? 'generic'
      : s.style.kind === 'example'
        ? s.style.id
        : s.style.kind === 'file'
          ? s.style.file.name
          : (s.style.url.split('/').pop() ?? s.style.url)
  return `${decodeURIComponent(tiles)} · ${style}`
}

/** "base.pmtiles · generic ⇄ after.pmtiles · cartes-app-outdoors" */
export function summarize(c: CompareConfig): string {
  return `${sideSummary(c.a)} ⇄ ${sideSummary(c.b)}`
}

/** Adds an entry on top, removes the older one with the same key, keeps RECENT_MAX. */
export function addRecent(list: RecentEntry[], config: CompareConfig, now = Date.now()): RecentEntry[] {
  const key = configKey(config)
  const entry: RecentEntry = { key, config: structuredClone(config), openedAt: now, summary: summarize(config) }
  return [entry, ...list.filter((e) => e.key !== key)].slice(0, RECENT_MAX)
}

/** IDB keys (handles, style contents) still referenced by these configs. */
export function referencedKeys(configs: CompareConfig[]): Set<string> {
  const out = new Set<string>()
  for (const c of configs) {
    for (const s of [c.a, c.b]) {
      for (const ref of [
        s.tiles.kind === 'file' ? s.tiles.file : undefined,
        s.style.kind === 'file' ? s.style.file : undefined,
      ]) {
        if (ref?.handleKey) out.add(ref.handleKey)
        if (ref?.contentKey) out.add(ref.contentKey)
      }
    }
  }
  return out
}

function validConfigs<T extends { config: unknown }>(list: unknown): T[] {
  if (!Array.isArray(list)) return []
  return list.flatMap((e) => {
    if (!e || typeof e !== 'object') return []
    const cfg = parseCompareConfig((e as T).config)
    return cfg instanceof ConfigError ? [] : [{ ...(e as T), config: cfg }]
  })
}

// ------------------------------------------------------------------ last / recent / presets

export async function loadLast(): Promise<CompareConfig | undefined> {
  const raw = await store().get(K_LAST)
  if (!raw) return undefined
  const cfg = parseCompareConfig(raw)
  return cfg instanceof ConfigError ? undefined : cfg
}

export function saveLast(c: CompareConfig): Promise<void> {
  return store().set(K_LAST, structuredClone(c))
}

export async function loadRecent(): Promise<RecentEntry[]> {
  return validConfigs<RecentEntry>(await store().get(K_RECENT))
}

export async function pushRecent(c: CompareConfig): Promise<RecentEntry[]> {
  const list = addRecent(await loadRecent(), c)
  await store().set(K_RECENT, list)
  return list
}

export async function loadPresets(): Promise<Preset[]> {
  return validConfigs<Preset>(await store().get(K_PRESETS))
}

export async function savePresets(list: Preset[]): Promise<void> {
  await store().set(K_PRESETS, list)
  await gcFiles()
}

export async function addPreset(name: string, config: CompareConfig): Promise<Preset> {
  const now = Date.now()
  const preset: Preset = {
    id: crypto.randomUUID(),
    name: name.slice(0, 200),
    config: structuredClone(config),
    createdAt: now,
    updatedAt: now,
  }
  await savePresets([...(await loadPresets()), preset])
  return preset
}

export async function renamePreset(id: string, name: string): Promise<void> {
  await savePresets(
    (await loadPresets()).map((p) => (p.id === id ? { ...p, name: name.slice(0, 200), updatedAt: Date.now() } : p)),
  )
}

export async function deletePreset(id: string): Promise<void> {
  await savePresets((await loadPresets()).filter((p) => p.id !== id))
}

/** Export: presets without IDB keys (handles and stored styles do not travel). */
export function exportPresets(list: Preset[]): string {
  const strip = (s: SideConfig): SideConfig => ({
    ...s,
    tiles: s.tiles.kind === 'file' ? { kind: 'file', file: refForKey(s.tiles.file) } : s.tiles,
    style: s.style.kind === 'file' ? { kind: 'file', file: refForKey(s.style.file) } : s.style,
  })
  return JSON.stringify(
    {
      format: 'map-vector-tile-compare/presets',
      version: 1,
      presets: list.map((p) => ({ ...p, config: { ...p.config, a: strip(p.config.a), b: strip(p.config.b) } })),
    },
    null,
    2,
  )
}

/** Import: validates every preset through parseCompareConfig; new ids, so nothing is overwritten. */
export function parsePresetsJson(text: string): Preset[] {
  const json = JSON.parse(text) as { presets?: unknown }
  const list = Array.isArray(json) ? json : json?.presets
  if (!Array.isArray(list)) throw new Error('no "presets" array')
  const now = Date.now()
  return validConfigs<Preset>(list).map((p) => ({
    id: crypto.randomUUID(),
    name: typeof p.name === 'string' ? p.name.slice(0, 200) : 'imported',
    config: p.config,
    createdAt: typeof p.createdAt === 'number' ? p.createdAt : now,
    updatedAt: now,
  }))
}

export async function importPresets(text: string): Promise<number> {
  const imported = parsePresetsJson(text)
  await savePresets([...(await loadPresets()), ...imported])
  return imported.length
}

// ------------------------------------------------------------------ files

export async function putHandle(handle: FileSystemFileHandle): Promise<string> {
  const key = FH_PREFIX + crypto.randomUUID()
  await store().set(key, handle)
  return key
}

export function getHandle(key: string): Promise<FileSystemFileHandle | undefined> {
  return store().get<FileSystemFileHandle>(key)
}

export async function putStyleText(text: string): Promise<string | undefined> {
  if (text.length > MAX_STORED_STYLE) return undefined
  const key = STYLE_PREFIX + crypto.randomUUID()
  await store().set(key, text)
  return key
}

export function getStyleText(key: string): Promise<string | undefined> {
  return store().get<string>(key)
}

/** Deletes stored handles / style contents that no recent, preset or last config refers to. */
export async function gcFiles(): Promise<number> {
  const s = store()
  const [recent, presets, last] = await Promise.all([loadRecent(), loadPresets(), loadLast()])
  const keep = referencedKeys([
    ...recent.map((r) => r.config),
    ...presets.map((p) => p.config),
    ...(last ? [last] : []),
  ])
  let removed = 0
  for (const k of await s.keys()) {
    if ((k.startsWith(FH_PREFIX) || k.startsWith(STYLE_PREFIX)) && !keep.has(k)) {
      await s.del(k)
      removed++
    }
  }
  return removed
}
