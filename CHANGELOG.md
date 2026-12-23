# Changelog

## Unreleased (first version)

- Port of the cartes.app tilemaker comparison page (cartes/serveur #172) to a static Vite +
  TypeScript app on MapLibre GL JS 6.22 (M1).
- Per-side tiles (PMTiles URL or file, XYZ, TileJSON, MVT or MLT) and styles (generic,
  cartes.app example, URL, file), user-facing errors in English and French, share links,
  trusted-hosts banner (M2).
- Recent list, presets, file handles, side-by-side and blink modes, swap, A|B inspector,
  diff options, keyboard shortcuts (M3).
- "Open the demo" loads a real Chamonix before/after pair (ODbL, OpenStreetMap attribution shown
  on the map) from `demo/demo.json`, deployed from the orphan branch `demo-data`; hidden when
  absent. The synthetic fixtures stay in the `▾` menu and at `?demo=fixtures`.
  `npm run demo:fetch` copies the demo data for local development.
- Layers panel: showing a source-layer again restores the visibility its style gave each layer.
  It used to force them all visible, which turned on the cartes.app hiking/bike/ski route layers
  that the style keeps hidden.
- Generic style: large-area layers (landcover, landuse, park, land, sites) are drawn faintly and
  below everything else.
