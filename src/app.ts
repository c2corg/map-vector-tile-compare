/**
 * The app state and its orchestration: both maps, the applied config, per-side load results,
 * and what happens after an apply (panel, diff, chips, hash). Replaces the legacy globals
 * (`beforeMap`, `afterMap`, `compareCtl`, `diffEnabled`…).
 */
import type { Map as MlMap } from 'maplibre-gl'
import { defaultConfig } from './config/parse'
import type { CompareConfig, CompareMode, DiffDirection, LocalFileRef, SideConfig, SideId } from './config/types'
import { otherSide, sideKey, SIDES } from './config/types'
import { toHash } from './config/url-state'
import { t } from './i18n'
import { CompareController } from './map/compare-controller'
import { clearHighlight, computeDiff, renderedFeatures, setHighlight, type DiffResult } from './map/diff'
import { applySide, emptySideState, type ApplyOptions, type SideFiles, type SideState } from './map/side'
import { currentView, fitToBounds } from './map/view'
import { refOf, type PickedFile, type PickKind } from './persist/files'
import { messageOf } from './sources/errors'
import { byId } from './ui/dom'
import { applyHiddenLayers, rebuildLayerPanel } from './ui/layers-panel'
import { getLog, log, updateLogEntry, type LogEntry } from './ui/status'

export interface AppHooks {
  /** after both sides loaded (persistence: recent list, last config) */
  afterApply?: (app: App, ok: boolean) => void
  /** stores a picked file and returns its reference (M3: handles in IDB) */
  rememberFile?: (side: SideId, kind: PickKind, picked: PickedFile) => Promise<LocalFileRef>
  /** UI refresh (chips, drawer…) */
  onChange?: (app: App) => void
}

export class App {
  config: CompareConfig = defaultConfig()
  sides: Record<SideId, SideState> = { A: emptySideState(), B: emptySideState() }
  files: Record<SideId, SideFiles> = { A: {}, B: {} }
  controller: CompareController
  /** true once the config should appear in the hash (after Apply or when opened from a link) */
  hashHasConfig = false
  /** `lang=` kept in the hash when the page was opened with it */
  hashLang?: string
  /** true until the first successful apply has positioned the view */
  needsInitialView = true
  lastDiff?: DiffResult
  hooks: AppHooks = {}
  private runtimeErrors = new Map<string, { entry: LogEntry; count: number; ids: Set<string> }>()
  private diffTimer?: ReturnType<typeof setTimeout>

  constructor(
    public maps: Record<SideId, MlMap>,
    wrap: HTMLElement,
  ) {
    this.controller = new CompareController(maps, wrap)
    for (const side of SIDES) this.watchErrors(side)
    this.watchGlyphWarnings()
    for (const m of [maps.A, maps.B]) m.on('moveend', () => this.scheduleDiff())
    this.exposeForTests()
  }

  private exposeForTests(): void {
    // legacy hook kept for Playwright scripts: window.__compareMaps = { A, B }
    ;(window as unknown as { __compareMaps: unknown }).__compareMaps = { A: this.maps.A, B: this.maps.B }
    ;(window as unknown as { __app: unknown }).__app = this
    ;(window as unknown as { __mvtcLog: unknown }).__mvtcLog = () => getLog().map((e) => `${e.level}: ${e.msg}`)
  }

  // ---------------------------------------------------------------- runtime errors

  /** Groups `map.on('error')` events per side, kind and detail (§6.4.5): one log line each, with a count. */
  private watchErrors(side: SideId): void {
    const map = this.maps[side]
    map.on('error', (e: { error?: { message?: string; status?: number; url?: string }; sourceId?: string }) => {
      // the map instance may have been swapped: find its current side
      const s: SideId = this.maps.A === map ? 'A' : 'B'
      const msg = e.error?.message ?? String(e.error)
      const url = e.error?.url ?? msg
      const what = e.sourceId
        ? `source ${e.sourceId}`
        : /\{range\}|\d+-\d+\.pbf/.test(url)
          ? 'glyphs'
          : /sprite/i.test(url)
            ? 'sprite'
            : 'map'
      const bare = msg.replace(/https?:\/\/\S+|[a-z-]+:\/\/\S+/gi, '').trim()
      const status = e.error?.status || /\(([1-5]\d\d)\)/.exec(msg)?.[1]
      if (/\bmlt\b|MapLibre Tile/i.test(msg) && !status) {
        this.recordRuntimeError(s, 'mlt', msg, msg, 'error')
        return
      }
      // URLs are left out of the detail, so that the same failure on many tiles is one line
      const detail = status
        ? `HTTP ${status}`
        : /Failed to fetch|NetworkError|Load failed/i.test(bare)
          ? 'network error'
          : bare.slice(0, 160)
      this.recordRuntimeError(s, what, detail, msg, 'warn', url)
    })
  }

