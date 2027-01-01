import type { IncomingMessage, ServerResponse } from 'node:http'
import { createReadStream, readFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.gz': 'application/octet-stream',
  '.hdr': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain',
  '.json': 'application/json',
}
type Entry = { size: number; digest: string; br?: number; gzip?: number }
const headers = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'none'",
  'Permissions-Policy': 'microphone=(), camera=(), geolocation=(), gamepad=(self)',
}
export function encodingFor(accept: string, entry: Entry) {
  const weights = new Map<string, number>()
  for (const pair of accept.toLowerCase().split(',')) {
    const [name, param] = pair.trim().split(/\s*;\s*/)
    const q = param === undefined ? 1 : Number(param.replace(/^q\s*=\s*/, ''))
    if (Number.isFinite(q) && q >= 0 && q <= 1) weights.set(name, q)
  }
  const weight = (n: string) => weights.get(n) ?? weights.get('*') ?? 0
  const br = entry.br ? weight('br') : 0
  const gz = entry.gzip ? weight('gzip') : 0
  return br > 0 && br >= gz ? 'br' : gz > 0 ? 'gzip' : undefined
}

// Only independently compressed texture levels need byte ranges. A single
// range stays a single bounded file read. Other clients get the full file.
function textureRange(value: string, size: number) {
  const parts = /^bytes=(\d*)-(\d*)$/i.exec(value.trim())
  if (!parts || (!parts[1] && !parts[2])) return
  const suffix = !parts[1]
  const first = suffix ? Math.max(0, size - Number(parts[2])) : Number(parts[1])
  const last = suffix || !parts[2] ? size - 1 : Math.min(size - 1, Number(parts[2]))
  return first <= last ? { start: first, end: last } : null
}

export function clientFiles(root: string) {
  const catalog = JSON.parse(readFileSync(resolve(root, '..', 'catalog.json'), 'utf8')) as Record<string, Entry>
  return (req: IncomingMessage, res: ServerResponse, key: string) => {
    // The exact public build manifest is the allowlist. Compressed sidecars,
    // source maps, filesystem paths and unpublished project files stay private.
    const mime = types[extname(key)]
    if (!mime || !Object.hasOwn(catalog, key)) return res.writeHead(404).end()
    const entry = catalog[key]
    const encoding = encodingFor(req.headers['accept-encoding'] ?? '', entry)
    const file = encoding ? resolve(root, '..', 'packed', key + '.' + encoding) : resolve(root, key)
    const etag = '"' + entry.digest + '-' + (encoding ?? 'raw') + '"'
    const seekable = key.startsWith('regions/') && key.endsWith('.ktx2') && !encoding
    const response = {
      ...headers,
      'Content-Type': mime,
      'Cache-Control': key.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'private, no-cache',
      Vary: 'Accept-Encoding',
      ETag: etag,
      ...(seekable ? { 'Accept-Ranges': 'bytes' } : {}),
      ...(encoding ? { 'Content-Encoding': encoding } : {}),
    }
    if (
      req.headers['if-none-match']?.split(',').some((v) => v.trim().replace(/^W\//, '') === etag || v.trim() === '*')
    )
      return res.writeHead(304, response).end()
    const h = req.headers
    const range =
      seekable && req.method === 'GET' && h.range && (!h['if-range'] || h['if-range'] === etag)
        ? textureRange(h.range, entry.size)
        : undefined
    if (range === null)
      return res.writeHead(416, { ...response, 'Content-Range': 'bytes */' + entry.size, 'Content-Length': 0 }).end()
    if (range)
      res.writeHead(206, {
        ...response,
        'Content-Range': 'bytes ' + range.start + '-' + range.end + '/' + entry.size,
        'Content-Length': range.end - range.start + 1,
      })
    else res.writeHead(200, { ...response, 'Content-Length': encoding ? entry[encoding] : entry.size })
    if (req.method === 'HEAD') return res.end()
    const stream = createReadStream(file, range)
    res.once('close', () => stream.destroy())
    stream.on('error', () => res.destroy()).pipe(res)
  }
}
