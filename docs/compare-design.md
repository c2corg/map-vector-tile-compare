# map-vector-tile-compare — Functional design

Status: final draft for implementation · 2026-12-23
Repo: `github.com/c2corg/map-vector-tile-compare` (local: `c2c/map-vector-tile-compare`)
Deployed: `https://c2corg.github.io/map-vector-tile-compare/`
License: **MIT**

The tool evolves the cartes.app tilemaker comparison page. It is not a new design. The
baseline is in the repo under `legacy/` (`index.html`, `fetch-prod-style.mjs`,
`cartes-app-outdoors.style.json`, `README.fr.md`, `serve.sh`), and the git history of
`codeberg.org/cartes/serveur` is kept. Port the code from those files; do not rewrite it.

---

## 0. State of the repositories (done before this design)

| Repo | State |
|---|---|
| `map-vector-tile-compare` (branch `main`, not pushed) | `13d0cc9` and `9a623cc`: the two original commits, replayed with authorship kept and paths moved to the root. `7a4deec`: the files moved to `legacy/`, plus the compare section of the old README (`legacy/README.fr.md`) and the old `serve.sh`. |
| `map-vector-tile-compare` (orphan branch `demo-data`, not pushed) | `eb4e964`: `base.pmtiles` and `after.pmtiles` (Chamonix, about 7 MB each, MVT, before/after cartes/serveur#172), `demo.json` (demo preset), and a `README.md` with provenance and the ODbL attribution. No shared history with `main`. Served by Pages under `demo/` (§11). |
| `cartes-app-serveur` (branch `minz-topo`, rewritten **locally only**) | The two compare-page commits are removed. The via-ferrata lua commit is kept (`69ef5bb`). A new commit `82553c1` reduces `tilemaker/test/serve.sh` to serving `/tmp/tm-test` with CORS + Range, and the README now points to the new tool. Backup of the old head: branch `minz-topo-before-split` (`782867b`). `origin/minz-topo` still has `a86cfe5`: pushing needs `--force-with-lease`, and that is the user's call. |

The implementer works only in `map-vector-tile-compare` and deletes `legacy/` at the end of
M1, once everything in it has been ported. The examples go to `public/examples/` and the
script to `tools/`.

---

## 1. Goals, non-goals, personas

**Goal.** Compare two vector-tile sets and/or two styles side by side, in a static web app
that anyone can open from a link. No server and no uploads.

**Non-goals.** Raster comparison (it may work by accident, but it is not supported). Editing
styles (use Maputnik). Tile generation. Tile-by-tile binary diffs (use `size.py` /
`pmtiles verify`). Mobile layout. Accounts or a backend.

| Persona | Typical session | Needs most |
|---|---|---|
| **Tile-schema developer** (e.g. tilemaker/planetiler lua or config) | `base.pmtiles` and `after.pmtiles` built locally, picked from disk or served on `localhost:8090` | generic debug style, layer panel, inspector (`mz`, `rank`, `class`), diff "B only / A only", zoom shortcuts |
| **Style author** | the same tiles on both sides, style v1 vs v2 (URL or local file), or the prod style on old vs new tiles | per-side style, "which source is replaced", clear errors about glyphs/sprite/validation, swipe and blink |
| **OSM data person** | prod tiles vs a fresh rebuild, or two providers (OpenMapTiles vs Shortbread are not comparable, see §8) | shareable link, inspector to check tags, diff on points/lines |

### User stories (acceptance criteria are in §12)

- US1: As a schema dev, I pick two `.pmtiles` files from disk and see them in swipe mode with
  the generic style, in under 3 clicks, with no server.
- US2: As a schema dev, I type `http://localhost:8090/base.pmtiles` for A and `…/after.pmtiles`
  for B, and I get a clear message if Range, CORS, mixed content or Local Network Access
  blocks the fetch.
- US3: As a style author, I load `style.json` from a URL for A and a local file for B, choose
  which of its sources the tiles replace, or keep the style as is.
- US4: As anyone, I copy a link that reproduces both sides (URL sources only) and the view.
- US5: As anyone, I reopen yesterday's comparison in one click (recent list), or a named
  preset. Local files are asked again, or re-permitted in one click on Chromium.
- US6: I click a feature and see all its properties. Optionally, I see the matching feature
  on the other side with the differences highlighted.
- US7: I highlight the features that exist on only one side in the current view, knowing the
  limits of the matching.
- US8: I swap A and B, and switch between swipe, side-by-side and blink, without losing the
  view.

---

## 2. Key decisions

| # | Decision | Reason |
|---|---|---|
| D1 | **Vite + TypeScript**, vanilla DOM, no UI framework | maplibre-gl v6 is **ESM-only** (the v4 UMD `<script>` used by the legacy page no longer exists), and MLT needs v6. Vite gives us npm pinning, tests and a static `dist/` for Pages. A framework is not worth it for about 6 panels, and vanilla TS keeps the legacy functions portable almost line for line. |
| D2 | `maplibre-gl` pinned to an exact version, **≥ 7 days old** at implementation (today: `6.22.0`; `6.23.x` is too recent). Upgrades go through Dependabot. | Supply-chain rule. v6 parses `encoding: "mlt"` (it depends on `@maplibre/mlt`) and is ≥ cartes.app's 6.21, so the prod-style sanitizing step mostly goes away. |
| D3 | Keep **`@maplibre/maplibre-gl-compare`** (0.5.0, peer `maplibre-gl >=1.14`) for swipe. Use its own dependency **`@mapbox/mapbox-gl-sync-move`** for side-by-side and blink. | No reinvention. The plugin is the legacy UX and works with v6 (to verify in M1, see risk R1). Fallback if it breaks: our own CSS `clip` swipe, about 80 lines. |
| D4 | `pmtiles` 4.x (`4.5.0`). Its `FileSource` handles local files, and `PMTiles.getHeader().tileType === TileType.Mlt (6)` sets `encoding: 'mlt'` automatically. | Local files with no upload; MLT detected automatically. |
| D5 | Persistence: **localStorage** for small UI preferences (language, last view, panel state). **IndexedDB** (`idb-keyval`, about 1 KB, no dependencies) for recents and presets, because `FileSystemFileHandle` can only be structured-cloned into IDB. | localStorage cannot store file handles. One tiny, well-known library instead of our own IDB wrapper. |
| D6 | The share URL holds the config as **readable hash params**, not base64. The legacy `#z/lat/lon` is still accepted. | Users can read and edit what they share. The hash never reaches a server log, and the length stays reasonable for 2 sides (< 1.5 KB). |
| D7 | **i18n: a small in-house dictionary** (`t(key, vars)`), `en` (default) and `fr` (from the legacy strings), chosen from `?lang=`, then localStorage, then `navigator.language` | About 120 strings: a library is overkill. |
| D8 | Inspector and diff build their HTML with **DOM nodes and `textContent` only** | The legacy `popupHtmlFor` puts tile property values into `innerHTML`, which is an XSS hole once tiles come from any URL. |
| D9 | **Diff stays WYSIWYG** (`queryRenderedFeatures` on the visible view), as in the legacy page. A source-data mode is left as an open question. | It is what the user sees, and it does not depend on tile buffers or split geometries. The limits are stated in the UI. |
| D10 | Tests: **vitest** (pure modules) + **Playwright** (Chromium only, smoke + key flows) against `vite preview`, with **synthetic fixtures of a few KB, generated by a committed script and committed**. | Deterministic diff expectations, no external downloads, fast CI. |
| D11 | Deployment: GitHub Actions `actions/upload-pages-artifact` + `actions/deploy-pages` on `main`. Vite `base: './'`. | Standard flow. A relative base also works for forks and for `vite preview`. |
| D12 | Keep the legacy **top-bar + right-panel layout**. The new configuration goes into a **drawer that slides down under the bar, one column per side**. | The user asked for an incremental UI. |

Runtime dependencies (complete list): `maplibre-gl`, `pmtiles`,
`@maplibre/maplibre-gl-compare`, `@mapbox/mapbox-gl-sync-move`,
`@maplibre/maplibre-gl-style-spec` (validation and the property reference used for
sanitizing; already pulled in by maplibre, made explicit), `@mapbox/vector-tile` and `pbf`
(tile probe, §6.3; already pulled in by maplibre), `idb-keyval`.
Development dependencies: `typescript`, `vite`, `vitest`, `@playwright/test`, `eslint` +
`typescript-eslint`, `prettier`, `@maplibre/vt-pbf` and `@maplibre/geojson-vt` (fixture
script only).

---

## 3. UI layout (an extension of the current page)

Current page (screenshot): bar `#172 — avant (gauche) / après (droite) — zoom : [z10][z11][z12][z14] (z12.00) | style : [générique][cartes.app (prod)][local (fichier)…] | ☐ diff (ajouts seulement)`;
swipe maps; right panel "Couches (source-layer)"; status line at the bottom.

New layout. Additions are marked with `*`.

```
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│ map-vector-tile-compare ▾*│ [A: base.pmtiles · generic ⚙]* ⇄* [B: after.pmtiles · generic ⚙]*│
│ zoom: [z10][z11][z12][z14] (z12.00) │ mode*: (•)swipe ( )side-by-side ( )blink │           │
│ ☐ diff [B only ▾]* (3 features)   │ [🔗 share]* [★ presets & recent ▾]*  [fr|en]*         │
├────────────────────────────────────────────────────────────────────────────────────────────┤
│ * CONFIG DRAWER (opened by ⚙ or the A/B chip; Esc closes it)                                │
│ ┌── Side A ───────────────────────────┐ ┌── Side B ───────────────────────────┐ [⇄ swap]   │
│ │ Tiles  (•)URL ( )file ( )none       │ │ Tiles  ( )URL (•)file ( )none       │ [⧉ B=A]    │
│ │  [http://localhost:8090/base.pmtiles]│ │  [Choose file…] after.pmtiles 6.9MB │           │
│ │  detected: PMTiles · MVT · z0–14    │ │  detected: PMTiles · MLT · z0–14    │           │
│ │ Style  (•)generic ( )URL ( )file    │ │ Style  ( )generic ( )URL (•)file    │           │
│ │        ( )example: [cartes.app ▾]   │ │        camptopo-base.json           │           │
│ │ Replace source: [auto: openmaptiles▾]│ │ Replace source: [none (as is) ▾]    │           │
│ │ ⚠ glyphs relative → fallback used   │ │                                     │           │
│ │                            [Apply A]│ │                            [Apply B]│           │
│ └─────────────────────────────────────┘ └─────────────────────────────────────┘           │
├───────────────────────────────────────────────────────────────┬────────────────────────────┤
│                         │                                     │ Layers (source-layer)      │
│      map A              ┃          map B                      │ [all][none]* filter[____]* │
│      (left)        ◀swipe▶         (right)                    │ ☑ aerodrome_label          │
│                         │                                     │ ☑ boundary                 │
│   [A · base.pmtiles]*   │            [B · after.pmtiles]*     │ ☑ mountain        B only*  │
│                         │                                     │ ☑ poi                      │
├───────────────────────────────────────────────────────────────┴────────────────────────────┤
│ status: ready · A: 17 layers · B: 18 layers   ⚠2* (click: message log)                      │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

- The title becomes the app name. The open preset's name is shown next to it (it replaces the
  hard-coded `#172`). `▾` opens About/help and the GitHub link.
- "avant (gauche) / après (droite)" becomes the two **side chips** `A: <tiles label> · <style
  label>`. Clicking a chip opens the drawer on that side. The corner labels on each map
  repeat A/B, which matters in swipe and blink.
- The global style buttons move into the drawer, per side. The legacy "générique / cartes.app
  (prod) / local (fichier)…" become `generic / example: cartes.app outdoors / file`, plus
  `URL`.
- The legacy diff checkbox is kept and gets a direction menu: `B only` (legacy "ajouts
  seulement", the default), `A only`, `both`.
- The bar may wrap onto two rows. The map area starts below the measured bar height (the
  legacy page hard-coded `top: 34px`).
- Side-by-side: the two maps 50/50 with a 1 px separator, synchronised moves, and a ghost
  cursor (a small cross) on the other map. Blink: maps stacked. The `Space` key or a
  `[blink ⟳ 0.8 s]` toggle switches the visible side, and the visible side is shown in large
  type in the corner.

### Keyboard and accessibility (basics)

`1`–`4` = zoom shortcuts · `S` swipe / `D` side-by-side / `B` blink · `Space` = toggle (in blink
mode) · `X` = swap A/B · `I` = toggle diff · `Esc` = close drawer or popup · `?` = shortcut help.
Shortcuts are off while an input has focus. Every control is a real `<button>`,
`<input>` or `<label>`. The drawer is a `role="dialog"` that is not modal (focus moves into
it, `Esc` returns focus to the chip). The status line is `aria-live="polite"`. Colours: the
diff highlight is magenta `#ff00aa` for "B only" and cyan `#00b3ff` for "A only", with
different shapes (ring vs dashed ring) so that colour is not the only cue.

---

## 4. Settings model (TypeScript)

```ts
type SideId = 'A' | 'B'

/** Where the tiles come from. `none` = use the style's own sources unchanged. */
type TileSourceConfig =
  | { kind: 'none' }
  | { kind: 'url'; url: string; format?: TileUrlFormat; encoding?: 'mvt' | 'mlt' } // format/encoding: auto-detected, overridable
  | { kind: 'file'; file: LocalFileRef }

type TileUrlFormat =
  | 'pmtiles'   // *.pmtiles or pmtiles:// prefix -> pmtiles protocol, Range required
  | 'tilejson'  // URL returns TileJSON (has tiles[], vector_layers, minzoom/maxzoom)
  | 'xyz'       // template with {z}/{x}/{y} (.pbf/.mvt/.mlt or none); vector_layers unknown -> probe (§6.3)

/** Reference to a file on the user's disk. Never serialised into a URL. */
interface LocalFileRef {
  name: string
  size: number
  lastModified: number
  handleKey?: string // IDB key of a FileSystemFileHandle (Chromium File System Access API only)
}

type StyleConfig =
  | { kind: 'generic'; options?: GenericStyleOptions }  // built from vector_layers (legacy buildGenericStyle)
  | { kind: 'url'; url: string }
  | { kind: 'file'; file: LocalFileRef }
  | { kind: 'example'; id: string }                     // bundled in public/examples/, e.g. 'cartes-app-outdoors'

interface GenericStyleOptions {
  labels: boolean          // default true (legacy behaviour: point + line labels on `name`)
  labelField: string       // default 'name'
  background: string       // default '#f7f6f1'
}

/** Which source of the style is replaced by the side's tiles. */
type SourceReplacement =
  | { mode: 'auto' }                    // legacy: 'openmaptiles' if vector, else the first vector source
  | { mode: 'source'; sourceId: string }
  | { mode: 'none' }                    // style used as is (tiles config ignored; drawer greys it out)

interface SideConfig {
  tiles: TileSourceConfig
  style: StyleConfig
  replace: SourceReplacement            // ignored when style.kind === 'generic' (the generic style has a single source)
  label?: string                        // user label for the chip; default derived from file/URL basename
}

type CompareMode = 'swipe' | 'side-by-side' | 'blink'
type DiffDirection = 'b-only' | 'a-only' | 'both'

interface ViewState { zoom: number; lat: number; lng: number; bearing?: number; pitch?: number }

interface CompareConfig {
  v: 1                                  // schema version for persisted/shared configs
  a: SideConfig
  b: SideConfig
  mode: CompareMode
  diff: { enabled: boolean; direction: DiffDirection; polygons: boolean }
  hiddenSourceLayers: string[]
  view?: ViewState
}

interface Preset {
  id: string                            // crypto.randomUUID()
  name: string
  config: CompareConfig
  createdAt: number
  updatedAt: number
}

interface RecentEntry {
  key: string                           // stable hash of config without view (dedupe)
  config: CompareConfig                 // includes last view
  openedAt: number
  summary: string                       // "base.pmtiles · generic ⇄ after.pmtiles · cartes.app"
}
```

Validation: `parseCompareConfig(unknown): CompareConfig | Error` is the only place that turns
untrusted input (URL hash, IDB from an older version, JSON import) into a config. It checks
types, drops unknown fields, caps strings at 2,048 characters and allows only
`http(s):`/`pmtiles:` URL schemes.

---

## 5. Persistence

| What | Where | Key | Notes |
|---|---|---|---|
| UI prefs: language, panel width, drawer open, blink interval | localStorage | `mvtc:prefs` | JSON, small |
| Last config + view (session restore) | IDB | `mvtc:last` | written on Apply and on `moveend` (debounced 1 s) |
| Recent list | IDB | `mvtc:recent` | the last **10**, deduped by `key`, most recent first; written after **both sides loaded successfully** (not on errors) |
| Presets | IDB | `mvtc:presets` | unlimited, named; Save / Rename / Delete / Export JSON / Import JSON |
| File handles | IDB | `mvtc:fh:<uuid>` | `FileSystemFileHandle` (structured clone; Chromium only). Garbage-collected when no recent or preset refers to them. |
| Trusted hosts (share links, §10) | localStorage | `mvtc:trustedHosts` | origins the user accepted once |

If IDB is unavailable (some private modes), recents and presets are kept in memory only and a
one-time notice says so. Export/Import JSON still works.

### Local files (the hard part)

- **Picking.** Use `window.showOpenFilePicker` when it exists (Chromium). It returns a handle,
  which we store. Otherwise use a hidden `<input type=file>` (Firefox, Safari). Drag and drop
  onto a side column is also accepted, using `DataTransferItem.getAsFileSystemHandle()` when
  available.
- **Re-opening** a recent or preset that has a `file` ref:
  1. Handle stored: call `handle.queryPermission({mode:'read'})`. If it returns `granted`,
     load. If it returns `prompt`, call `requestPermission()`. The click on the preset or
     recent entry counts as the required user gesture, so the whole flow takes **one click**.
     Denied, or the file is gone (`NotFoundError`): go to 2.
  2. No handle (other browsers) or failure: the side shows a placeholder card *"Pick
     `after.pmtiles` again (6.9 MB, modified 23 Dec 13:33)"* with a `Choose file…` button.
     After picking, compare name, size and `lastModified`. If they differ, warn "different
     file than saved (size differs)" but load it anyway.
  3. The other side loads at once. It does not wait for the file.
- **PMTiles key collision.** `FileSource.getKey()` returns `file.name`. A and B are often
  both named `base.pmtiles` from different folders, and the protocol cache would mix them up.
  So we wrap the file in `class SideFileSource implements Source { getKey() { return
  \`file-${side}-${nonce}/${file.name}\` } }` and register it with `protocol.add(new
  PMTiles(src))`. The style source URL becomes `pmtiles://file-A-<nonce>/base.pmtiles`.
- **Local style files** are read with `file.text()`. Their contents (≤ 5 MB) are **stored in
  IDB with the preset**, so a preset still works when the handle is lost. The handle is still
  kept so that "Reload from disk" (the ⟳ button next to the file name) can pick up edits.
  This matters to the style author, who edits the file and reloads it.

---

## 6. Loading pipeline (per side)

`applySide(side: SideId, cfg: SideConfig): Promise<SideLoadResult>`. It replaces the legacy
`switchStyle(mode)`, which applied one mode to both sides at once. Each side is now
independent. `applyBoth()` = `Promise.allSettled` over A and B, then the panel, diff and
persistence.

```
resolveTiles(cfg.tiles)  -> TileSourceInfo { sourceSpec, vectorLayers?, encoding, bounds?, minzoom, maxzoom, label }
resolveStyle(cfg.style, tilesInfo) -> StyleSpecification (raw)
prepareStyle(raw, ctx)   -> { style, warnings[] }   // sanitize, fix assets, strip unknown protocols
swapVectorSource(style, tilesInfo.sourceSpec, cfg.replace)  (skipped for generic / replace=none)
map.setStyle(style, { diff: false }); await 'idle' or first 'styledata'+'sourcedata'; keep center/zoom
```

### 6.1 Tile sources

| Input | Detection | Source spec | `vectorLayers` from |
|---|---|---|---|
| `….pmtiles` URL or `pmtiles://…` | suffix or prefix | `{type:'vector', url:'pmtiles://<url>', encoding}` | `PMTiles.getMetadata().vector_layers`; encoding from `getHeader().tileType` (6 = MLT) |
| local `.pmtiles` | file | `url:'pmtiles://file-A-…/<name>'` | same, through `SideFileSource` |
| URL with `{z}` `{x}` `{y}` | regex | `{type:'vector', tiles:[url], minzoom, maxzoom, encoding}`, where encoding = `mlt` if the URL contains `.mlt` or the user picks it | **tile probe** (§6.3) |
| any other URL | fetch, parse as JSON, needs `tiles[]` | `{type:'vector', url}` (maplibre reads the TileJSON) | `tilejson.vector_layers`, otherwise probe |
| local folder of z/x/y tiles, `.mbtiles` | — | **not supported** (open question Q4) | — |

`loadVectorLayers` (legacy name kept) returns `{ layers, origin: 'metadata' | 'tilejson' |
'probe' | 'fallback' }`. The **fallback** is the legacy `FALLBACK_VECTOR_LAYERS` (the
OpenMapTiles layer list), renamed `OPENMAPTILES_LAYERS` and used only if the probe finds
nothing. The panel says which origin was used ("layers guessed from one tile at z12").

### 6.2 Styles

- **generic**: the legacy `buildGenericStyle(vectorLayers, sourceSpec, options)`, unchanged
  except for its signature: it takes a source spec instead of a pmtiles URL, and
  `labelField` and `background` come from the options. Glyphs:
  `https://orangemug.github.io/font-glyphs/glyphs/{fontstack}/{range}.pbf` with `Open Sans
  Regular` (already used and known to work; open question Q6: self-host a single font in
  `public/`).
- **url**: `fetch(url)` and parse the JSON. The style URL is the **base for resolving
  relative `glyphs`, `sprite` and source URLs** (see 6.4).
- **file**: `file.text()` and parse the JSON. There is no base URL (see 6.4).
- **example**: `public/examples/<id>.style.json` plus an `examples/index.json` entry `{ id,
  name, description, sourceToReplace }`. M1 ships `cartes-app-outdoors` (legacy snapshot,
  regenerated with `tools/fetch-prod-style.mjs`, see §11). The legacy `loadProdStyleBase`
  becomes `loadExampleStyle(id)` with the same cache.

### 6.3 Tile probe (when `vector_layers` is unknown)

Fetch **one** tile around the current centre, at `clamp(round(zoom), minzoom, maxzoom)`.
Decode MVT with `@mapbox/vector-tile` + `pbf`, or MLT with the `@maplibre/mlt` decoder that
maplibre already uses (to confirm in M2; otherwise MLT XYZ without TileJSON falls back to
`OPENMAPTILES_LAYERS` plus a warning). List the layer names, take field names from the first
50 features per layer, and set geometry types. Gzipped tiles: use `DecompressionStream`
when the first bytes are `1f 8b`. One probe per apply, and no automatic re-probe on move:
the panel offers a "Re-scan layers here" button.

### 6.4 `prepareStyle` (all user-supplied styles; the generic one skips it)

In order, and each step adds a user-visible warning:

1. **Validate** with `@maplibre/maplibre-gl-style-spec` `validateStyleMin`.
2. **Sanitize** (generalises the sanitizing in `fetch-prod-style.mjs`): remove
   paint/layout properties and expressions that the pinned style-spec does not know
   (`latest.paint_*` / `layout_*`), then validate again. If errors remain, the drawer shows
   the first 5 and a **"Load anyway (no validation)"** button (`setStyle(style,
   {validate:false})`).
3. **Assets** (generalises `fixRelativeAssets`; `isAbsoluteUrl` is kept):
   - URL style: resolve a relative `glyphs`/`sprite`/`sources.*.url`/`tiles` **against the
     style URL**. Watch out: `new URL()` percent-encodes `{fontstack}` and `{range}`. Swap
     the `{…}` tokens for sentinels before resolving and put them back afterwards (unit
     test).
   - File or example style with a relative `glyphs`: put the **fallback glyphs** in its
     place (same URL as the generic style). Reason, measured in the legacy page: a `glyphs`
     URL that cannot be reached silently blocks **all** rendering, not only the labels.
     Warning: "glyphs relative to the file cannot be resolved → fallback fonts (labels may
     look different)".
   - File style with a relative `sprite`: remove it. Warning: "icons missing".
   - A `sprite` array (`[{id,url}]`) is handled per entry.
4. **Unknown protocols**: sources whose `url`/`tiles` use a scheme other than
   `http(s)`/`pmtiles` (e.g. cartes.app `dem-shared://`, `dem-contour://`) are **removed
   together with the layers that use them**. Info: "2 sources skipped (custom protocols
   `dem-shared`, `dem-contour`); 5 layers hidden". Today maplibre fails on them silently and
   floods the console.
