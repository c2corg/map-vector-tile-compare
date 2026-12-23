#!/usr/bin/env node
// Régénère tilemaker/test/compare/cartes-app-outdoors.style.json : un instantané ponctuel du style
// "outdoors" tel que servi par https://cartes.app (NEXT_PUBLIC_SERVER_URL=serveur.cartes.app).
//
// Pourquoi un instantané plutôt qu'un fetch à chaque chargement de la page : cartes-app-web construit
// son style en TypeScript (app/styles/base.ts, baseStyle('outdoors')) et ne sert aucun style.json
// statique (confirmé en observant le réseau et en cherchant une route de ce type sur le site déployé).
// On dump donc une fois `map.getStyle()` depuis le site réel, et on committe le résultat (nettoyé :
// la source vectorielle `openmaptiles` est remplacée par un pmtiles local au chargement par la page de
// comparaison, voir compare/index.html -> swapVectorSource()).
//
// maplibre-gl n'étant pas exposé en global par l'appli (bundlée, tree-shakée), on retrouve l'instance
// Map en parcourant l'arbre de fibers React à partir du canvas .maplibregl-canvas, à la recherche d'un
// objet qui a le "duck type" d'une instance maplibre (getStyle + queryRenderedFeatures).
//
// Usage (playwright n'est pas une dépendance du dépôt, à installer ponctuellement) :
//   npm install --no-save playwright && npx playwright install chromium
//   node fetch-prod-style.mjs
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const URL = 'https://cartes.app/?style=outdoors#13.00/45.88000/6.89000'
const OUT = path.join(import.meta.dirname, 'cartes-app-outdoors.style.json')
const MAX_BYTES = 300 * 1024
// doit rester identique à la version chargée par index.html (voir son <script src>) : cartes-app-web
// est sur maplibre-gl 6.21.0 (bien plus récente, et sans bundle global <script> depuis la v6 - plus
// d'UMD, ESM uniquement), donc le style dumpé peut référencer des propriétés inconnues de notre
// version pinnée ; on les détecte et on les retire ci-dessous (sanitizeForPinnedMaplibre) plutôt que de
// se retrouver avec un style entier rejeté par validation au chargement dans compare/index.html.
const PINNED_MAPLIBRE_GL = '4.7.1'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 })
// laisse le temps à l'appli de s'hydrater et à la carte de charger son premier style
await page.waitForTimeout(8000)

const style = await page.evaluate(() => {
  const canvas = document.querySelector('canvas.maplibregl-canvas')
  if (!canvas) throw new Error('canvas .maplibregl-canvas introuvable (page non chargée ?)')
  let el = canvas
  let fiber = null
  while (el && !fiber) {
    const key = Object.keys(el).find(
      (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$') || k.startsWith('__reactContainer$'),
    )
    if (key) fiber = el[key]
    el = el.parentElement
  }
  if (!fiber) throw new Error('aucune fiber React trouvée au-dessus du canvas')
  let root = fiber
  for (let hops = 0; root.return && hops < 200; hops++) root = root.return

  const seen = new Set()
  const linkKeys = [
    'return', 'child', 'sibling', 'alternate', 'memoizedState', 'memoizedProps', 'pendingProps',
    'stateNode', 'next', 'current', 'queue', 'dependencies', 'baseState', 'updateQueue', 'firstContext',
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
      try { v = node[k] } catch { continue }
      if (v && (typeof v === 'object' || typeof v === 'function')) visit(v, depth + 1)
    }
    let keys
    try { keys = Object.keys(node) } catch { keys = [] }
    if (keys.length < 300) {
      for (const k of keys) {
        if (found) return
        let v
        try { v = node[k] } catch { continue }
        if (v && (typeof v === 'object' || typeof v === 'function')) visit(v, depth + 1)
      }
    }
  }
  visit(root, 0)
  if (!found) throw new Error("instance MapLibre introuvable dans l'arbre de fibers")
  return found.getStyle()
})

// Nettoyage 1/2 : retire les propriétés de style-spec inconnues de PINNED_MAPLIBRE_GL (ex. des couches
// fill-extrusion ou un data-expression sur line-dasharray ajoutés dans des maplibre-gl plus récents que
// la nôtre) : sans ça, cette version plus ancienne rejette le style entier à la validation. On recharge
// le style dans une page neuve avec PINNED_MAPLIBRE_GL, on lit les erreurs de validation qu'elle émet
// (`layers[N].(layout|paint).prop: ...`), on retire ces propriétés, et on recommence jusqu'à ce qu'il
// n'y ait plus d'erreur de ce type (quelques `Failed to fetch` peuvent rester : attendu, ce sont des
// couches dont la source n'est pas joignable ici, pas des erreurs de style-spec).
const sanitizePage = await browser.newPage({ viewport: { width: 200, height: 200 } })
await sanitizePage.goto('about:blank')
await sanitizePage.addScriptTag({ url: `https://unpkg.com/maplibre-gl@${PINNED_MAPLIBRE_GL}/dist/maplibre-gl.js` })
await sanitizePage.evaluate(() => { document.body.innerHTML = '<div id="m" style="width:200px;height:200px"></div>' })
const UNKNOWN_PROP_RE = /^layers\[(\d+)\]\.(layout|paint)\.([\w-]+):/
let removedProps = 0
for (let i = 0; i < 20; i++) {
  const errors = await sanitizePage.evaluate((s) => new Promise((resolve) => {
    const errs = []
    const map = new maplibregl.Map({ container: 'm', style: s, center: [0, 0], zoom: 1 })
    map.on('error', (e) => errs.push(e.error && e.error.message))
    setTimeout(() => { map.remove(); resolve(errs) }, 2000)
  }), style)
  const toStrip = errors.map((e) => UNKNOWN_PROP_RE.exec(e)).filter(Boolean)
  if (!toStrip.length) break
  for (const [, idx, section, prop] of toStrip) {
    delete style.layers[Number(idx)][section][prop]
    removedProps++
  }
}
await browser.close()
if (removedProps) console.log(`${removedProps} propriété(s) de style-spec inconnue(s) de maplibre-gl@${PINNED_MAPLIBRE_GL} retirée(s)`)

// Nettoyage 2/2 : la source vectorielle `openmaptiles` pointe en prod vers des tuiles .mlt que notre
// pmtiles de test (MVT) ne peut pas servir ; compare/index.html la remplace de toute façon au chargement
// (swapVectorSource), mais on neutralise déjà l'URL ici pour qu'un chargement sans ce remplacement
// échoue franchement plutôt que de taper silencieusement le vrai serveur de prod.
const src = style.sources.openmaptiles
if (src) {
  delete src.tiles
  delete src.maxzoom
  delete src.encoding
  src.url = 'pmtiles://REPLACE_ME'
}

const json = JSON.stringify(style)
if (json.length > MAX_BYTES) {
  console.error(`style trop gros (${json.length} octets > ${MAX_BYTES}) : ne pas committer tel quel`)
  process.exit(1)
}
fs.writeFileSync(OUT, json)
console.log(`écrit ${OUT} (${json.length} octets, ${style.layers.length} couches, sources: ${Object.keys(style.sources).join(', ')})`)
