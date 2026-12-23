/**
 * Tiny DOM builder. Text always goes through textContent / text nodes, attributes through
 * properties or setAttribute: no HTML strings, so tile/style/URL values can't inject markup (D8).
 */
type Child = Node | string | number | null | undefined | false
type Attrs = Record<string, unknown> & {
  class?: string
  style?: Partial<CSSStyleDeclaration>
  dataset?: Record<string, string>
  on?: Partial<Record<keyof HTMLElementEventMap, (e: Event) => void>>
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs | null = null,
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue
      if (k === 'class') el.className = String(v)
      else if (k === 'style') Object.assign(el.style, v)
      else if (k === 'dataset') Object.assign(el.dataset, v)
      else if (k === 'on') {
        for (const [ev, fn] of Object.entries(v as Record<string, EventListener>)) el.addEventListener(ev, fn)
      } else if (k in el && !k.startsWith('aria') && k !== 'role' && k !== 'for') {
        ;(el as unknown as Record<string, unknown>)[k] = v
      } else el.setAttribute(k === 'htmlFor' ? 'for' : k, v === true ? '' : String(v))
    }
  }
  append(el, children)
  return el
}

export function append(el: Node, children: (Child | Child[])[]): void {
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c)
  }
}

/** Removes all children (replaces the legacy `panel.innerHTML = ''`). */
export function clear(el: Element): void {
  el.replaceChildren()
}

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) throw new Error(`#${id} not found`)
  return el as T
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/** Shortens a URL for messages: host + last path segment. */
export function shortUrl(u: string): string {
  try {
    const url = new URL(u.replace(/^pmtiles:\/\//, ''))
    const parts = url.pathname.split('/').filter(Boolean)
    const last = parts.pop() ?? ''
    return parts.length ? `${url.host}/…/${last}` : `${url.host}/${last}`
  } catch {
    return u.length > 60 ? u.slice(0, 57) + '…' : u
  }
}