5. **Unreachable sources** at runtime: `map.on('error')` with `sourceId` is grouped by
   source and shown once per source and kind of error (§9).

### 6.5 `swapVectorSource(style, sourceSpec, replace)` (legacy name kept)

- `auto`: legacy rule (`openmaptiles` if it is vector, otherwise the first vector source).
  The drawer shows the result, e.g. `auto: openmaptiles`.
- `source`: replace exactly that source. If it is missing or not vector, the drawer shows an
  error and nothing is applied.
- `none`: style as is, and the tiles input is greyed out ("tiles ignored: style used as is").
  If tiles kind is `none`, `replace` is forced to `none`.
- The replacement deletes `url`, `tiles`, `encoding`, `minzoom`, `maxzoom`, `bounds` and
  `scheme` (legacy deleted only url/tiles/encoding/maxzoom), then spreads `sourceSpec`.
  `attribution` is kept from the tiles metadata when present.
- The drawer's **Replace source** dropdown lists the style's vector sources once the style
  is parsed, each with its current URL host.
- If the style has other vector sources, they stay as they are and load from their own URLs.
  The panel groups source-layers per source only when there is more than one (§7.1).

---

## 7. Map features

### 7.1 Layers panel (legacy `rebuildLayerPanel`)

Kept: one checkbox per `source-layer`, which toggles every style layer that uses it **on
both maps**. The panel is rebuilt after every apply.
New: an **"A only" / "B only" badge** when a source-layer exists on one side only (for
example `mountain` added by a schema change); `[all] [none]` buttons; a text filter;
Alt-click = solo; the hidden set is persisted in the config (`hiddenSourceLayers`). With
the generic style, a per-row count of rendered features in view, refreshed on `idle`
(cheap: one `queryRenderedFeatures` per idle, already needed by diff) is a nice-to-have in
M3.

