/**
 * A tiny static server for public/fixtures/ on another origin (random port), with HTTP Range
 * support and optional CORS: Playwright's route.fulfill() bypasses CORS checks, so a real
 * cross-origin server is needed to test CORS failures and the trusted-hosts banner.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import type { AddressInfo } from 'node:net'

const ROOT = path.join(import.meta.dirname, '../../public/fixtures')

export async function startTileServer(opts: {
  cors: boolean
}): Promise<{ origin: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    if (opts.cors) {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Headers', 'Range')
      res.setHeader('Access-Control-Expose-Headers', 'Content-Range, ETag, Content-Length')
    }
    if (req.method === 'OPTIONS') return void res.writeHead(204).end()
    const file = path.join(ROOT, decodeURIComponent((req.url ?? '/').split('?')[0]!))
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile())
      return void res.writeHead(404).end()
    const buf = fs.readFileSync(file)
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '')
    if (m) {
      const start = Number(m[1])
      const end = Math.min(m[2] ? Number(m[2]) : buf.length - 1, buf.length - 1)
      res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${buf.length}`, 'Content-Length': end - start + 1 })
      return void res.end(buf.subarray(start, end + 1))
    }
    res.writeHead(200, { 'Content-Length': buf.length })
    res.end(buf)
  })
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))
  const { port } = server.address() as AddressInfo
  return { origin: `http://localhost:${port}`, close: () => new Promise((r) => server.close(() => r())) }
}
