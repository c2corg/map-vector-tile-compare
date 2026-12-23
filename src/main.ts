/**
 * Bootstrap (legacy `run()`): read the hash (or the last session), create both maps, wire the
 * UI, apply the config.
 */
import 'maplibre-gl/dist/maplibre-gl.css'
import './map/vendor/maplibre-gl-compare.css'
import './style.css'
import { Map as MlMap, setWorkerUrl, type StyleSpecification } from 'maplibre-gl'
// MapLibre v6 resolves its worker next to its own module; once bundled it must be told where it is (R2)
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { App } from './app'
import { DEMO_JSON, fixturesConfig, isDemoTiles, parseDemo, type Demo } from './config/demo'
import type { CompareConfig, SideId } from './config/types'
import { otherSide, SIDES } from './config/types'
import { parseHash } from './config/url-state'
import { detectLang, setLang, t } from './i18n'
import { setExtraAttribution } from './map/attribution'
import { fingerprint } from './map/diff'
import {
  closeInspectorPopup,
  popupCompareContent,
  popupContentFor,
  queryAround,
  setupClickInspector,
  type InspectFeature,
} from './map/inspector'
import {
  currentView,
  DEFAULT_ZOOM_BUTTONS,
  jumpToView,
  setupZoomAndHashSync,
  setupZoomButtons,
  WORLD_VIEW,
  zoomTo,
} from './map/view'
import { loadPrefs, savePrefs } from './persist/prefs'
import { rememberPicked, restoreFiles } from './persist/restore'
import { gcFiles, getHandle, loadLast, openStore, pushRecent, putStyleText, saveLast } from './persist/store'
import { reopenHandle } from './persist/files'
import { getProtocol } from './sources/pmtiles'
import { alertBox, applyStaticStrings, renderBar, setupBar, shortcutsHelp } from './ui/bar'
import { byId, clear, h } from './ui/dom'
import { Drawer } from './ui/drawer'
import { rebuildLayerPanel, setupLayersPanel } from './ui/layers-panel'
import { setupPresetsMenu } from './ui/presets-menu'
import { share } from './ui/share'
import { setupShortcuts } from './ui/shortcuts'
import { log, setupStatus } from './ui/status'
import { askTrust, untrustedHosts } from './ui/trust'

setWorkerUrl(workerUrl)

const EMPTY_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eeeeea' } }],
}

/**
 * Fetches and validates `./demo/demo.json` (deployed from the `demo-data` branch, or copied by
 * `npm run demo:fetch`). Undefined when absent (404: local dev, forks) or invalid.
 */
async function loadDemo(): Promise<Demo | undefined> {
  const url = new URL(DEMO_JSON, document.baseURI).href
  try {
    const res = await fetch(url, { cache: 'no-cache' })
    if (!res.ok) return undefined
    const demo = parseDemo(await res.json(), url)
    if (!(demo instanceof Error)) return demo
    log('warn', t('err.config', { detail: `demo.json: ${demo.message}` }))
  } catch {
    // offline or not JSON: no demo
  }
  return undefined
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

/** Ghost cursor (side-by-side): a small cross on the other map at the pointer's position. */
function setupGhostCursor(app: App): void {
  const ghost = byId('ghost-cursor')
  const wrap = byId('map-wrap')
  for (const side of SIDES) {
    const map = app.maps[side]
    map.on('mousemove', (e) => {
      if (app.config.mode !== 'side-by-side') return void (ghost.hidden = true)
      const self = app.maps.A === map ? 'A' : 'B'
      const other = app.maps[otherSide(self)]
      const p = other.project(e.lngLat)
      const oc = other.getContainer().getBoundingClientRect()
      const wr = wrap.getBoundingClientRect()
      ghost.style.left = `${oc.left - wr.left + p.x}px`
      ghost.style.top = `${oc.top - wr.top + p.y}px`
      ghost.hidden = false
    })
    map.getContainer().addEventListener('mouseleave', () => (ghost.hidden = true))
  }
}

/** Diff options: polygons and identity properties. */
function setupDiffMenu(app: App): void {
  const btn = byId('diff-options-btn')
  const menu = byId('diff-menu')
  const close = () => {
    menu.hidden = true
    btn.setAttribute('aria-expanded', 'false')
  }
  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    if (!menu.hidden) return close()
    clear(menu)
    const poly = h('input', { type: 'checkbox', id: 'diff-polygons', checked: app.config.diff.polygons })
    poly.addEventListener('change', () => app.setDiff(app.config.diff.enabled, undefined, poly.checked))
    const ids = h('input', {
      type: 'text',
      id: 'diff-idfields',
      value: (app.config.diff.idFields ?? ['osm_id', 'id']).join(', '),
      title: t('diff.idFieldsHint'),
    })
    ids.addEventListener('change', () => {
      const fields = ids.value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      app.config.diff.idFields = fields.length ? fields : undefined
      if (app.config.diff.enabled) app.recomputeDiff()
    })
    menu.append(
      h('div', { class: 'menu-item' }, h('label', null, poly, ' ', t('diff.polygons'))),
      h('div', { class: 'menu-item' }, h('label', null, t('diff.idFields'), ' ', ids)),
      h('p', null, t('diff.help')),
    )
    const r = btn.getBoundingClientRect()
    menu.style.top = `${r.bottom + 2}px`
    menu.style.left = `${Math.max(0, Math.min(r.left, window.innerWidth - 420))}px`
    menu.hidden = false
    btn.setAttribute('aria-expanded', 'true')
    poly.focus()
  })
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target as Node) && e.target !== btn) close()
  })
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      close()
      btn.focus()
    }
  })
}