### 7.2 Inspector (legacy `setupClickInspector`, `queryAround`, `popupHtmlFor`)

Kept: click → popup with each feature at that point (tolerance `CLICK_TOLERANCE_PX = 4`,
duplicates removed): source-layer, geometry type, sorted properties; hand cursor on hover.
Changed and new:
- `popupHtmlFor` becomes `popupContentFor(features): HTMLElement`, built with
  `textContent` (D8).
- Header line: `z12.34 · tile 12/2134/1467 · 45.9056, 6.8827` (copy button). Feature `id`
  shown when present.
- **Compare both sides** toggle (on by default in swipe and side-by-side): the same lngLat
  is queried on the **other** map too. The popup shows two columns A | B. Features are
  paired with `fingerprint` (§7.3). Properties that differ are highlighted, those missing on
  one side are struck through, and unpaired features are listed under "only in A / only in
  B". In swipe mode the other map is queried even where it is clipped:
  `queryRenderedFeatures` works on a clipped map because the canvas is still rendered.
- Long values are cut at 300 characters with a "more" toggle. Max 50 features per side.

### 7.3 Diff mode (legacy `ensureDiffLayers`, `fingerprint`, `recomputeDiff`, `setDiffEnabled`)

**What is compared:** the features **rendered** in the current view (`queryRenderedFeatures`
over the whole canvas), on source-layers that are not hidden in the panel, ignoring the
background and the diff's own layers. So the result depends on each side's style: a feature
that is in the tiles but filtered out by the style (minzoom, filter) does not count. That is
intended ("what does the user see differently"), and it is said in the help text.