  /**
   * MapLibre v6 does not emit `error` for glyph ranges that fail: it renders the glyphs locally
   * and warns once per codepoint. Those warnings are grouped here like the other runtime errors.
   */
  private watchGlyphWarnings(): void {
    const original = console.warn.bind(console)
    let busy = false // log() itself calls console.warn: no re-entry
    console.warn = (...args: unknown[]) => {
      original(...args)
      if (busy) return
      const text = args.map(String).join(' ')
      const m = /Unable to load glyph range .*AJAXError: .*?\((\d+)\): (.+?\.pbf)/.exec(text)
      if (!m) return
      const url = m[2]!
      const side = SIDES.find((sd) => {
        const glyphs = this.maps[sd].getStyle()?.glyphs
        const prefix = glyphs?.split('{')[0]
        return !!prefix && decodeURI(url).startsWith(decodeURI(prefix))
      })
      if (!side) return
      busy = true
      try {
        this.recordRuntimeError(side, 'glyphs', m[1] === '0' ? 'network' : `HTTP ${m[1]}`, text, 'warn', url)
      } finally {
        busy = false
      }
    }
  }

  /** One log line per side + kind + detail; the count is the number of distinct failed requests. */
  private recordRuntimeError(
    side: SideId,
    what: string,
    detail: string,
    msg: string,
    level: 'warn' | 'error',
    id?: string,
  ): void {
    const key = `${side}|${what}|${detail}`
    const text = (n: number) =>
      what === 'mlt' ? t('err.mlt', { detail: detail.slice(0, 200) }) : t('err.runtime', { side, what, n, detail })
    const known = this.runtimeErrors.get(key)
    if (known) {
      if (id && known.ids.has(id)) return
      if (id) known.ids.add(id)
      known.count++
      updateLogEntry(known.entry, (what === 'mlt' ? `[${side}] ` : '') + text(known.count))
      return
    }
    // err.runtime already starts with [A]/[B]
    const entry = log(level, text(1), what === 'mlt' ? { side, detail: msg } : { detail: msg })
    this.runtimeErrors.set(key, { entry, count: 1, ids: new Set(id ? [id] : []) })
  }

  // ---------------------------------------------------------------- apply

  sideConfig(side: SideId): SideConfig {
    return this.config[sideKey(side)]
  }

  private async loadSide(side: SideId, cfg: SideConfig, files: SideFiles, opts: ApplyOptions = {}): Promise<boolean> {
    this.config[sideKey(side)] = cfg
    this.files[side] = files
    this.sides[side] = { ...this.sides[side], status: 'loading' }
    this.hooks.onChange?.(this)
    log('info', t('status.loading', { side }))
    for (const k of [...this.runtimeErrors.keys()]) if (k.startsWith(side)) this.runtimeErrors.delete(k)
    const state = await applySide(this.maps[side], side, cfg, files, {
      ...opts,
      view: currentView(this.maps.A),
    })
    this.sides[side] = state
    for (const w of state.warnings) log(w.level, t(w.key, w.vars), { side })
    if (state.info?.vectorLayers.origin === 'fallback') log('warn', t('layers.origin.fallback', { side }))
    if (state.status === 'error') {
      log('error', messageOf(state.error), { side, detail: (state.error as { detail?: string })?.detail })
      return false
    }
    return true
  }

  /** Applies one side (drawer "Apply A"). */
  async applySide(side: SideId, cfg: SideConfig, files: SideFiles, opts: ApplyOptions = {}): Promise<void> {
    const ok = await this.loadSide(side, cfg, files, opts)
    this.afterApply(ok && this.sides[otherSide(side)].status !== 'error')
  }

  /** Applies both sides in parallel (legacy `switchStyle` did both at once). */
  async applyBoth(cfg: Record<SideId, SideConfig>, files: Record<SideId, SideFiles>): Promise<void> {
    const results = await Promise.allSettled(SIDES.map((s) => this.loadSide(s, cfg[s], files[s])))
    this.afterApply(results.every((r) => r.status === 'fulfilled' && r.value))
  }

  /** Applies a whole config (bootstrap, preset, recent). */
  async applyConfig(config: CompareConfig, files: Record<SideId, SideFiles> = { A: {}, B: {} }): Promise<void> {
    this.config = { ...config, a: config.a, b: config.b }
    this.controller.setMode(config.mode)
    await this.applyBoth({ A: config.a, B: config.b }, files)
  }

  private afterApply(ok: boolean): void {
    const hidden = new Set(this.config.hiddenSourceLayers)
    for (const side of SIDES) if (this.sides[side].status === 'ok') applyHiddenLayers(this.maps[side], hidden)
    if (this.needsInitialView) {
      const b = this.sides.A.info?.bounds ?? this.sides.B.info?.bounds
      if (b) {
        fitToBounds([this.maps.A, this.maps.B], b)
        this.needsInitialView = false
      }
    }
    rebuildLayerPanel(this.layersHost())
    this.hashHasConfig = true
    this.updateHash()
    if (this.config.diff.enabled) this.recomputeDiff()
    const n = (s: SideId) => this.sides[s].info?.vectorLayers.layers.length ?? '–'
    if (ok)
      log(
        'info',
        `${t('status.ready')} · ${t('status.loaded', { side: 'A', n: n('A') })} · ${t('status.loaded', { side: 'B', n: n('B') })}`,
      )
    this.hooks.onChange?.(this)
    this.hooks.afterApply?.(this, ok)
  }

