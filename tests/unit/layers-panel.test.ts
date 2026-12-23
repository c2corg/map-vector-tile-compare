import { describe, expect, it } from 'vitest'
import { ORIGINAL_VISIBILITY } from '../../src/map/visibility'
import { applyHiddenLayers } from '../../src/ui/layers-panel'

/** Minimal stand-in for a MapLibre map: a style whose layers carry their original visibility. */
function fakeMap(layers: { id: string; sl: string; original: 'visible' | 'none' }[]) {
  const vis = new Map(layers.map((l) => [l.id, l.original]))
  return {
    vis,
    getStyle: () => ({
      layers: layers.map((l) => ({
        id: l.id,
        type: 'line',
        source: 's',
        'source-layer': l.sl,
        metadata: { [ORIGINAL_VISIBILITY]: l.original },
      })),
    }),
    getLayoutProperty: (id: string) => vis.get(id),
    setLayoutProperty: (id: string, _p: string, v: 'visible' | 'none') => void vis.set(id, v),
  }
}

describe('applyHiddenLayers', () => {
  it("hides a source-layer, then restores each layer's own visibility from the style", () => {
    const map = fakeMap([
      { id: 'route-hiking', sl: 'route', original: 'none' },
      { id: 'route-ferry', sl: 'route', original: 'visible' },
      { id: 'road', sl: 'transportation', original: 'visible' },
    ])
    // @ts-expect-error partial map
    applyHiddenLayers(map, new Set())
    expect(map.vis.get('route-hiking')).toBe('none')
    expect(map.vis.get('route-ferry')).toBe('visible')
    // @ts-expect-error partial map
    applyHiddenLayers(map, new Set(['route']))
    expect(map.vis.get('route-ferry')).toBe('none')
    expect(map.vis.get('road')).toBe('visible')
    // @ts-expect-error partial map
    applyHiddenLayers(map, new Set())
    expect(map.vis.get('route-hiking')).toBe('none')
    expect(map.vis.get('route-ferry')).toBe('visible')
  })
})