**Matching key** (`fingerprint`, legacy rules, generalised):
1. `id:<sourceLayer>:<value>` where value = first non-empty among the feature properties
   listed in `idFields` (default `['osm_id', 'id']`, editable in the diff menu), then the
   tile `feature.id`.
2. Otherwise `k:<sourceLayer>:<name>:<class>:<first coordinate rounded to 1e-5°>`.
   `name`/`class` are configurable as `keyFields`, default `['name', 'class']`.

**Directions:** `b-only` = features in B with no key in A, highlighted on B (legacy
behaviour). `a-only` = the reverse, highlighted on A. `both`.
**Geometries:** points and lines by default (legacy). `polygons: true` adds polygons, drawn
as their outline. The polygon key uses the first vertex, so it is noisy across tile
boundaries; the option label says so.
**Count**: "3 only in B, 1 only in A (current view, points/lines)" next to the checkbox. The
legacy string "élément(s) ajouté(s)" is kept in `fr`.
**Limitations shown in the help:** a moved feature or a changed matching attribute shows as
remove + add. Features clipped at tile edges can produce duplicates with different first
coordinates (key 2 only). Labels dropped by collision detection on one side are "missing"
on that side. Comparing different schemas is meaningless.
**Performance:** recompute on `moveend` + `idle`, debounced 300 ms, only when diff is on.
Hard cap: **20,000 features per side**; above it, show "too many features: zoom in" and skip.
Splitting Multi* geometries for the highlight is kept from the legacy code. The highlight
lives in a geojson source `diff-highlight` per map, re-added after every `setStyle`
(legacy `ensureDiffLayers` already guards this, called per map).

### 7.4 Compare modes

`CompareController` with `setMode(mode)`, `swap()` and `destroy()`. It owns the
`maplibregl.Compare` instance, or the sync-move cleanup function.
- **swipe**: `new Compare(mapA, mapB, '#map-wrap', {})`, created only after both maps have
  loaded, as in the legacy code (the plugin computes its clip once). It is re-created on
  container resize (`ResizeObserver`) and on swap. The slider position is kept
  (`compare.currentPosition`, restored via `setSlider`).
- **side-by-side**: CSS on the containers (`left:0;width:50%` / `left:50%;width:50%`),
  `map.resize()`, `syncMove(mapA, mapB)`, ghost cursor.
