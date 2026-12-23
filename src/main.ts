/**
 * Bootstrap (legacy `run()`): read the hash, create both maps, wire the UI, apply the config.
 */
import 'maplibre-gl/dist/maplibre-gl.css'
import './map/vendor/maplibre-gl-compare.css'
import './style.css'
import { Map as MlMap, setWorkerUrl, type StyleSpecification } from 'maplibre-gl'
// MapLibre v6 resolves its worker next to its own module; once bundled it must be told where it is (R2)
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { App } from './app'
import { defaultConfig } from './config/parse'
import type { CompareConfig, SideId } from './config/types'
import { parseHash } from './config/url-state'
import { detectLang, setLang, t } from './i18n'
import { setupClickInspector } from './map/inspector'
import { jumpToView, setupZoomAndHashSync, setupZoomButtons, WORLD_VIEW } from './map/view'
import { getProtocol } from './sources/pmtiles'
import { applyStaticStrings, renderBar, setupBar } from './ui/bar'
import { byId, h } from './ui/dom'
import { Drawer } from './ui/drawer'
import { rebuildLayerPanel, setupLayersPanel } from './ui/layers-panel'
import { share } from './ui/share'
import { askTrust, untrustedHosts } from './ui/trust'
import { log, setupStatus } from './ui/status'
import { loadPrefs, savePrefs } from './persist/prefs'

setWorkerUrl(workerUrl)

const EMPTY_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eeeeea' } }],
}

/** The demo: the synthetic fixtures shipped in public/fixtures/ (Q3). */
export function demoConfig(): CompareConfig {
  const cfg = defaultConfig()
  cfg.a.tiles = { kind: 'url', url: new URL('./fixtures/a.pmtiles', document.baseURI).href }
  cfg.b.tiles = { kind: 'url', url: new URL('./fixtures/b.pmtiles', document.baseURI).href }
  return cfg
}

function fatal(message: string): void {
  document.body.replaceChildren(
    h('div', { class: 'card', role: 'alert' }, h('h2', null, t('app.title')), h('p', null, message)),
  )
}

function measureBar(): void {
  const bar = byId('bar')
  const update = () => document.documentElement.style.setProperty('--bar-h', `${bar.offsetHeight}px`)
  new ResizeObserver(update).observe(bar)
  update()
}

async function main(): Promise<void> {
  const hashState = parseHash(location.hash, location.search, document.baseURI)
  const prefs = loadPrefs()
  setLang(detectLang(hashState.lang, prefs.lang, navigator.languages))
  applyStaticStrings()
  setupStatus()
  measureBar()
  getProtocol()

  const initialView = hashState.view ?? hashState.config?.view ?? WORLD_VIEW
  let maps: Record<SideId, MlMap>
  try {
    const common = {
      style: EMPTY_STYLE,
      center: [initialView.lng, initialView.lat] as [number, number],
      zoom: initialView.zoom,
      hash: false,
      attributionControl: { compact: true },
    }
    maps = { A: new MlMap({ ...common, container: 'map-a' }), B: new MlMap({ ...common, container: 'map-b' }) }
  } catch (e) {
    fatal(`${t('err.webgl')} (${e instanceof Error ? e.message : String(e)})`)
    return
  }
  // the swipe plugin computes its clip from the container size: wait for both maps (legacy)
  await Promise.all([maps.A, maps.B].map((m) => new Promise((resolve) => m.once('load', resolve))))

  const app = new App(maps, byId('map-wrap'))
  app.needsInitialView = !hashState.view && !hashState.config?.view
  if (hashState.lang) app.hashLang = hashState.lang
  app.controller.setMode(hashState.config?.mode ?? 'swipe')

  const drawer = new Drawer({
    get config() {
      return app.config
    },
    get sides() {
      return app.sides
    },
    get files() {
      return app.files
    },
    applySide: (side, cfg, files, opts) => app.applySide(side, cfg, files, opts),
    applyBoth: (cfg, files) => app.applyBoth(cfg, files),
    swap: () => {
      app.swap()
      drawer.resync()
    },
    copyAtoB: () => void app.copyAtoB().then(() => drawer.resync()),
    rememberFile: (side, kind, picked) => app.rememberFile(side, kind, picked),
  })
  app.hooks.onChange = () => {
    renderBar(app)
    drawer.refresh()
    byId('welcome').hidden = !(app.sides.A.status === 'empty' && app.sides.B.status === 'empty')
  }

  for (const side of ['A', 'B'] as const) setupClickInspector(maps[side])
  setupZoomButtons(() => app.maps)
  setupZoomAndHashSync(maps.A, () => app.updateHash())
  setupLayersPanel(app.layersHost())
  setupBar(app, {
    openDrawer: (side, from) => drawer.toggle(side, from),
    share: () => void share(app.config, () => app.shareHref()),
    onLangChange: (lang) => {
      savePrefs({ ...loadPrefs(), lang })
      applyStaticStrings()
      renderBar(app)
      drawer.refresh()
      rebuildLayerPanel(app.layersHost())
      if (app.config.diff.enabled) app.recomputeDiff()
    },
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer.isOpen) drawer.close()
  })
  byId('welcome-demo').addEventListener('click', () => void app.applyConfig(demoConfig()))
  byId('welcome-configure').addEventListener('click', (e) => drawer.open('A', e.currentTarget as HTMLElement))

  for (const err of hashState.errors) log('error', t('err.config', { detail: err }))
  renderBar(app)
  const config = hashState.config
  const untrusted = config ? untrustedHosts(config) : []
  if (config && (!untrusted.length || (await askTrust(untrusted)))) {
    if (hashState.view) jumpToView([maps.A, maps.B], hashState.view)
    await app.applyConfig(config)
    if ([config.a, config.b].some((s) => s.tiles.kind === 'file' || s.style.kind === 'file')) drawer.open('A')
  } else {
    byId('welcome').hidden = false
    log('info', t('status.ready'))
  }
}

main().catch((e) => {
  console.error(e)
  log('error', `fatal: ${e instanceof Error ? e.message : String(e)}`)
})
