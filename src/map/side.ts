/**
 * applySide (design §6, replaces the legacy `switchStyle(mode)`): resolves one side's tiles and
 * style, prepares the style and sets it on that side's map, keeping the view.
 */
import { getVersion, type Map as MlMap, type StyleSpecification } from 'maplibre-gl'
import type { SideConfig, SideId, StyleConfig } from '../config/types'
import { t } from '../i18n'
import { fetchChecked, UserError } from '../sources/errors'
import { basename, resolveTiles, type TileSourceInfo } from '../sources/resolve-tiles'
import { loadExampleStyle } from '../style/examples'
import { buildGenericStyle } from '../style/generic'
import { ORIGINAL_VISIBILITY } from './visibility'
import { looksLikeStyle, prepareStyle, type StyleWarning } from '../style/prepare'
import { listVectorSources, swapVectorSource, type VectorSourceInfo } from '../style/swap'

export const MAX_STYLE_BYTES = 20 * 1024 * 1024

export type SideStatus = 'empty' | 'loading' | 'ok' | 'error'

export interface SideState {
  status: SideStatus
  info?: TileSourceInfo
  /** the style as loaded, before swapping (drawer: list of vector sources) */
  rawStyle?: StyleSpecification
  vectorSources: VectorSourceInfo[]
  /** id of the style source that the tiles replaced */
  replacedSource?: string
  warnings: StyleWarning[]
  validationErrors: string[]
  error?: unknown
  tilesLabel: string
  styleLabel: string
}

export function emptySideState(): SideState {
  return { status: 'empty', vectorSources: [], warnings: [], validationErrors: [], tilesLabel: '', styleLabel: '' }
}

/** Files held in memory for a side (never serialised). */
export interface SideFiles {
  tiles?: File
  style?: File
  /** contents of a local style (kept after the file handle is gone) */
  styleText?: string
}

export interface ApplyOptions {
  /** "Load anyway": skip validation */
  force?: boolean
  view?: { zoom: number; lat: number; lng: number }
}

export function styleLabel(style: StyleConfig): string {
  switch (style.kind) {
    case 'generic':
      return t('drawer.style.generic')
    case 'example':
      return style.id
    case 'url':
      return basename(style.url)
    case 'file':
      return style.file.name
  }
}

export function tilesLabel(cfg: SideConfig): string {
  if (cfg.label) return cfg.label
  if (cfg.tiles.kind === 'url') return basename(cfg.tiles.url)
  if (cfg.tiles.kind === 'file') return cfg.tiles.file.name
  return ''
}

function parseStyleText(text: string): StyleSpecification {
  if (text.length > MAX_STYLE_BYTES) throw new UserError('err.tooBig', { size: text.length, max: MAX_STYLE_BYTES })
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (e) {
    throw new UserError('err.notJson', { detail: e instanceof Error ? e.message : String(e) })
  }
  if (!looksLikeStyle(json))
    throw new UserError('err.invalidStyle', { errors: 'version 8, sources and layers expected' })
  return json
}

/** Loads the raw style JSON of a non-generic style config; returns its base URL when it has one. */
export async function loadRawStyle(
  style: Exclude<StyleConfig, { kind: 'generic' }>,
  side: SideId,
  files: SideFiles,
): Promise<{ raw: StyleSpecification; baseUrl?: string }> {
  switch (style.kind) {
    case 'url': {
      const res = await fetchChecked(style.url)
      return { raw: parseStyleText(await res.text()), baseUrl: res.url || style.url }
    }
    case 'file': {
      const text = files.styleText ?? (files.style ? await files.style.text() : undefined)
      if (text === undefined) throw new UserError('err.fileNeeded', { side, name: style.file.name })
      files.styleText = text
      return { raw: parseStyleText(text) }
    }
    case 'example':
      // bundled examples are treated like files (§6.4): relative glyphs get the fallback
      return { raw: structuredClone(await loadExampleStyle(style.id)) }
  }
}

/** setStyle + wait for `style.load`, keeping the camera (a style's own center/zoom is ignored). */
export function setStyleAndWait(map: MlMap, style: StyleSpecification, validate = true): Promise<void> {
  const s = { ...style }
  delete s.center
  delete s.zoom
  delete s.bearing
  delete s.pitch
  // the style's own visibility, restored by the layers panel when a source-layer is shown again
  s.layers = s.layers.map((l) => ({
    ...l,
    metadata: { ...(l.metadata as object | undefined), [ORIGINAL_VISIBILITY]: l.layout?.visibility ?? 'visible' },
  })) as StyleSpecification['layers']
  const center = map.getCenter()
  const zoom = map.getZoom()
  const bearing = map.getBearing()
  const pitch = map.getPitch()
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      map.off('style.load', done)
      reject(new Error('timeout waiting for the style to load'))
    }, 20000)
    function done() {
      clearTimeout(timer)
      map.jumpTo({ center, zoom, bearing, pitch })
      resolve()
    }
    map.once('style.load', done)
    map.setStyle(s, { diff: false, validate })
  })
}

/**
 * Resolves tiles and style for one side and sets the style on its map. Never throws: errors end
 * up in the returned state (and the caller logs them).
 */
export async function applySide(
  map: MlMap,
  side: SideId,
  cfg: SideConfig,
  files: SideFiles,
  opts: ApplyOptions = {},
): Promise<SideState> {
  const state: SideState = {
    ...emptySideState(),
    status: 'loading',
    tilesLabel: tilesLabel(cfg),
    styleLabel: styleLabel(cfg.style),
  }
  try {
    const info = await resolveTiles(cfg.tiles, { side, file: files.tiles, view: opts.view })
    if (info) state.info = info
    let style: StyleSpecification
    if (cfg.style.kind === 'generic') {
      if (!info) throw new UserError('err.genericNeedsTiles')
      style = buildGenericStyle(info.vectorLayers.layers, info.sourceSpec, cfg.style.options)
    } else {
      const { raw, baseUrl } = await loadRawStyle(cfg.style, side, files)
      state.rawStyle = raw
      state.vectorSources = listVectorSources(raw)
      const prepared = prepareStyle(raw, { baseUrl, maplibreVersion: getVersion() })
      state.warnings = prepared.warnings
      state.validationErrors = prepared.errors
      if (prepared.errors.length && !opts.force)
        throw new UserError('err.invalidStyle', { errors: prepared.errors.join('; ') }, undefined, 'can-force')
      style = prepared.style
      if (info && cfg.replace.mode !== 'none') {
        const swapped = swapVectorSource(style, info.sourceSpec, cfg.replace)
        style = swapped.style
        if (swapped.sourceId) state.replacedSource = swapped.sourceId
      }
    }
    await setStyleAndWait(map, style, !opts.force)
    state.status = 'ok'
  } catch (e) {
    state.status = 'error'
    state.error = e
  }
  return state
}