- **blink**: both containers full size, synced; B hidden via `visibility:hidden` (not
  `display:none`, so it keeps rendering and inspecting B stays possible); toggle with the
  key or a timer.

**Swap A/B** swaps the `SideConfig`s and the map instances' roles **without reloading**
(swap the container elements' order or classes, then re-create the controller). Chips, URL
and diff direction labels are updated. The view does not change.
**"B = A"** copies A's config to B (a quick start for "same tiles, other style").

### 7.5 View, zoom and hash (legacy `parseHash`, `setupZoomAndHashSync`)

Kept: live zoom label; zoom buttons z10, z11, z12, z14 (configurable list in prefs); hash
updated on `moveend`.
Initial view, in priority order: hash `map=` (or legacy `#z/lat/lon`) → last saved view in
the config → **fit to the bounds** of side A's tiles (pmtiles header bounds or TileJSON
`bounds`) → world z1. The hard-coded Chamonix centre (6.88, 45.93) is dropped; it survives
only in the cartes.app example preset.
Synchronised views are always on (both modes use the same camera). There is no "unsync"
option in v1.

---

## 8. Share URL (hash)

```
#map=12.00/45.93000/6.88000
 &mode=swipe
 &a=https://example.org/base.pmtiles
 &a.style=generic
 &b=https://example.org/after.pmtiles
 &b.style=https://example.org/style.json
 &b.replace=openmaptiles          (auto when omitted | none | <sourceId>)
 &diff=b-only                     (omitted = off)
 &hide=housenumber,building
 &lang=fr                         (optional)
```

- `a.style`/`b.style`: `generic` (default) | `example:<id>` | an absolute URL. `a`/`b`
  missing or `none` = no tiles (style as is). Optional `a.format=xyz|tilejson|pmtiles` and
  `a.enc=mlt` when detection must be overridden.
- Encoded with `URLSearchParams` (it handles `&`, `#` and `{}` in URLs). `{z}/{x}/{y}` stays
  readable thanks to `encodeURIComponent` exceptions (open question Q8: nice to have, not
  required).
- **Local files are never encoded.** If a side uses a file, Share opens a small dialog:
  "Side B uses a local file (after.pmtiles). The link will open with side B empty, asking to
  pick the file. [Copy anyway] [Cancel]". The hash then carries `b=file:after.pmtiles` (name
  only, as a hint). The receiver sees the "pick again" placeholder (§5).
- Legacy compatibility (cheap, worth it for old cartes.app links): `#12/45.9/6.8` → `map=`;
  `?pmtilesBaseUrl=` → `a`, `?pmtilesAfterUrl=` → `b`, `?style=prod` →
  `a.style=b.style=example:cartes-app-outdoors`, `?lon&lat&z`.
- The **Share** button copies `location.href` with the full config and shows "Link copied".
  During normal use the hash holds `map=` always and the config only after Apply, so typing
  in the drawer does not rewrite the URL. `replaceState`, never `pushState` (the legacy page
  already did this), so the back button is not flooded.

---

## 9. Errors and user-facing messages

The status line (legacy `log`) becomes `status.ts` with
`log(level: 'info'|'warn'|'error', msg, {side?, detail?})`. The line shows the last message
and a ⚠N counter. A click opens a log panel (last 100 entries, copy button). The drawer
shows the errors of each side inline, next to the field that caused them. Every message has
an `en` and an `fr` string.

| Situation | Detection | Message (en) and action |
|---|---|---|
| **No Range support** on a pmtiles URL | pmtiles throws "Wrong number of bytes" / response 200 with a full body / `content-length` ≠ requested | "Server ignores HTTP Range requests, required for PMTiles. Use `npx http-server --cors` (see README), or pick the file from disk." |
| **CORS** | `fetch` rejects with `TypeError` and no status; a probe `fetch(url, {mode:'no-cors'})` that succeeds (opaque) suggests CORS | "Blocked by CORS: the server must send `Access-Control-Allow-Origin` (and expose `Content-Range`/`ETag` for PMTiles)." + server snippets in the README (http-server `--cors`, nginx, S3/R2 CORS JSON). |
| **Mixed content** (`http://` non-loopback from the https page) | URL check **before** fetching: `location.protocol==='https:'` and the target is `http:` and not loopback | "Browsers block http:// content on an https page. Serve it over https, use the file picker, or run the tool locally (`npx map-vector-tile-compare` is Q2 / `npm run dev`)." Nothing is fetched. |
| **http://localhost from the Pages site** | URL check: loopback host | See the browser matrix below. **Safari**: blocked as mixed content, show the message at once. **Chrome ≥ 142 (Local Network Access)**: a permission prompt appears. Info before fetching: "Your browser may ask to allow access to apps on this device: accept it to read localhost." If denied: "Local network access denied: re-allow it in site settings (padlock icon)". **Firefox**: allowed. |
| Private-network IP (`192.168.x`, `10.x`) over http | URL check | Mixed content: blocked everywhere except Chrome after the LNA `local-network` permission. Same message as mixed content, plus the LNA note for Chrome. |
| HTTP 404/403/5xx | status | "HTTP 404 for <short URL>" |
| Not a PMTiles file / bad magic | pmtiles error | "Not a PMTiles v3 archive (v2 is not supported: convert it with `pmtiles convert`)." |
| Raster tiles (tileType png/jpg/webp/avif) | header | "Raster tiles are not supported (this tool compares vector tiles)." |
| MLT tiles on a browser without support | maplibre error | "Could not decode MLT tiles: <detail>" |
| Style JSON invalid / not a style | parse/validate | inline: "Invalid style: <first 5 errors>" + [Load anyway] |
| Style newer than maplibre | sanitize | warn: "Removed 3 properties unknown to MapLibre <version>: fill-extrusion-rounded-corner-distance, …" |
| Relative glyphs/sprite (file or example) | §6.4 | warn as described in §6.4 |
| Custom protocols in a style | §6.4 | info as described in §6.4 |
| No vector source to replace | swap | inline: "This style has no vector source; choose 'none (as is)'" |
| Glyph/sprite/source fetch errors at runtime | `map.on('error')` | grouped: "[B] glyphs: 12 failed requests (HTTP 404) — labels missing" |
| Diff too big | cap | "Diff skipped: 34,512 features in view (limit 20,000): zoom in" |
| IDB unavailable | open failure | "Presets and recent can't be saved in this browser mode (kept until you close the tab)." |
| WebGL unavailable | maplibre | full-page message |

**Browser matrix for http://localhost from `https://c2corg.github.io`** (to re-check in M2;
put it in the README):

| Browser | Mixed content for `http://localhost` / `127.0.0.1` | Local Network Access | Net result |
|---|---|---|---|
| Chrome/Edge ≥ 142 | allowed (loopback is "potentially trustworthy") | **permission prompt** (`loopback-network` permission since 145) | works after "Allow" |
| Firefox ≥ 84 | allowed (localhost and 127.0.0.1) | none | works (CORS still required) |
| Safari 18/26 | **blocked** (WebKit bugs 171934, 279249: no exemption for loopback, no upgrade) | — | **does not work**: use the file picker, or run the tool locally on http://localhost (same origin type, no mixed content) |

CORS is required in every case: Pages and `localhost:8090` are different origins.
`http-server --cors` sends `Access-Control-Allow-Origin: *`, and that is enough (pmtiles
reads `Content-Range` only when it is exposed; it can work without it). The README gives the
cartes.app recipe (`tilemaker/test/serve.sh`).

---

## 10. Security

- **No upload**: files are read in the browser (`File`, `FileSource` reads slices). The
  README and the About box say so.
