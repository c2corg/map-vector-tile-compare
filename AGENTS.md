# AI agent guide — map-vector-tile-compare

Static Vite + TypeScript app (no UI framework) comparing two vector-tile sets / styles with
MapLibre GL JS v6. Functional design: decisions D1–D12, settings model, milestones (kept outside
the repo by the maintainers; the code comments reference its sections, e.g. "§6.4").

## Commands

```sh
mise install && npm ci
npm run lint      # eslint . && prettier --check . && tsc --noEmit
npm test          # vitest run (tests/unit, node environment, no DOM)
npm run build     # tsc --noEmit && vite build → dist/
npm run e2e       # playwright test (Chromium; builds, then serves dist with vite preview :4173)
npm run fixtures  # tsx tools/make-fixtures.ts → public/fixtures/ (commit the output)
npm run demo:fetch # tools/fetch-demo.sh: demo-data branch → public/demo/ (gitignored)
```

## Layout

- `src/main.ts` bootstrap; `src/app.ts` state + orchestration (apply, hash, diff, swap).
- `src/config/` types, `parseCompareConfig` (the only untrusted-input gate), hash format.
- `src/sources/` tile resolution (PMTiles protocol singleton, `SideFileSource`, errors).
- `src/style/` generic style (legacy port), `prepareStyle`, `swapVectorSource`, examples.
- `src/map/` per-side apply, compare modes, inspector, diff, view.
- `src/ui/` bar, drawer, layers panel, status log, share, DOM helper `h()`.
- `src/persist/` prefs (localStorage), files (FSA handles), store (IndexedDB).
- `tools/` fixtures generator + minimal PMTiles writer, `fetch-prod-style.mjs`, `serve-pmtiles.sh`.

## Gotchas learned

- **maplibre-gl v6 is ESM-only with no default export**: `import * as maplibregl` or named
  imports. Its worker is resolved next to its own module URL, which breaks once bundled:
  `import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'` + `setWorkerUrl()`
  (main.ts). Works in dev and build, under the CSP `worker-src 'self' blob:`.
- **@maplibre/maplibre-gl-compare 0.5.0 breaks under Vite** (`require("events")`, a Node
  built-in that Vite externalises → "is not a constructor"). It is vendored as
  `src/map/vendor/maplibre-gl-compare.ts` (ISC, attribution kept) and the npm dependency was
  dropped; `@mapbox/mapbox-gl-sync-move` stays a dependency.
- pmtiles `FileSource.getKey()` is the file name: two `base.pmtiles` would share the protocol
  cache. `SideFileSource` keys them `file-<side>-<nonce>/<name>`.
- pmtiles reads the first 16 KB in one Range request: a server ignoring Range is only detected
  for archives > 16 KB (the e2e "no Range" test serves a padded body).
- `setStyle` jumps to the style's own center/zoom while the camera is "unmodified": `setStyleAndWait`
  strips them and restores the view.
- MapLibre v6 renders glyphs locally when a glyph range fails, so the e2e helper answers glyph
  requests with an empty PBF and aborts every other non-localhost request (deterministic, offline).
- `vite preview` refuses to start when another preview of the project runs ("command lock"), and
  Playwright reuses a server already on :4173 outside CI — **a stale manual preview means stale
  code under test**. Kill it (`pkill -f 'vite preview'`) before `npm run e2e`.
- Playwright's headless Chromium needs `--use-angle=swiftshader --enable-unsafe-swiftshader`
  for WebGL (playwright.config.ts).
- The FSA picker cannot be automated: the e2e helper deletes `window.showOpenFilePicker`, so the
  drawer falls back to the hidden `<input type=file>` (`#a-tiles-file-input`, …) and tests use
  `setInputFiles`.
- `window.__compareMaps = { A, B }` (legacy hook) and `window.__app` are exposed for tests;
  `window.__mvtcLog()` returns the status log.
- MapLibre v6 no longer emits `error` for failed glyph ranges (it renders glyphs locally and
  `console.warn`s once per codepoint): `App.watchGlyphWarnings` wraps `console.warn` to group them
  in the status log (with a re-entry guard: `log()` itself warns).
- Playwright `route.fulfill()` responses skip CORS checks: the CORS e2e test uses a real second
  server (`tests/e2e/tile-server.ts`, random port, Range support).
- `vite preview` uses `appType: 'mpa'` so unknown paths are 404 like Pages (the SPA fallback
  returned index.html with 200 for missing tiles).
- `page.goto(sameUrlWithOtherHash)` is a same-document navigation (no reload): tests go through
  `about:blank` first.
- A programmatic `<a download>.click()` bubbles to `document` and closed the menus: stop its
  propagation.
- typescript-eslint 8.x supports TypeScript < 6.1: TypeScript is pinned to 6.0.x.
- No `innerHTML`/`insertAdjacentHTML`/`setHTML` (ESLint `no-restricted-syntax`). Use `h()`.

- **Demo data** (Q3) lives on the orphan branch `demo-data` (never check it out in the main
  worktree; read it with `git show demo-data:demo.json`). pages.yml copies it into `dist/demo/`
  (skipped when the branch is missing); a push to `demo-data` does not redeploy: run
  `gh workflow run pages.yml`. `src/config/demo.ts` parses `demo.json` (relative URLs resolve
  against demo.json's own URL, `attribution` goes through `sanitizeAttribution(…, httpsOnly)`
  and `setExtraAttribution` on each map whose tiles are one of the demo's).
- **E2E tests never use the demo data**: once `npm run demo:fetch` has run, `public/demo/` ends
  up in `dist/`, so `setup()` answers 404 for `**/demo/**` unless `{ demo: true }`. Tests open
  the fixtures with `?demo=fixtures` or the `▾` menu entry `#preset-fixtures`; a stand-in
  demo.json is routed per test. `tests/e2e/demo-data.spec.ts` is skipped without
  `public/demo/demo.json`.
- maplibre reads `customAttribution` only when the control is added: maps are created with
  `attributionControl: false` and `src/map/attribution.ts` replaces the control.

## Manual checks still needed

- Browser matrix for `http://localhost` from the Pages site (Chrome LNA prompt, Firefox, Safari).
- Chromium: re-opening a preset with local files after one permission prompt.
- A real cartes.app base/after pair (~7 MB each) via files and via `tools/serve-pmtiles.sh`.
