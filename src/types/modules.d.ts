declare module '@mapbox/mapbox-gl-sync-move' {
  import type { Map } from 'maplibre-gl'
  /** Synchronises the camera of the given maps; returns a function that stops it. */
  export default function syncMove(...maps: Map[]): () => void
}