- **XSS**: all text that comes from tiles, styles or the URL goes through `textContent`, or
  attributes set through properties. `innerHTML` is never used with data (eslint rule
  `no-restricted-properties` on `innerHTML`/`outerHTML`/`insertAdjacentHTML`, with an
  allowlist for static templates). Style `attribution` strings are HTML by spec: maplibre's
  AttributionControl renders them as HTML. For untrusted styles we set
  `attributionControl: { customAttribution }` and **strip tags** from the sources'
  `attribution` (keep the text and plain `<a href="https://…">` links), done in
  `prepareStyle`.
- **Untrusted style.json / shared links**: a style can make the visitor's browser request any
  URL (tracking pixels via sprite/glyphs, CSRF-style GETs to the local network). Mitigation:
  when the page **opens from a share link** that points at hosts not in `trustedHosts`, a
  banner lists the hosts ("This link loads data from: example.org, localhost:8090") with
  [Load] / [Cancel]. Load adds them to `trustedHosts`. Configs typed by the user are not
  asked about. Chrome's LNA prompt is a second line of defence for loopback and LAN.
- **CSP** (meta tag, since Pages cannot set headers): `default-src 'self'; script-src 'self';
  worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src * data: blob:;
  connect-src *; font-src 'self'`. `connect-src *` is unavoidable, because users point at
  any host. Check maplibre v6 worker loading under this CSP (Vite worker URL vs blob) in M1.
- **Input limits**: style ≤ 20 MB, local style stored in IDB ≤ 5 MB, URLs ≤ 2,048
  characters, config validation in §4.
- No analytics, no third-party scripts at runtime. Glyphs come from orangemug's GitHub Pages
  by default (Q6).

---

## 11. Repository structure, build and CI/CD

```
map-vector-tile-compare/
├─ index.html                     # shell: bar, drawer, #map-wrap, #layers-panel, #status (legacy ids kept)
├─ src/
│  ├─ main.ts                     # bootstrap (legacy run()): read hash/IDB → applyBoth → controllers
│  ├─ config/
│  │  ├─ types.ts                 # §4
│  │  ├─ parse.ts                 # parseCompareConfig (untrusted → config)
│  │  └─ url-state.ts             # parseHash (legacy+new), toHash, legacy query migration
│  ├─ sources/
│  │  ├─ resolve-tiles.ts         # detection, TileSourceInfo
│  │  ├─ pmtiles.ts               # protocol singleton, SideFileSource, header/metadata
│  │  ├─ probe.ts                 # tile probe (§6.3)
│  │  └─ vector-layers.ts         # loadVectorLayers, OPENMAPTILES_LAYERS
│  ├─ style/
│  │  ├─ generic.ts               # buildGenericStyle, hashColor, isPoint/isLine/isPolygon (legacy)
│  │  ├─ prepare.ts               # validate, sanitize, fixRelativeAssets, resolveRelative, stripCustomProtocols
│  │  ├─ swap.ts                  # swapVectorSource, listVectorSources
│  │  └─ examples.ts              # loadExampleStyle, examples registry
│  ├─ map/
│  │  ├─ side.ts                  # applySide, SideState (map instance, info, warnings)
│  │  ├─ compare-controller.ts    # swipe / side-by-side / blink, swap
│  │  ├─ inspector.ts             # setupClickInspector, queryAround, popupContentFor
│  │  ├─ diff.ts                  # fingerprint, computeDiff (pure) + ensureDiffLayers/recomputeDiff/setDiffEnabled
│  │  └─ view.ts                  # setupZoomAndHashSync, zoom buttons, initial view
│  ├─ ui/
│  │  ├─ bar.ts  drawer.ts  layers-panel.ts (rebuildLayerPanel)  presets-menu.ts  share.ts  status.ts  shortcuts.ts  dom.ts (h() helper, textContent-only)
│  ├─ persist/
│  │  ├─ store.ts                 # idb-keyval wrappers, recent/presets/last, prefs (localStorage)
│  │  └─ files.ts                 # pick, re-permission, handle GC
│  └─ i18n/  index.ts  en.ts  fr.ts
├─ public/
│  └─ examples/ index.json  cartes-app-outdoors.style.json
├─ tools/
│  ├─ fetch-prod-style.mjs        # ported from legacy (playwright devDep; target maplibre version from package.json)
│  ├─ make-fixtures.ts            # generates tests/fixtures/*
│  └─ serve-pmtiles.sh            # generic legacy/serve.sh: `serve-pmtiles.sh <dir> [port]` (http-server --cors -c-1)
├─ tests/
│  ├─ unit/*.test.ts              # vitest
│  ├─ e2e/*.spec.ts               # playwright
│  └─ fixtures/ a.pmtiles b.pmtiles  a-mlt.pmtiles (if encoder available)  xyz/{z}/{x}/{y}.pbf  tilejson.json  style-relative-glyphs.json  style-custom-protocol.json
├─ .github/workflows/ ci.yml  pages.yml   .github/dependabot.yml
├─ README.md  README.fr.md (short)  LICENSE (MIT)  AGENTS.md  CONTRIBUTING.md (short)
├─ mise.toml                      # node LTS pinned
├─ package.json  package-lock.json  tsconfig.json  vite.config.ts  playwright.config.ts  eslint.config.js  .prettierrc  .gitignore
```

- **`fetch-prod-style.mjs`**: still produces the cartes.app snapshot, now in
  `public/examples/`. Its `PINNED_MAPLIBRE_GL` reads `package.json` instead of a literal.
  The sanitizing in the script stays, but the app's `prepareStyle` now covers the same need.
- **Vite**: `base: './'`, `build.target: 'es2022'`. maplibre v6 worker set-up as its docs
  describe for bundlers (check `setWorkerUrl` / `?url` import).
- **ci.yml** (PRs and `main`): `npm ci` → `npm run lint` (eslint + `prettier --check` +
  `tsc --noEmit`) → `npm test` (vitest) → `npm run build` → `npx playwright install --with-deps
  chromium` → `npm run e2e` (against `vite preview`, served by Playwright `webServer`).
  Upload `playwright-report/` and `test-results/` as artifacts when it fails.
- **pages.yml** (`push` to `main` + `workflow_dispatch`; a push to `demo-data` alone does not
  trigger it, because that branch has no workflow file: after refreshing the demo data, run
  pages.yml by hand with `gh workflow run pages.yml`): permissions `pages:
  write, id-token: write`; checkout `main`; build; **checkout the orphan branch `demo-data`
  (`actions/checkout` with `ref: demo-data`, `path: demo-data`, `lfs: false`) and copy
  `*.pmtiles`, `demo.json` and `README.md` into `dist/demo/`** (skipped if the branch does
  not exist, so forks still deploy) → `actions/upload-pages-artifact@v3` (dist) →
  `actions/deploy-pages@v4`; `concurrency: pages`. It does not wait for ci.yml (branch
  protection does that). The repo setting "Pages source: GitHub Actions" is a manual step
  for the user (Q1).
- **dependabot**: npm weekly (grouped) + github-actions monthly.
- README: purpose, a **GIF plan** (1. pick two files → swipe; 2. diff B only + inspector A|B;
  3. presets menu; recorded with Playwright `video` on the fixtures + a real Chamonix pair
  done by hand, stored in `docs/media/`, each < 2 MB), quick start, "serving your tiles" (CORS
  + Range snippets, browser matrix), URL format, limitations, development, license and the
  credit "originally built for cartes.app".

---

## 12. Milestones and acceptance criteria

