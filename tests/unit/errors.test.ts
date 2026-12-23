import { describe, expect, it, vi } from 'vitest'
import { checkUrlBeforeFetch, classifyFetchFailure, isSafari, UserError } from '../../src/sources/errors'
import { basename, detectTileUrlFormat, encodingFromUrl } from '../../src/sources/resolve-tiles'
import { setLang } from '../../src/i18n'

const CHROME = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36'
const SAFARI = 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const FIREFOX = 'Mozilla/5.0 (Macintosh; rv:140.0) Gecko/20100101 Firefox/140.0'
const https = (ua: string) => ({ protocol: 'https:', userAgent: ua })

describe('checkUrlBeforeFetch (mixed content, localhost, LNA)', () => {
  it('lets everything through from an http page', () => {
    expect(checkUrlBeforeFetch('http://example.org/a.pmtiles', { protocol: 'http:', userAgent: SAFARI })).toEqual({
      ok: true,
    })
  })
  it('blocks plain http hosts from https', () => {
    const r = checkUrlBeforeFetch('http://example.org/a.pmtiles', https(CHROME))
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error.key).toBe('err.mixedContent')
  })
  it('localhost: Safari blocked, Chrome warned (LNA prompt), Firefox allowed', () => {
    const safari = checkUrlBeforeFetch('http://localhost:8090/a.pmtiles', https(SAFARI))
    expect(!safari.ok && safari.error.key).toBe('err.mixedContent')
    expect(checkUrlBeforeFetch('pmtiles://http://127.0.0.1:8090/a.pmtiles', https(CHROME))).toEqual({
      ok: true,
      note: 'err.localhostInfo',
    })
    expect(checkUrlBeforeFetch('http://localhost:8090/a.pmtiles', https(FIREFOX))).toEqual({
      ok: true,
      note: undefined,
    })
  })
  it('private network over http: Chrome only (LNA), others blocked', () => {
    expect(checkUrlBeforeFetch('http://192.168.1.10/a.pmtiles', https(CHROME)).ok).toBe(true)
    expect(checkUrlBeforeFetch('http://192.168.1.10/a.pmtiles', https(FIREFOX)).ok).toBe(false)
  })
  it('https targets are fine', () => {
    expect(checkUrlBeforeFetch('https://x.org/a.pmtiles', https(SAFARI))).toEqual({ ok: true })
  })
  it('detects Safari', () => {
    expect(isSafari(SAFARI)).toBe(true)
    expect(isSafari(CHROME)).toBe(false)
  })
})

describe('classifyFetchFailure', () => {
  it('maps pmtiles errors to messages', async () => {
    expect((await classifyFetchFailure('https://x/a.pmtiles', new Error('Bad response code: 404'))).key).toBe(
      'err.http',
    )
    expect(
      (
        await classifyFetchFailure(
          'https://x/a.pmtiles',
          new Error(
            'Server returned no content-length header or content-length exceeding request. Check that your storage backend supports HTTP Byte Serving.',
          ),
        )
      ).key,
    ).toBe('err.noRange')
    expect(
      (await classifyFetchFailure('https://x/a.pmtiles', new Error('Wrong magic number for PMTiles archive'))).key,
    ).toBe('err.notPmtiles')
    expect((await classifyFetchFailure('https://x/a.pmtiles', new Error('Archive is spec version 4 but…'))).key).toBe(
      'err.notPmtiles',
    )
  })
  it('CORS: the fetch fails but an opaque no-cors probe succeeds', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null))
    vi.stubGlobal('fetch', fetchMock)
    expect((await classifyFetchFailure('https://x/a.pmtiles', new TypeError('Failed to fetch'))).key).toBe('err.cors')
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ mode: 'no-cors' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    vi.stubGlobal('navigator', { userAgent: FIREFOX })
    vi.stubGlobal('location', { protocol: 'https:' })
    expect((await classifyFetchFailure('https://x/a.pmtiles', new TypeError('Failed to fetch'))).key).toBe(
      'err.network',
    )
    vi.stubGlobal('navigator', { userAgent: CHROME })
    expect((await classifyFetchFailure('http://localhost:8090/a.pmtiles', new TypeError('Failed to fetch'))).key).toBe(
      'err.lnaDenied',
    )
    vi.unstubAllGlobals()
  })
  it('messages exist in both languages', () => {
    const e = new UserError('err.http', { status: 404, url: 'x/a' })
    setLang('en')
    expect(String(e)).toBe('HTTP 404 for x/a')
    setLang('fr')
    expect(String(e)).toBe('HTTP 404 pour x/a')
    setLang('en')
  })
})

describe('tile URL detection', () => {
  it.each([
    ['https://x/a.pmtiles', 'pmtiles'],
    ['https://x/a.pmtiles?v=1', 'pmtiles'],
    ['pmtiles://https://x/a', 'pmtiles'],
    ['https://x/{z}/{x}/{y}.pbf', 'xyz'],
    ['https://x/{z}/{x}/{y}.mlt', 'xyz'],
    ['https://x/tiles.json', 'tilejson'],
    ['https://x/planet', 'tilejson'],
  ])('%s → %s', (url, fmt) => expect(detectTileUrlFormat(url)).toBe(fmt))
  it('MLT from the extension, basename without the template', () => {
    expect(encodingFromUrl('https://x/{z}/{x}/{y}.mlt')).toBe('mlt')
    expect(encodingFromUrl('https://x/{z}/{x}/{y}.pbf')).toBe('mvt')
    expect(basename('https://x/tiles/v3/{z}/{x}/{y}.pbf')).toBe('v3')
    expect(basename('pmtiles://https://x/a%20b.pmtiles')).toBe('a b.pmtiles')
  })
})
