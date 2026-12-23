/**
 * User-facing errors (design §9). A UserError carries an i18n key and its variables, so the
 * message is rendered in the current language when it is shown.
 */
import { t, type MessageKey } from '../i18n'
import { shortUrl } from '../ui/dom'

export class UserError extends Error {
  override name = 'UserError'
  constructor(
    public key: MessageKey,
    public vars: Record<string, string | number> = {},
    public detail?: string,
    public extra?: unknown,
  ) {
    super(key)
  }
  /** The message in the current language. */
  override toString(): string {
    return t(this.key, this.vars)
  }
}

export function messageOf(e: unknown): string {
  if (e instanceof UserError) return e.toString()
  if (e instanceof Error) return e.message
  return String(e)
}

const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1)$/i
const PRIVATE = /^(10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|[^.]+\.local)$/i

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK.test(host) || host.endsWith('.localhost')
}

export type UrlCheck = { ok: true; note?: MessageKey } | { ok: false; error: UserError }

interface PageContext {
  protocol: string
  userAgent: string
}

export function isSafari(ua: string): boolean {
  return /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Android/.test(ua)
}
export function isChromium(ua: string): boolean {
  return /Chrome|Chromium|Edg\//.test(ua)
}

/**
 * Checks a URL before fetching it (mixed content, localhost from an https page, private
 * network). Nothing is fetched when the browser would block it anyway.
 */
export function checkUrlBeforeFetch(url: string, page?: PageContext): UrlCheck {
  const ctx = page ?? {
    protocol: globalThis.location?.protocol ?? 'http:',
    userAgent: globalThis.navigator?.userAgent ?? '',
  }
  let u: URL
  try {
    u = new URL(url.replace(/^pmtiles:\/\//, ''), globalThis.location?.href)
  } catch {
    return { ok: true }
  }
  if (ctx.protocol !== 'https:' || u.protocol !== 'http:') return { ok: true }
  const host = u.hostname
  if (isLoopbackHost(host)) {
    if (isSafari(ctx.userAgent)) return { ok: false, error: new UserError('err.mixedContent') }
    return { ok: true, note: isChromium(ctx.userAgent) ? 'err.localhostInfo' : undefined }
  }
  if (PRIVATE.test(host) && isChromium(ctx.userAgent)) return { ok: true, note: 'err.localhostInfo' }
  return { ok: false, error: new UserError('err.mixedContent') }
}

/**
 * Turns a failed fetch into a UserError: HTTP status, CORS (an opaque no-cors probe succeeds),
 * Local Network Access denied (loopback/private host on Chromium), or a plain network error.
 */
export async function classifyFetchFailure(url: string, err: unknown): Promise<UserError> {
  if (err instanceof UserError) return err
  const short = shortUrl(url)
  const raw = err instanceof Error ? err.message : String(err)
  const status = /Bad response code: (\d+)/.exec(raw)?.[1]
  if (status) return new UserError('err.http', { status, url: short })
  if (/Byte Serving|content-length/i.test(raw)) return new UserError('err.noRange', {}, raw)
  if (/Wrong magic number|spec version/i.test(raw)) return new UserError('err.notPmtiles', {}, raw)
  if (err instanceof TypeError) {
    try {
      await fetch(url.replace(/^pmtiles:\/\//, ''), { mode: 'no-cors', method: 'GET', cache: 'no-store' })
      return new UserError('err.cors', {}, raw)
    } catch {
      try {
        const host = new URL(url.replace(/^pmtiles:\/\//, '')).hostname
        if (
          (isLoopbackHost(host) || PRIVATE.test(host)) &&
          isChromium(navigator.userAgent) &&
          location.protocol === 'https:'
        )
          return new UserError('err.lnaDenied', {}, raw)
      } catch {
        // not a URL: fall through
      }
      return new UserError('err.network', { url: short, detail: raw }, raw)
    }
  }
  return new UserError('err.network', { url: short, detail: raw }, raw)
}

/** fetch() wrapper: pre-checks the URL and classifies failures. */
export async function fetchChecked(url: string, init?: RequestInit): Promise<Response> {
  const check = checkUrlBeforeFetch(url)
  if (!check.ok) throw check.error
  let res: Response
  try {
    res = await fetch(url, init)
  } catch (e) {
    throw await classifyFetchFailure(url, e)
  }
  if (!res.ok) throw new UserError('err.http', { status: res.status, url: shortUrl(url) })
  return res
}