### Demo data (applies to M1)
"Open the demo" (start screen + the `▾` menu) fetches `./demo/demo.json`, a `CompareConfig`
plus `name` and `attribution`. It runs it through `parseCompareConfig` and applies it.
Relative URLs in it resolve against `demo.json`'s own URL. Its `attribution` is added as
maplibre `customAttribution`. That attribution is mandatory (ODbL): OpenStreetMap
contributors. If `demo/demo.json` returns 404 (local dev, forks), the button is hidden.
Local dev: `npm run demo:fetch` = `git worktree add` or `git show demo-data:<file>` into
`public/demo/` (gitignored). E2E tests keep using the synthetic fixtures and never the demo
data. One optional smoke spec runs only when `public/demo/` exists.

### M1 — Port (parity with the legacy page, generic tiles A/B, deployable)
Scope: repo scaffolding (Vite/TS/eslint/vitest/Playwright/mise/LICENSE/README skeleton),
legacy functions ported into the modules of §11 **unchanged except for parameters**
(`buildGenericStyle`, `swapVectorSource`, `fixRelativeAssets`, `rebuildLayerPanel`, inspector
with the XSS fix, diff b-only, zoom/hash), **per-side tile source: pmtiles URL or local
pmtiles file**, per-side style: generic / example cartes.app / URL / file with
`replace: auto|none`, swipe mode, en/fr strings, fixtures + `make-fixtures.ts`, CI + Pages
workflows, `legacy/` deleted.
Acceptance:
- Opening `…/#a=<fixture a.pmtiles>&b=<fixture b.pmtiles>` shows both with the generic style
  and the slider. The layers panel lists the union of source-layers.
- Picking two local pmtiles **with the same file name** shows two different maps (key
  collision test).
- The cartes.app example on both sides renders, with an info message about skipped custom
  protocols and no console flood.
- A local style with relative glyphs renders features and shows the fallback warning.
- Clicking a fixture POI with property `name=<img src=x onerror=alert(1)>` shows the text
  literally.
- Diff b-only on the fixtures highlights exactly the expected added point and line.
- Pages deploy works on a fork; vitest and Playwright are green in CI.

### M2 — Sources & styles in full + errors
Scope: XYZ template and TileJSON sources (+ probe), MLT (pmtiles header detection + `enc=mlt`
for XYZ), `replace: source <id>` with the source dropdown, sanitize + "Load anyway",
URL-relative asset resolution, all the error messages of §9, status log panel, browser
matrix checked by hand (Chrome, Firefox, Safari) and documented, share URL (encode/decode,
legacy params, local-file dialog), trusted-hosts banner, CSP.
Acceptance:
- Each row of the §9 table has a unit or e2e test (network failures simulated with
  Playwright `route`), and its message is shown in both languages.
- An XYZ fixture with no metadata shows layers from the probe, with the "guessed" note.
- Round trip: config → hash → parse gives the same config (property-based unit test on
  random configs without files).
- An MLT pmtiles (fixture, or a real cartes.app build if no JS encoder) renders on one side.

### M3 — Persistence & comparison UX
Scope: recents (auto), presets (save/rename/delete/export/import), File System Access
handles + re-permission + "pick again" fallback, local style kept in IDB + "reload from
disk", side-by-side and blink modes, swap A/B, B=A, inspector A|B with highlighted
differences, diff a-only/both/polygons/idFields, layer badges A-only/B-only + filter +
solo, keyboard shortcuts + help, last view restore, fit to bounds.
Acceptance:
- After a reload, the recent list shows the last comparison. One click restores it, URL
  sources included.
- Chromium: a preset with two local files re-opens after one permission prompt (manual test;
  the handle logic is unit-tested with mocks). Firefox: the "pick again" card shows the
  expected name and size, and a size mismatch warns.
- Swap keeps the view and the slider and does not reload tiles (no new tile requests counted
  through `performance.getEntriesByType('resource')`).
- All shortcuts work. Tab order reaches every control. The drawer closes with Esc and focus
  returns to the chip.

### M4 — Polish & release (optional, can be merged into M3)
README with GIFs, docs/media, `v1.0.0` tag, CHANGELOG, README.fr, layer feature counts,
self-hosted glyph (Q6), announcement in cartes/serveur and c2corg.

---

## 13. Test plan

**Fixtures** (`tools/make-fixtures.ts`, run with `npx tsx`, output committed, total < 100 KB):
- Data: about 30 synthetic features in a 0.1° box near (6.88, 45.93), on layers `poi`
  (points with `name`, `class`, `osm_id`), `transportation` (lines), `landcover`
  (polygons), and `mountain` (**B only**). B differs from A by: +1 POI, −1 line, 1 POI with a
  changed `class` (same `osm_id`: not a diff, but the inspector A|B shows it), 1 POI with the
  XSS name, and the `mountain` layer.
- Encoding: `@maplibre/geojson-vt` → `@maplibre/vt-pbf`, z0–z12 for the box only (about 15
  tiles), written into a **minimal PMTiles v3 writer** (about 100 lines: header, a single
  root directory, varint-encoded entries, internal compression none, tile compression none,
  `vector_layers` metadata JSON). The writer is unit-tested by reading back with `pmtiles`.
- The same tiles as `xyz/{z}/{x}/{y}.pbf` + `tilejson.json`. MLT fixture: only if a JS MLT
  encoder exists (`@maplibre/mlt` is decode-only as far as we know → Q5). Otherwise the MLT
  e2e test is skipped, and the check is manual with a cartes.app build.
- Styles: `style-relative-glyphs.json`, `style-custom-protocol.json` (`dem-shared://`
  source), `style-two-vector-sources.json`, `style-newer-props.json`.

**Unit (vitest)**: `parseHash`/`toHash` (legacy + new + round trip), `parseCompareConfig`
(rejects bad schemes and oversized strings), `buildGenericStyle` (snapshot: same output as
legacy for a given input, which proves the port), `swapVectorSource` (auto/source/none, the
deleted keys), `prepareStyle` (relative resolution keeps `{fontstack}`, glyph fallback,
sprite removal, custom-protocol stripping with dependent layers, sanitize), tile URL format
detection, `fingerprint` + `computeDiff` (pure, on feature lists), recent dedupe/cap,
LocalFileRef matching, i18n completeness (every `en` key exists in `fr`), PMTiles writer.

**E2E (Playwright, Chromium, `vite preview` with Range support from sirv)**: helpers expose
`window.__compareMaps = { A, B }` (legacy hook, kept) to wait for `idle` and query features.
Specs:
1. `smoke`: open with fixture URLs → both maps idle, panel shows 4 layers + the "B only"
   badge on `mountain`.
2. `local-files`: `setInputFiles` on the fallback input (the FSA picker cannot be automated;
   the tests disable `showOpenFilePicker`) with two copies of the same name → distinct
   renders.
3. `styles`: example cartes.app + relative-glyphs file → features rendered, warnings in the
   status log.
4. `inspector`: click the XSS POI → literal text; A|B columns show the changed `class`.
5. `diff`: b-only count = 2 (point + `mountain` peak), a-only = 1 line.
6. `errors`: routes returning 200 with no Range, a CORS failure, 404 → the expected messages.
7. `share`: copy link → open in a new page → same config. A local-file side → dialog.
8. `persistence` (M3): apply → reload → recent entry → click → restored. Preset
   export/import.
9. `modes` (M3): swipe → side-by-side → blink → swap, with view preserved.
Per the user's rules: when a test fails, read `test-results/` and the `playwright-report`
before changing anything.

**Manual checklist before release**: Chrome/Firefox/Safari on the Pages URL with a
`localhost:8090` source (record the matrix results); Chromium preset re-permission; a real
cartes.app base/after pair (≈7 MB each) via files and via `tilemaker/test/serve.sh`.

---

## 14. Mapping of the legacy page (`legacy/index.html`) → new tool

