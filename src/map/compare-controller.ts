/**
 * Compare modes (design §7.4). Owns the swipe `Compare` instance (vendored
 * maplibre-gl-compare) or the sync-move cleanup function.
 */
import syncMove from '@mapbox/mapbox-gl-sync-move'
import type { Map as MlMap } from 'maplibre-gl'
import type { CompareMode, SideId } from '../config/types'
import { Compare } from './vendor/maplibre-gl-compare'

export class CompareController {
  mode: CompareMode = 'swipe'
  private compare?: Compare
  private unsync?: () => void
  /** slider position as a fraction of the width, kept across re-creations */
  private sliderFraction = 0.5
  private blinkVisible: SideId = 'A'

  constructor(
    private maps: Record<SideId, MlMap>,
    private wrap: HTMLElement,
  ) {}

  /** Changes the maps' roles (after a swap) and re-creates the current mode. */
  setMaps(maps: Record<SideId, MlMap>): void {
    this.teardown()
    this.maps = maps
    this.setMode(this.mode, true)
  }

  get sliderPosition(): number {
    return this.compare?.currentPosition ?? this.sliderFraction * this.wrap.clientWidth
  }

  setMode(mode: CompareMode, force = false): void {
    if (mode === this.mode && !force && (this.compare || this.unsync)) return
    this.teardown()
    this.mode = mode
    this.wrap.dataset.mode = mode
    const { A, B } = this.maps
    for (const m of [A, B]) {
      const c = m.getContainer()
      c.style.clip = ''
      c.style.visibility = ''
    }
    A.getContainer().dataset.role = 'A'
    B.getContainer().dataset.role = 'B'
    // the CSS of data-mode changes the containers' sizes: let MapLibre catch up
    A.resize()
    B.resize()
    if (mode === 'swipe') {
      this.compare = new Compare(A, B, this.wrap, {})
      this.compare.setSlider(this.sliderFraction * this.wrap.clientWidth)
      this.compare.on('slideend', (e) => {
        this.sliderFraction = e.currentPosition / Math.max(1, this.wrap.clientWidth)
      })
    } else {
      B.jumpTo({ center: A.getCenter(), zoom: A.getZoom(), bearing: A.getBearing(), pitch: A.getPitch() })
      this.unsync = syncMove(A, B)
      if (mode === 'blink') this.showBlink(this.blinkVisible)
    }
  }

  /** Blink: which side is visible. B stays rendered (visibility:hidden), so it can be inspected. */
  showBlink(side: SideId): void {
    this.blinkVisible = side
    if (this.mode !== 'blink') return
    this.maps.B.getContainer().style.visibility = side === 'B' ? '' : 'hidden'
    this.wrap.dataset.blink = side
  }

  toggleBlink(): SideId {
    this.showBlink(this.blinkVisible === 'A' ? 'B' : 'A')
    return this.blinkVisible
  }

  get blinkSide(): SideId {
    return this.blinkVisible
  }

  private teardown(): void {
    if (this.compare) {
      this.sliderFraction = this.compare.currentPosition / Math.max(1, this.wrap.clientWidth)
      this.compare.remove()
      this.compare = undefined
    }
    this.unsync?.()
    this.unsync = undefined
    delete this.wrap.dataset.blink
  }

  destroy(): void {
    this.teardown()
  }
}
