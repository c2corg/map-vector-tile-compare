/**
 * PMTiles protocol singleton (legacy `new pmtiles.Protocol()` + `addProtocol`) and
 * SideFileSource: local files keyed per side, so that A and B can both be `base.pmtiles` from
 * different folders without the protocol cache mixing them up (design §5).
 */
import { addProtocol } from 'maplibre-gl'
import { PMTiles, Protocol, TileType, type Header, type RangeResponse, type Source } from 'pmtiles'
import type { SideId, TileEncoding } from '../config/types'
import { checkUrlBeforeFetch, classifyFetchFailure, UserError } from './errors'

let protocol: Protocol | undefined

export function getProtocol(): Protocol {
  if (!protocol) {
    protocol = new Protocol({ metadata: false })
    addProtocol('pmtiles', protocol.tile)
  }
  return protocol
}

let nonceCounter = 0

export class SideFileSource implements Source {
  readonly key: string
  constructor(
    public file: File,
    side: SideId,
  ) {
    // a fresh nonce per pick, so re-picking an edited file is not served from the cache
    this.key = `file-${side}-${Date.now().toString(36)}${(nonceCounter++).toString(36)}/${file.name}`
  }
  getKey(): string {
    return this.key
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: await this.file.slice(offset, offset + length).arrayBuffer() }
  }
}

export interface OpenedPmtiles {
  pm: PMTiles
  /** URL for the style source, e.g. `pmtiles://https://x/a.pmtiles` or `pmtiles://file-A-…/a.pmtiles` */
  sourceUrl: string
  header: Header
  metadata: Record<string, unknown>
  encoding: TileEncoding
}

/** Opens a PMTiles archive (URL or local file), checks its header and reads its metadata. */
export async function openPmtiles(input: { url: string } | { file: File; side: SideId }): Promise<OpenedPmtiles> {
  const proto = getProtocol()
  let pm: PMTiles
  let url = ''
  if ('url' in input) {
    url = input.url.replace(/^pmtiles:\/\//, '')
    const check = checkUrlBeforeFetch(url)
    if (!check.ok) throw check.error
    pm = new PMTiles(url)
  } else {
    pm = new PMTiles(new SideFileSource(input.file, input.side))
  }
  let header: Header
  let metadata: unknown
  try {
    header = await pm.getHeader()
    metadata = await pm.getMetadata()
  } catch (e) {
    if ('file' in input) {
      const msg = e instanceof Error ? e.message : String(e)
      if (/Wrong magic number|spec version/i.test(msg)) throw new UserError('err.notPmtiles', {}, msg)
      throw e
    }
    throw await classifyFetchFailure(url, e)
  }
  if ([TileType.Png, TileType.Jpeg, TileType.Webp, TileType.Avif].includes(header.tileType))
    throw new UserError('err.raster')
  proto.add(pm) // replaces a previous instance with the same key: re-applying refreshes the cache
  return {
    pm,
    sourceUrl: `pmtiles://${pm.source.getKey()}`,
    header,
    metadata: typeof metadata === 'object' && metadata ? (metadata as Record<string, unknown>) : {},
    encoding: header.tileType === TileType.Mlt ? 'mlt' : 'mvt',
  }
}
