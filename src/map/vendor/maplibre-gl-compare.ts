/**
 * Vendored from @maplibre/maplibre-gl-compare 0.5.0 (index.js), ported to TypeScript.
 *
 * Why vendored (design risk R1): the published package is CommonJS and does
 * `require("events")`, a Node built-in that Vite externalises for the browser, so
 * `new Compare()` throws "EventEmitter is not a constructor" in a Vite build. MapLibre v6
 * itself works fine with the plugin's logic. Changes from upstream: a tiny emitter instead of
 * Node's EventEmitter, types, no `window.maplibregl` global, `remove()` clears `clip` with ''.
 *
 * Copyright (c) 2021 MapLibre contributors
 * Copyright (c) 2016, Mapbox
 *
 * Permission to use, copy, modify, and/or distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 */
import syncMove from '@mapbox/mapbox-gl-sync-move'
import type { Map as MlMap } from 'maplibre-gl'

export interface CompareOptions {
  orientation?: 'vertical' | 'horizontal'
  mousemove?: boolean
}

type SlideEndListener = (e: { currentPosition: number }) => void

export class Compare {
  options: CompareOptions
  currentPosition = 0
  private _mapA: MlMap
  private _mapB: MlMap
  private _horizontal: boolean
  private _listeners = new Set<SlideEndListener>()
  private _swiper: HTMLDivElement
  private _controlContainer: HTMLDivElement
  private _bounds: DOMRect
  private _clearSync: () => void
  private _onResize: () => void

  constructor(a: MlMap, b: MlMap, container: string | HTMLElement, options: CompareOptions = {}) {
    this.options = options
    this._mapA = a
    this._mapB = b
    this._horizontal = options.orientation === 'horizontal'
    this._swiper = document.createElement('div')
    this._swiper.className = this._horizontal ? 'compare-swiper-horizontal' : 'compare-swiper-vertical'
    this._controlContainer = document.createElement('div')
    this._controlContainer.className = this._horizontal
      ? 'maplibregl-compare maplibregl-compare-horizontal'
      : 'maplibregl-compare'
    this._controlContainer.appendChild(this._swiper)

    const target = typeof container === 'string' ? document.querySelector(container) : container
    if (!target) throw new Error('Cannot find element with specified container selector.')
    target.appendChild(this._controlContainer)

    this._bounds = b.getContainer().getBoundingClientRect()
    this._setPosition((this._horizontal ? this._bounds.height : this._bounds.width) / 2)

    this._clearSync = syncMove(a, b)
    this._onResize = () => {
      this._bounds = b.getContainer().getBoundingClientRect()
      if (this.currentPosition) this._setPosition(this.currentPosition)
    }
    b.on('resize', this._onResize)

    if (options.mousemove) {
      a.getContainer().addEventListener('mousemove', this._onMove)
      b.getContainer().addEventListener('mousemove', this._onMove)
    }
    this._swiper.addEventListener('mousedown', this._onDown)
    this._swiper.addEventListener('touchstart', this._onDown)
  }

  private _setPointerEvents(v: string): void {
    this._controlContainer.style.pointerEvents = v
    this._swiper.style.pointerEvents = v
  }

  private _onDown = (e: MouseEvent | TouchEvent): void => {
    if ('touches' in e) {
      document.addEventListener('touchmove', this._onMove)
      document.addEventListener('touchend', this._onTouchEnd)
    } else {
      document.addEventListener('mousemove', this._onMove)
      document.addEventListener('mouseup', this._onMouseUp)
    }
  }

  private _setPosition(pos: number): void {
    const x = Math.min(pos, this._horizontal ? this._bounds.height : this._bounds.width)
    const transform = this._horizontal ? `translate(0, ${x}px)` : `translate(${x}px, 0)`
    this._controlContainer.style.transform = transform
    const clipA = this._horizontal ? `rect(0, 999em, ${x}px, 0)` : `rect(0, ${x}px, ${this._bounds.height}px, 0)`
    const clipB = this._horizontal
      ? `rect(${x}px, 999em, ${this._bounds.height}px,0)`
      : `rect(0, 999em, ${this._bounds.height}px,${x}px)`
    this._mapA.getContainer().style.clip = clipA
    this._mapB.getContainer().style.clip = clipB
    this.currentPosition = x
  }

  private _onMove = (e: MouseEvent | TouchEvent): void => {
    if (this.options.mousemove) this._setPointerEvents('touches' in e ? 'auto' : 'none')
    this._setPosition(this._horizontal ? this._getY(e) : this._getX(e))
  }

  private _onMouseUp = (): void => {
    document.removeEventListener('mousemove', this._onMove)
    document.removeEventListener('mouseup', this._onMouseUp)
    this._fire()
  }

  private _onTouchEnd = (): void => {
    document.removeEventListener('touchmove', this._onMove)
    document.removeEventListener('touchend', this._onTouchEnd)
    this._fire()
  }

  private _point(e: MouseEvent | TouchEvent): { clientX: number; clientY: number } {
    return 'touches' in e ? (e.touches[0] ?? { clientX: 0, clientY: 0 }) : e
  }

  private _getX(e: MouseEvent | TouchEvent): number {
    const x = this._point(e).clientX - this._bounds.left
    return Math.max(0, Math.min(x, this._bounds.width))
  }

  private _getY(e: MouseEvent | TouchEvent): number {
    const y = this._point(e).clientY - this._bounds.top
    return Math.max(0, Math.min(y, this._bounds.height))
  }

  private _fire(): void {
    for (const fn of this._listeners) fn({ currentPosition: this.currentPosition })
  }

  /** Set the position of the slider, in pixels from the left (or top). */
  setSlider(x: number): void {
    this._setPosition(x)
  }

  on(type: 'slideend', fn: SlideEndListener): this {
    if (type === 'slideend') this._listeners.add(fn)
    return this
  }

  off(type: 'slideend', fn: SlideEndListener): this {
    if (type === 'slideend') this._listeners.delete(fn)
    return this
  }

  remove(): void {
    this._clearSync()
    this._mapB.off('resize', this._onResize)
    for (const m of [this._mapA, this._mapB]) {
      const c = m.getContainer()
      c.style.clip = ''
      c.removeEventListener('mousemove', this._onMove)
    }
    this._swiper.removeEventListener('mousedown', this._onDown)
    this._swiper.removeEventListener('touchstart', this._onDown)
    this._controlContainer.remove()
  }
}