| Legacy element / function | Fate | New location / name |
|---|---|---|
| `<title>cartes/serveur #172 — …>`, `<b>#172</b>` | generalised | app name + preset name in the bar and the title |
| "avant (gauche) / après (droite)" | generalised | side chips A/B (label from file or URL) + corner labels on the maps |
| zoom buttons `data-z` 10/11/12/14, `#zoom-label` | kept | `view.ts`; list configurable in prefs; shortcuts 1–4 |
| style buttons générique / cartes.app (prod) / local (fichier)… + `#file-local` | generalised per side | drawer style radio: generic / example / URL / file |
| `#diff-toggle` "diff (ajouts seulement)", `#diff-count` | kept + extended | diff checkbox + direction menu; same ids |
| `#map-wrap`, `#before`, `#after` | kept (ids renamed `#map-a`, `#map-b`) | `compare-controller.ts` |
| `#layers-panel` "Couches (source-layer)" | kept + extended | `layers-panel.ts` |
| `#status`, `log()` | kept + extended | `status.ts` (levels, log panel) |
| CDN `<script>` maplibre 4.7.1 / pmtiles 3.2.1 / compare 0.5.0 | replaced | npm deps pinned (D1–D4) |
| `params` (`?lon&lat&z`, `?pmtilesBaseUrl`, `?pmtilesAfterUrl`, `?style`) | migrated | `url-state.ts` legacy migration (§8) |
| `parseHash()` `#z/lat/lon` | kept + extended | `url-state.ts parseHash` |
| `CENTER`/`ZOOM` Chamonix defaults | dropped | initial view rules (§7.5); Chamonix only in the cartes.app example preset |
| `PMTILES_BASE_URL`/`PMTILES_AFTER_URL` (`:8090` default) | generalised | `SideConfig.tiles`; empty start screen with "Open the demo" (loads `./demo/demo.json`: the real Chamonix pair from the `demo-data` branch) |
| `WANT_STYLE` | migrated | `a.style`/`b.style` hash params |
| `new pmtiles.Protocol()` + `addProtocol` | kept | `sources/pmtiles.ts` singleton + `SideFileSource` |
| `hashColor`, `isPoint`/`isLine`/`isPolygon` | kept as is | `style/generic.ts` |
| `FALLBACK_VECTOR_LAYERS` | kept, renamed | `OPENMAPTILES_LAYERS`, last resort after the probe |
| `loadVectorLayers(pmtilesUrl)` | generalised | `loadVectorLayers(tileSource)` → metadata / TileJSON / probe / fallback |
| `buildGenericStyle(vectorLayers, pmtilesUrl)` | kept, signature generalised | `buildGenericStyle(vectorLayers, sourceSpec, options)` |
| `isAbsoluteUrl`, `fixRelativeAssets` | kept + extended | `style/prepare.ts` (resolve against the style URL; fallback for files) |
| `swapVectorSource(style, pmtilesUrl)` | kept + extended | `swapVectorSource(style, sourceSpec, replace)` |
| `loadProdStyleBase()` + `cartes-app-outdoors.style.json` | generalised | `loadExampleStyle(id)`; `public/examples/` |
| `pendingLocalStyle` | generalised | per-side `StyleConfig.file` + IDB copy of the contents |
| `switchStyle(mode)` | replaced | `applySide(side, cfg)` / `applyBoth()` (same steps: keep center/zoom, setStyle, wait, rebuild panel, recompute diff) |
| `rebuildLayerPanel()` | kept + extended | `ui/layers-panel.ts` |
| `popupHtmlFor(features)` | rewritten (XSS) | `popupContentFor(features): HTMLElement` + A|B variant |
| `CLICK_TOLERANCE_PX`, `queryAround`, `setupClickInspector` | kept | `map/inspector.ts` |
| `setupZoomAndHashSync()` | kept + extended | `map/view.ts` (hash also carries the config after Apply) |
| `DIFF_SOURCE_ID`, `ensureDiffLayers` | kept, per map | `map/diff.ts` |
| `fingerprint`, `POINT_OR_LINE`, `recomputeDiff`, `setDiffEnabled` | kept + extended | `map/diff.ts` (pure `computeDiff` taken out for unit tests; directions, polygons, cap) |
| `run()` | replaced | `main.ts` bootstrap |
| `new maplibregl.Compare(...)` after both `load` | kept | `compare-controller.ts` swipe mode |
| `window.__compareMaps` | kept | `{ A, B }` for Playwright |
| `fetch-prod-style.mjs` | kept | `tools/fetch-prod-style.mjs` |
| `serve.sh` (two http-servers) | generalised | `tools/serve-pmtiles.sh <dir> [port]` (the page itself is served by Vite or Pages) |
| `README.fr.md` sections (styles, gotchas, regeneration) | rewritten | README "Serving your tiles", "Limitations", "Examples"; the French text is the basis of `README.fr.md` |
| "Constat du lot #172" section | dropped | cartes.app-specific history, stays in the cartes/serveur git history |

The French UI strings in the legacy page are the starting point of `i18n/fr.ts`. For
example `diff (ajouts seulement)` → `diff.bOnly`, `Couches (source-layer)` →
`layers.title`, `(aucun élément ici)` → `inspector.empty`, `(aucune propriété)` →
`inspector.noProps`, `prêt.` → `status.ready`.

---

## 15. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | `maplibre-gl-compare` 0.5.0 does not work with maplibre v6 (it may rely on removed internals) | spike first in M1. Fallback: our own clip-based swipe (the plugin is about 200 lines of MIT code: vendor it, with attribution) |
| R2 | The maplibre v6 worker and the CSP under Vite | spike in M1. Adjust the CSP (`worker-src blob:`) |
| R3 | No JS MLT encoder for fixtures | Q5. Manual check, and keep the e2e test skipped |
| R4 | Safari users can't use localhost sources from Pages | file picker is the first answer. Documented. The tool can also run locally (`npm run dev` / `npx vite preview`) |
| R5 | WYSIWYG diff confuses users | help text and badge "rendered features, current view" |

---

## 16. Open questions (defaults apply when there is no answer)

| # | Question | Default |
|---|---|---|
| Q1 | Who enables "Pages source: GitHub Actions" and pushes the repo (`c2corg` org admin)? | the user does it after M1 |
| Q2 | Publish to npm too (`npx map-vector-tile-compare <a> <b>` serving the tool + local files on localhost, which solves Safari and mixed content)? | no for v1; revisit after M3 |
| Q3 | ~~Host a real demo pair?~~ **Decided:** yes. The Chamonix base/after pair is on the orphan branch `demo-data` and is copied into `dist/demo/` by pages.yml. It is same-origin: no CORS needed, and Pages handles Range. Not GitHub Release assets: their download redirects carry no CORS headers. Not Actions artifacts: they expire and need authentication. | — |
| Q4 | Support `.mbtiles` (sql.js-httpvfs, heavy) or a local z/x/y folder (`showDirectoryPicker` + a custom protocol)? | no for v1 |
| Q5 | MLT fixtures: is there a JS encoder in `@maplibre/mlt`, or do we commit a tiny MLT pmtiles produced by tilemaker (about 50 KB)? | commit one tiny tilemaker-built MLT pmtiles of the fixture box if the encoder is missing |
| Q6 | Self-host one glyph font (Open Sans Regular, 0–255 range etc., about 1 MB for all ranges) instead of orangemug's GitHub Pages? | no in v1; M4 |
| Q7 | Diff on source data (`querySourceFeatures`, independent of style) as a second option? | not in v1; listed as a future feature |
| Q8 | Keep `{z}/{x}/{y}` unencoded in the hash for readability? | yes if trivial, otherwise encoded |
| Q9 | Resolve relative glyphs/sprite of a local style by also picking its folder (`showDirectoryPicker`, Chromium) instead of the fallback? | no for v1 |
