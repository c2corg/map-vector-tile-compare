/** Settings model (design §4). Everything persisted or shared goes through parseCompareConfig. */

export type SideId = 'A' | 'B'

export type TileUrlFormat =
  /** *.pmtiles or pmtiles:// prefix -> pmtiles protocol, HTTP Range required */
  | 'pmtiles'
  /** URL returns TileJSON (tiles[], vector_layers, minzoom/maxzoom) */
  | 'tilejson'
  /** template with {z}/{x}/{y}; vector_layers unknown -> tile probe */
  | 'xyz'

export type TileEncoding = 'mvt' | 'mlt'

/** Reference to a file on the user's disk. Never serialised into a URL. */
export interface LocalFileRef {
  name: string
  size: number
  lastModified: number
  /** IDB key of a FileSystemFileHandle (Chromium File System Access API only) */
  handleKey?: string
  /** IDB key of the stored text contents (local style files only, ≤ 5 MB) */
  contentKey?: string
}

/** Where the tiles come from. `none` = use the style's own sources unchanged. */
export type TileSourceConfig =
  | { kind: 'none' }
  | { kind: 'url'; url: string; format?: TileUrlFormat; encoding?: TileEncoding }
  | { kind: 'file'; file: LocalFileRef }

export interface GenericStyleOptions {
  /** default true (legacy behaviour: point + line labels on `name`) */
  labels: boolean
  /** default 'name' */
  labelField: string
  /** default '#f7f6f1' */
  background: string
}

export type StyleConfig =
  | { kind: 'generic'; options?: GenericStyleOptions }
  | { kind: 'url'; url: string }
  | { kind: 'file'; file: LocalFileRef }
  | { kind: 'example'; id: string }

/** Which source of the style is replaced by the side's tiles. */
export type SourceReplacement = { mode: 'auto' } | { mode: 'source'; sourceId: string } | { mode: 'none' }

export interface SideConfig {
  tiles: TileSourceConfig
  style: StyleConfig
  /** ignored when style.kind === 'generic' */
  replace: SourceReplacement
  /** user label for the chip; default derived from file/URL basename */
  label?: string
}

export type CompareMode = 'swipe' | 'side-by-side' | 'blink'
export type DiffDirection = 'b-only' | 'a-only' | 'both'

export interface ViewState {
  zoom: number
  lat: number
  lng: number
  bearing?: number
  pitch?: number
}

export interface DiffConfig {
  enabled: boolean
  direction: DiffDirection
  polygons: boolean
  /** properties used as identity, in order (default ['osm_id', 'id']) */
  idFields?: string[]
}

export interface CompareConfig {
  /** schema version for persisted/shared configs */
  v: 1
  a: SideConfig
  b: SideConfig
  mode: CompareMode
  diff: DiffConfig
  hiddenSourceLayers: string[]
  view?: ViewState
}

export interface Preset {
  id: string
  name: string
  config: CompareConfig
  createdAt: number
  updatedAt: number
}

export interface RecentEntry {
  /** stable hash of config without view (dedupe) */
  key: string
  /** includes last view */
  config: CompareConfig
  openedAt: number
  summary: string
}

export const SIDES: readonly SideId[] = ['A', 'B']
export const sideKey = (side: SideId): 'a' | 'b' => (side === 'A' ? 'a' : 'b')
export const otherSide = (side: SideId): SideId => (side === 'A' ? 'B' : 'A')
