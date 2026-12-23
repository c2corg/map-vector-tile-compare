# map-vector-tile-compare

Compare two vector-tile sets and/or two MapLibre styles side by side, in a static web app that
anyone can open from a link. No server, no uploads: local files are read in your browser.

**Live:** https://c2corg.github.io/map-vector-tile-compare/ · License: MIT ·
originally built for [cartes.app](https://cartes.app) (it evolves the tilemaker comparison page of
`cartes/serveur`).

<!-- GIF plan (docs/media/, each < 2 MB): 1. pick two files → swipe; 2. diff "B only" + A|B
inspector; 3. presets menu. Recorded with Playwright `video` on the fixtures. -->

## What it does

- **Two sides, A and B.** Each side has its own tiles (PMTiles URL or local `.pmtiles` file,
  `{z}/{x}/{y}` template, TileJSON) and its own style (a generic debug style built from the
  tiles' `vector_layers`, a bundled example, a style URL or a local `style.json`).
- **Swipe** (slider), side-by-side and blink modes, synchronised views, swap A ⇄ B.
- **Layers panel**: one checkbox per source-layer on both maps, "A only" / "B only" badges.
- **Inspector**: click a feature to see all its properties (built with `textContent` only, so
  tile values can never inject HTML).
- **Diff**: highlights the rendered features that exist on one side only, in the current view.
- **Inspector A|B**: the features at the clicked point on both sides, paired, with the
  properties that differ highlighted.
- **Share link**: the whole config is in readable hash parameters.
- **Recent and presets**: the last 10 comparisons are kept automatically (IndexedDB), named
  presets can be saved, renamed, exported and imported as JSON. The last session (config and
  view) comes back on reload.
- **Local files come back**: on Chromium the file handles are stored, so a preset with local
  files re-opens after one permission prompt; elsewhere the drawer asks to pick the same file
  again (name, size and date shown, with a warning if it differs). Local styles are stored with
  the preset (≤ 5 MB) and can be reloaded from disk (⟳).
- **Keyboard**: `1`–`4` zoom, `S`/`D`/`B` swipe / side-by-side / blink, `Space` blink, `X` swap,
  `I` diff, `Esc` close, `?` help.

## Quick start

1. Open the app and click **Open the demo** (see [Demo](#demo)), or click a side chip
   (`A: …`) to open the configuration drawer.
2. For each side, choose **Tiles → file** and pick a `.pmtiles`, or type a URL.
3. Click **Apply both**.

Run it locally (needs [mise](https://mise.jdx.dev) or Node ≥ 22.12):

```sh
mise install          # Node from mise.toml
npm ci
npm run dev           # http://localhost:5173/
```

## Demo

**Open the demo** (start screen, or the `▾` menu; link: `?demo`) shows a real before/after pair:
the Chamonix valley, z0–14, built with tilemaker before and after cartes/serveur#172 (about
7 MB each). The files live on the orphan branch
[`demo-data`](https://github.com/c2corg/map-vector-tile-compare/tree/demo-data) (no shared history with `main`): the Pages workflow copies
them into `demo/`, next to the app (same origin: no CORS, Range supported). The app reads
`demo/demo.json`, a preset (the share format) plus `name` and `attribution`; its relative URLs
resolve against `demo.json` itself. Where `demo/demo.json` is missing (forks, local dev), the
button is hidden.

The `▾` menu also has **Synthetic fixtures** (`?demo=fixtures`): the tiny generated pair of
`public/fixtures/`, used by the tests.

**Attribution**: the demo tiles are OpenStreetMap data. Map data ©
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the
[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The map shows this attribution
whenever a side displays demo tiles.

Local development with the demo:

```sh
npm run demo:fetch   # git show demo-data:<file> → public/demo/ (gitignored); fetches origin/demo-data if needed
```

**Refreshing the demo data**: commit the new `base.pmtiles`, `after.pmtiles` and `demo.json` on
`demo-data` (amending the single commit keeps clones small: `git push --force-with-lease origin
demo-data`), then redeploy by hand, since a push to `demo-data` does not trigger the workflow:

```sh
gh workflow run pages.yml
```

## Serving your tiles

A remote PMTiles archive is read with HTTP **Range** requests, from another origin: the server
must support Range and send **CORS** headers.

```sh
tools/serve-pmtiles.sh /tmp/tm-test 8090     # = npx http-server /tmp/tm-test -p 8090 --cors -c-1
# then use http://localhost:8090/base.pmtiles as a tile URL
```

nginx:

```nginx
location /tiles/ {
  add_header Access-Control-Allow-Origin * always;
  add_header Access-Control-Expose-Headers "Content-Range, ETag" always;
  add_header Access-Control-Allow-Headers "Range" always;
}
```

S3 / R2 CORS rule:

```json
[{ "AllowedOrigins": ["*"], "AllowedMethods": ["GET", "HEAD"], "AllowedHeaders": ["Range"], "ExposeHeaders": ["Content-Range", "ETag"] }]
```

When a fetch fails, the status line (click it for the log) says why: no Range support, CORS,
HTTP status, mixed content, not a PMTiles v3 archive, raster tiles…

### `http://localhost` from the https site

| Browser | Mixed content for `http://localhost` / `127.0.0.1` | Local Network Access | Result |
|---|---|---|---|
| Chrome / Edge ≥ 142 | allowed (loopback is "potentially trustworthy") | permission prompt (`loopback-network` since 145) | works after "Allow" |
| Firefox ≥ 84 | allowed | none | works (CORS still required) |
| Safari 18 / 26 | **blocked** (no loopback exemption) | — | does not work: use the file picker, or run the tool locally |

This matrix comes from the browsers' documentation; it still has to be checked by hand on the
deployed site (see [AGENTS.md](AGENTS.md)). Any other `http://` URL is blocked on the https site
(mixed content): serve it over https, use the file picker, or run the tool locally.

## Security

- Files are read in the browser (`File` slices); nothing is uploaded.
- Values from tiles, styles and URLs reach the page through `textContent` only; source
  attributions (HTML by spec) are reduced to text and `https` links.
- A style or tile URL makes your browser request other hosts. When you open a **shared link**
  that points at hosts you never accepted, a banner lists them with Load / Cancel.
- A Content-Security-Policy meta tag allows scripts and workers from the site only
  (`connect-src *` is needed to read tiles from any host).

## URL format

```
#map=12.00/45.93000/6.88000          zoom/lat/lng[/bearing[/pitch]]
 &mode=swipe                         swipe | side-by-side | blink
 &a=https://example.org/base.pmtiles tiles of side A (none / file:<name> / URL)
 &a.style=generic                    generic | example:<id> | file:<name> | style URL
 &b=https://example.org/after.pmtiles
 &b.style=https://example.org/style.json
 &b.replace=openmaptiles             source replaced by the tiles (auto when omitted | none | <id>)
 &a.format=xyz&a.enc=mlt             override the detection (pmtiles | tilejson | xyz, mvt | mlt)
 &diff=b-only                        b-only | a-only | both (omitted = off)
 &hide=housenumber,building          hidden source-layers
 &lang=fr
```

Local files are never put in the URL: the link only carries `file:<name>`, and whoever opens it
is asked to pick the file. Old links of the cartes.app page still work: `#z/lat/lon`,
`?pmtilesBaseUrl=`, `?pmtilesAfterUrl=`, `?style=prod`, `?lon&lat&z`.

## Examples

`public/examples/cartes-app-outdoors.style.json` is a snapshot of the cartes.app "outdoors"
style (OpenMapTiles schema). cartes-app-web builds its style in code and serves no static
`style.json`, so the snapshot is dumped from the live site with
`node tools/fetch-prod-style.mjs` (Playwright). It has no sprite (the app adds icons at
runtime), and its relief/contour sources use the app's internal protocols (`dem-shared://`,
`dem-contour://`): the tool removes them and says so.

## Limitations

- The diff compares **rendered** features in the current view (WYSIWYG): a feature filtered out
  by a style does not count, a moved feature or a changed matching attribute shows as removed +
  added, labels dropped by collision count as missing, and comparing different schemas
  (OpenMapTiles vs Shortbread) is meaningless.
- A local style file has no base URL: a relative `glyphs` is replaced by fallback fonts and a
  relative `sprite` is removed.
- Not supported: raster tiles, `.mbtiles`, a local folder of z/x/y tiles, PMTiles v2, style
  editing (use Maputnik), mobile layout.
- Glyphs of the generic style come from `orangemug.github.io/font-glyphs`.
- An XYZ template without metadata gets its layer list from one probed tile around the centre
  (the panel says so, with a "Re-scan layers here" button) and a default z0–14 range.
- A TileJSON is fetched by the tool and inlined, so relative `tiles` resolve against it. A
  TileJSON *referenced by a style* is read by MapLibre, which does not resolve relative tiles.

## Development

```sh
npm run lint        # eslint + prettier --check + tsc --noEmit
npm test            # vitest (unit)
npm run build       # static site in dist/ (base './', works on Pages and forks)
npm run e2e         # Playwright (Chromium) against `vite preview` of a fresh build
npm run fixtures    # regenerate public/fixtures/ (tools/make-fixtures.ts)
npm run demo:fetch  # copy the demo data into public/demo/ (also enables tests/e2e/demo-data.spec.ts)
```

See [AGENTS.md](AGENTS.md) for the architecture notes and gotchas, and
[CONTRIBUTING.md](CONTRIBUTING.md). Deployment: `.github/workflows/pages.yml` on `main`
(repository setting "Pages source: GitHub Actions").

## License

MIT, © camptocamp.org contributors. The swipe control is derived from
`@maplibre/maplibre-gl-compare` (ISC).