async function main(): Promise<void> {
  const hashState = parseHash(location.hash, location.search, document.baseURI)
  const demoPromise = loadDemo()
  const prefs = loadPrefs()
  setLang(detectLang(hashState.lang, prefs.lang, navigator.languages))
  applyStaticStrings()
  setupStatus()
  measureBar()
  getProtocol()
  const idbOk = await openStore()
  if (!idbOk) log('warn', t('presets.memoryOnly'))
  const last = hashState.config ? undefined : await loadLast().catch(() => undefined)

  const initialView = hashState.view ?? hashState.config?.view ?? last?.view ?? WORLD_VIEW
  let maps: Record<SideId, MlMap>
  try {
    const common = {
      style: EMPTY_STYLE,
      center: [initialView.lng, initialView.lat] as [number, number],
      zoom: initialView.zoom,
      bearing: initialView.bearing ?? 0,
      pitch: initialView.pitch ?? 0,
      hash: false,
      // replaced by setExtraAttribution (the demo adds its ODbL attribution)
      attributionControl: false as const,
    }
    maps = { A: new MlMap({ ...common, container: 'map-a' }), B: new MlMap({ ...common, container: 'map-b' }) }
  } catch (e) {
    fatal(`${t('err.webgl')} (${e instanceof Error ? e.message : String(e)})`)
    return
  }
  // the swipe plugin computes its clip from the container size: wait for both maps (legacy)
  await Promise.all([maps.A, maps.B].map((m) => new Promise((resolve) => m.once('load', resolve))))

  for (const side of SIDES) setExtraAttribution(maps[side])
  const demo = await demoPromise
  byId('welcome-demo').hidden = !demo
  const app = new App(maps, byId('map-wrap'))
  app.needsInitialView = initialView === WORLD_VIEW
  if (hashState.lang) app.hashLang = hashState.lang
  app.controller.setMode(hashState.config?.mode ?? last?.mode ?? 'swipe')

  /** Applies a saved or shared config, restoring local files where possible. */
  async function openConfig(config: CompareConfig, interactive: boolean, presetName?: string): Promise<void> {
    const restored = await restoreFiles(config, interactive)
    for (const m of restored.mismatches) log('warn', t('restore.mismatch', { side: m.side, what: m.what.join(', ') }))
    if (config.view) jumpToView([app.maps.A, app.maps.B], config.view)
    byId('preset-name').textContent = presetName ? `— ${presetName}` : ''
    await app.applyConfig(config, restored.files)
    updateAttribution()
    if (restored.missing.length || restored.needsPermission.length)
      drawer.open(restored.needsPermission[0] ?? restored.missing[0] ?? 'A')
  }

  /** The demo's attribution (ODbL) on each map that shows demo tiles. */
  function updateAttribution(): void {
    for (const side of SIDES)
      setExtraAttribution(app.maps[side], isDemoTiles(app.sideConfig(side), demo) ? demo?.attribution : '')
  }
  const openDemo = () => {
    if (demo) void openConfig(structuredClone(demo.config), false, demo.name)
  }
  const openFixtures = () => void openConfig(fixturesConfig(document.baseURI), false)

  const drawer: Drawer = new Drawer({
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
    rememberFile: (_side, kind, picked) => rememberPicked(kind, picked),
    repermit: async (side) => {
      const restored = await restoreFiles(app.config, true)
      await app.applySide(side, app.sideConfig(side), { ...app.files[side], ...restored.files[side] })
    },
    reloadStyleFromDisk: async (side) => {
      const cfg = app.sideConfig(side)
      if (cfg.style.kind !== 'file' || !cfg.style.file.handleKey) return
      const r = await reopenHandle(await getHandle(cfg.style.file.handleKey), true)
      if (!('file' in r)) return
      const text = await r.file.text()
      const contentKey = await putStyleText(text)
      const next = structuredClone(cfg)
      if (next.style.kind === 'file') {
        next.style.file = { ...next.style.file, size: r.file.size, lastModified: r.file.lastModified }
        if (contentKey) next.style.file.contentKey = contentKey
      }
      await app.applySide(side, next, { ...app.files[side], style: r.file, styleText: text })
    },
  })

  const presets = setupPresetsMenu({
    current: () => ({ ...app.config, view: currentView(app.maps.A) }),
    open: (config, name) => void openConfig(config, true, name),
    demoAvailable: () => !!demo,
    openDemo,
    openFixtures,
  })
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  const saveSoon = () => {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void saveLast({ ...app.config, view: currentView(app.maps.A) }).catch(() => {}), 1000)
  }
  app.hooks.onChange = () => {
    updateAttribution()
    renderBar(app)
    drawer.refresh()
    byId('welcome').hidden = !(app.sides.A.status === 'empty' && app.sides.B.status === 'empty')
  }
  app.hooks.afterApply = (_app, ok) => {
    const cfg = { ...app.config, view: currentView(app.maps.A) }
    void saveLast(cfg).catch(() => {})
    const configured = [cfg.a, cfg.b].some((s) => s.tiles.kind !== 'none' || s.style.kind !== 'generic')
    if (ok && configured)
      void pushRecent(cfg)
        .then(() => presets.refresh())
        .catch(() => {})
  }
  app.maps.A.on('moveend', saveSoon)

  // Inspector: A|B columns when "compare both sides" is on (default in swipe and side-by-side)
  const inspectorHooks = {
    content: (map: MlMap, point: { x: number; y: number }, lngLat: import('maplibre-gl').LngLat) => {
      const self: SideId = app.maps.A === map ? 'A' : 'B'
      const prefsNow = loadPrefs()
      const compareOn = prefsNow.inspectorCompare ?? app.config.mode !== 'blink'
      const toggle = h('input', { type: 'checkbox', id: 'inspector-compare', checked: compareOn })
      const wrapEl = h('div')
      const render = () => {
        clear(wrapEl)
        const own = queryAround(map, point) as unknown as InspectFeature[]
        if (!toggle.checked) return void wrapEl.appendChild(popupContentFor(own))
        const other = app.maps[otherSide(self)]
        const otherFeatures = queryAround(other, other.project(lngLat)) as unknown as InspectFeature[]
        const [fa, fb] = self === 'A' ? [own, otherFeatures] : [otherFeatures, own]
        const idFields = app.config.diff.idFields
        wrapEl.appendChild(
          popupCompareContent(fa, fb, (f) =>
            fingerprint(
              {
                sourceLayer: f.sourceLayer,
                properties: f.properties,
                id: f.id,
                geometry: (f as { geometry?: never }).geometry,
              },
              idFields,
            ),
          ),
        )
      }
      toggle.addEventListener('change', () => {
        savePrefs({ ...loadPrefs(), inspectorCompare: toggle.checked })
        render()
      })
      render()
      return h('div', null, h('label', { class: 'compare-toggle' }, toggle, ' ', t('inspector.compare')), wrapEl)
    },
  }
  for (const side of SIDES) setupClickInspector(maps[side], inspectorHooks)
  const zooms = prefs.zoomButtons ?? DEFAULT_ZOOM_BUTTONS
  setupZoomButtons(() => app.maps, zooms)
  setupZoomAndHashSync(maps.A, () => app.updateHash())
  setupLayersPanel(app.layersHost())
  setupGhostCursor(app)
  setupDiffMenu(app)

  // blink: Space or the auto toggle switches the visible side
  const blinkMs = prefs.blinkMs ?? 800
  const blinkBtn = byId('blink-auto')
  let blinkTimer: ReturnType<typeof setInterval> | undefined
  const stopBlink = () => {
    clearInterval(blinkTimer)
    blinkTimer = undefined
    blinkBtn.setAttribute('aria-pressed', 'false')
  }
  const renderBlinkBtn = () => {
    blinkBtn.hidden = app.config.mode !== 'blink'
    blinkBtn.textContent = t('blink.toggle', { s: (blinkMs / 1000).toFixed(1) })
    if (app.config.mode !== 'blink') stopBlink()
  }
  blinkBtn.addEventListener('click', () => {
    if (blinkTimer) return stopBlink()
    blinkBtn.setAttribute('aria-pressed', 'true')
    blinkTimer = setInterval(() => {
      app.controller.toggleBlink()
      renderBar(app)
    }, blinkMs)
  })
  const baseOnChange = app.hooks.onChange
  app.hooks.onChange = (a) => {
    baseOnChange?.(a)
    renderBlinkBtn()
  }

  const bar = setupBar(app, {
    openDrawer: (side, from) => drawer.toggle(side, from),
    share: () => void share(app.config, () => app.shareHref()),
    onLangChange: (lang) => {
      savePrefs({ ...loadPrefs(), lang })
      applyStaticStrings()
      renderBar(app)
      renderBlinkBtn()
      drawer.refresh()
      rebuildLayerPanel(app.layersHost())
      if (app.config.diff.enabled) app.recomputeDiff()
    },
  })
  void bar
  setupShortcuts({
    zoom: (i) => {
      const z = zooms[i]
      if (z !== undefined) zoomTo(app.maps, z)
    },
    mode: (m) => app.setMode(m),
    blinkToggle: () => {
      if (app.config.mode !== 'blink') return false
      app.controller.toggleBlink()
      renderBar(app)
      return true
    },
    swap: () => {
      app.swap()
      drawer.resync()
    },
    toggleDiff: () => app.setDiff(!app.config.diff.enabled),
    escape: () => {
      if (document.querySelector('.menu:not([hidden])')) return
      if (drawer.isOpen) drawer.close()
      else closeInspectorPopup()
    },
    help: () => {
      const dlg = byId<HTMLDialogElement>('dialog')
      alertBox('')
      dlg.querySelector('p')?.replaceWith(shortcutsHelp())
    },
  })
  byId('welcome-demo').addEventListener('click', openDemo)
  byId('welcome-configure').addEventListener('click', (e) => drawer.open('A', e.currentTarget as HTMLElement))

  for (const err of hashState.errors) log('error', t('err.config', { detail: err }))
  renderBar(app)
  renderBlinkBtn()
  void gcFiles().catch(() => {})

  const config = hashState.config
  const untrusted = config ? untrustedHosts(config) : []
  // ?demo opens the demo, ?demo=fixtures the synthetic fixtures (e2e tests), unless the hash has a config
  const demoParam = new URLSearchParams(location.search).get('demo')
  if (!config && demoParam === 'fixtures') openFixtures()
  else if (!config && demoParam !== null && demo) openDemo()
  else if (config && (!untrusted.length || (await askTrust(untrusted)))) {
    if (hashState.view) config.view = hashState.view
    await openConfig(config, false)
  } else if (!config && last) {
    // session restore: the last config and view (local files: re-permission or pick again)
    app.needsInitialView = !last.view
    await openConfig(last, false)
  } else {
    byId('welcome').hidden = false
    log('info', t('status.ready'))
  }
}

main().catch((e) => {
  console.error(e)
  log('error', `fatal: ${e instanceof Error ? e.message : String(e)}`)
})