  layersHost() {
    return {
      maps: this.maps,
      sides: this.sides,
      getHidden: () => this.config.hiddenSourceLayers,
      setHidden: (hidden: string[]) => this.setHidden(hidden),
      rescan: (side: SideId) => void this.applySide(side, this.sideConfig(side), this.files[side]),
    }
  }

  setHidden(hidden: string[]): void {
    this.config.hiddenSourceLayers = [...new Set(hidden)].sort()
    const set = new Set(this.config.hiddenSourceLayers)
    for (const side of SIDES) if (this.maps[side].isStyleLoaded()) applyHiddenLayers(this.maps[side], set)
    this.updateHash()
    this.scheduleDiff()
    this.hooks.onChange?.(this)
  }

  // ---------------------------------------------------------------- hash

  updateHash(): void {
    const hash = toHash(currentView(this.maps.A), this.hashHasConfig ? this.config : undefined, this.hashLang)
    if (location.hash !== hash) history.replaceState(null, '', hash)
  }

  shareHref(): string {
    this.updateHash()
    return location.href
  }

  // ---------------------------------------------------------------- modes, swap

  setMode(mode: CompareMode): void {
    this.config.mode = mode
    this.controller.setMode(mode)
    this.updateHash()
    this.hooks.onChange?.(this)
  }

  /** Swap A/B without reloading: swap configs and map roles, re-create the controller (§7.4). */
  swap(): void {
    const { A, B } = this.maps
    this.maps = { A: B, B: A }
    this.config = { ...this.config, a: this.config.b, b: this.config.a }
    this.sides = { A: this.sides.B, B: this.sides.A }
    this.files = { A: this.files.B, B: this.files.A }
    // keep the map containers' z-order: B above A (the swipe clips both anyway)
    const wrap = A.getContainer().parentElement
    if (wrap) wrap.insertBefore(this.maps.A.getContainer(), this.maps.B.getContainer())
    this.controller.setMaps(this.maps)
    this.exposeForTests()
    rebuildLayerPanel(this.layersHost())
    this.updateHash()
    if (this.config.diff.enabled) this.recomputeDiff()
    this.hooks.onChange?.(this)
  }

  /** "B = A": copy A's config to B (a quick start for "same tiles, other style"). */
  async copyAtoB(): Promise<void> {
    await this.applySide('B', structuredClone(this.config.a), { ...this.files.A })
  }

  // ---------------------------------------------------------------- diff

  setDiff(enabled: boolean, direction?: DiffDirection, polygons?: boolean): void {
    this.config.diff.enabled = enabled
    if (direction) this.config.diff.direction = direction
    if (polygons !== undefined) this.config.diff.polygons = polygons
    if (enabled) this.recomputeDiff()
    else {
      clearHighlight(this.maps.A)
      clearHighlight(this.maps.B)
      byId('diff-count').textContent = ''
      this.lastDiff = undefined
    }
    this.updateHash()
    this.hooks.onChange?.(this)
  }

  scheduleDiff(): void {
    if (!this.config.diff.enabled) return
    clearTimeout(this.diffTimer)
    this.diffTimer = setTimeout(() => this.recomputeDiff(), 300)
  }

  /** Legacy `recomputeDiff`, both directions. */
  recomputeDiff(): void {
    const { A, B } = this.maps
    if (!A.isStyleLoaded() || !B.isStyleLoaded()) {
      A.once('idle', () => this.scheduleDiff())
      return
    }
    const d = this.config.diff
    const result = computeDiff(renderedFeatures(A), renderedFeatures(B), {
      direction: d.direction,
      polygons: d.polygons,
      idFields: d.idFields,
    })
    this.lastDiff = result
    const count = byId('diff-count')
    if (result.tooMany) {
      clearHighlight(A)
      clearHighlight(B)
      count.textContent = t('diff.tooMany', { n: result.tooMany.toLocaleString(), max: '20,000' })
      return
    }
    setHighlight(B, 'b-only', result.bOnly)
    setHighlight(A, 'a-only', result.aOnly)
    const geoms = t(d.polygons ? 'diff.geomsPLP' : 'diff.geomsPL')
    count.textContent =
      d.direction === 'b-only'
        ? t('diff.countB', { n: result.bOnly.length, geoms })
        : d.direction === 'a-only'
          ? t('diff.countA', { n: result.aOnly.length, geoms })
          : t('diff.countBoth', { b: result.bOnly.length, a: result.aOnly.length, geoms })
    count.dataset.bOnly = String(result.bOnly.length)
    count.dataset.aOnly = String(result.aOnly.length)
  }

  async rememberFile(side: SideId, kind: PickKind, picked: PickedFile): Promise<LocalFileRef> {
    return this.hooks.rememberFile ? this.hooks.rememberFile(side, kind, picked) : refOf(picked.file)
  }
}
