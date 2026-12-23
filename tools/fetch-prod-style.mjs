#!/usr/bin/env node
// Regenerates public/examples/cartes-app-outdoors.style.json: a one-off snapshot of the
// "outdoors" style as served by https://cartes.app.
//
// Why a snapshot rather than a fetch on every load: cartes-app-web builds its style in TypeScript
// (app/styles/base.ts, baseStyle('outdoors')) and serves no static style.json. So we dump
// `map.getStyle()` once from the live site and commit the result. Its vector source
// `openmaptiles` is replaced by the compared tiles at load time (src/style/swap.ts).
//
// maplibre-gl is not exposed as a global by the app (bundled, tree-shaken): we find the Map
// instance by walking the React fiber tree up from the .maplibregl-canvas, looking for an object
// with the "duck type" of a MapLibre map (getStyle + queryRenderedFeatures).
//
// Usage (Playwright comes with the dev dependencies):
//   npx playwright install chromium
//   node tools/fetch-prod-style.mjs
import { chromium } from '@playwright/test'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import fs from 'node:fs'
import path from 'node:path'

const URL = 'https://cartes.app/?style=outdoors#13.00/45.88000/6.89000'
const ROOT = path.join(import.meta.dirname, '..')
const OUT = path.join(ROOT, 'public', 'examples', 'cartes-app-outdoors.style.json')
const MAX_BYTES = 300 * 1024
// The MapLibre version of this tool (cartes-app-web may run a newer one): properties unknown to its
// style-spec are removed below, otherwise validation would reject the whole style.
const PINNED_MAPLIBRE_GL = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).dependencies[
  'maplibre-gl'
]

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 })
// give the app time to hydrate and the map time to load its first style
await page.waitForTimeout(8000)

const style = await page.evaluate(() => {
  const canvas = document.querySelector('canvas.maplibregl-canvas')
  if (!canvas) throw new Error('canvas .maplibregl-canvas not found (page not loaded?)')
  let el = canvas
  let fiber = null
  while (el && !fiber) {
    const key = Object.keys(el).find(
      (k) =>
        k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$') || k.startsWith('__reactContainer$'),
    )
    if (key) fiber = el[key]
    el = el.parentElement
  }
  if (!fiber) throw new Error('no React fiber found above the canvas')
  let root = fiber
  for (let hops = 0; root.return && hops < 200; hops++) root = root.return

  const seen = new Set()
  const linkKeys = [
    'return',
    'child',
    'sibling',
    'alternate',
    'memoizedState',
    'memoizedProps',
    'pendingProps',
    'stateNode',
    'next',
    'current',
    'queue',
    'dependencies',
    'baseState',
    'updateQueue',
    'firstContext',
  ]
  let found = null
  function visit(node, depth) {
    if (found || node == null || (typeof node !== 'object' && typeof node !== 'function')) return
    if (seen.has(node)) return
    seen.add(node)
    if (seen.size > 2_000_000 || depth > 200) return
    if (typeof node.getStyle === 'function' && typeof node.queryRenderedFeatures === 'function') {
      found = node
      return
    }
    for (const k of linkKeys) {
      if (found) return
      let v
      try {
        v = node[k]
      } catch {
        continue
      }
      if (v && (typeof v === 'object' || typeof v === 'function')) visit(v, depth + 1)
    }
    let keys
    try {
      keys = Object.keys(node)
    } catch {
      keys = []
    }
    if (keys.length < 300) {
      for (const k of keys) {
        if (found) return
        let v
        try {
          v = node[k]
        } catch {
          continue
        }
        if (v && (typeof v === 'object' || typeof v === 'function')) visit(v, depth + 1)
      }
    }
  }
  visit(root, 0)
  if (!found) throw new Error('MapLibre instance not found in the fiber tree')
  return found.getStyle()
})

// Cleanup 1/2: remove the paint/layout properties that the pinned style-spec rejects (e.g.
// properties added in a newer MapLibre). Same rule as the app's sanitizeStyle (src/style/prepare.ts).
await browser.close()
const UNKNOWN_PROP_RE = /^layers\[(\d+)\]\.(layout|paint)\.([\w-]+):/
let removedProps = 0
for (let i = 0; i < 20; i++) {
  const toStrip = validateStyleMin(style)
    .map((e) => UNKNOWN_PROP_RE.exec(e.message))
    .filter(Boolean)
  if (!toStrip.length) break
  for (const [, idx, section, prop] of toStrip) {
    delete style.layers[Number(idx)][section][prop]
    removedProps++
  }
}
if (removedProps)
  console.log(`${removedProps} style-spec properties unknown to maplibre-gl@${PINNED_MAPLIBRE_GL} removed`)

// Cleanup 2/2: the `openmaptiles` source points at the production tiles; the tool replaces it at
// load time anyway (swapVectorSource), but we neutralise the URL so that loading the example
// without replacement fails loudly instead of silently hitting the production server.
const src = style.sources.openmaptiles
if (src) {
  delete src.tiles
  delete src.maxzoom
  delete src.encoding
  src.url = 'pmtiles://REPLACE_ME'
}

const json = JSON.stringify(style)
if (json.length > MAX_BYTES) {
  console.error(`style too big (${json.length} bytes > ${MAX_BYTES}): do not commit as is`)
  process.exit(1)
}
fs.writeFileSync(OUT, json)
console.log(
  `wrote ${OUT} (${json.length} bytes, ${style.layers.length} layers, sources: ${Object.keys(style.sources).join(', ')})`,
)
