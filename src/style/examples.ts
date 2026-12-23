/**
 * Bundled example styles (public/examples/, design §6.2). The legacy `loadProdStyleBase` became
 * `loadExampleStyle(id)`, with the same cache.
 */
import type { StyleSpecification } from 'maplibre-gl'
import type { ViewState } from '../config/types'
import { UserError } from '../sources/errors'

export interface ExampleInfo {
  id: string
  name: string
  description: string
  sourceToReplace: string
  view?: ViewState
}

let indexCache: Promise<ExampleInfo[]> | undefined
const styleCache = new Map<string, Promise<StyleSpecification>>()

export function exampleUrl(id: string): string {
  return new URL(`./examples/${id}.style.json`, document.baseURI).href
}

export function listExamples(): Promise<ExampleInfo[]> {
  indexCache ??= fetch(new URL('./examples/index.json', document.baseURI))
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => [])
  return indexCache
}

export function loadExampleStyle(id: string): Promise<StyleSpecification> {
  let p = styleCache.get(id)
  if (!p) {
    p = fetch(exampleUrl(id)).then(async (res) => {
      if (!res.ok) throw new UserError('err.http', { status: res.status, url: `examples/${id}` })
      return (await res.json()) as StyleSpecification
    })
    p.catch(() => styleCache.delete(id))
    styleCache.set(id, p)
  }
  return p
}
