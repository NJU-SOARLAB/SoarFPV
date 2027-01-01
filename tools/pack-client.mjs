// Compress once at build time. The same Node process ticks the authoritative
// flight simulation at 120 Hz, so requests must never run a compressor.
import { readFile, writeFile, readdir, mkdir, rm } from 'node:fs/promises'
import { join, relative, sep, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { brotliCompressSync, gzipSync, constants } from 'node:zlib'

const root = 'dist/client',
  output = 'dist/packed'
const catalog = Object.create(null)
await rm(output, { recursive: true, force: true })
for (const name of (await readdir(root, { recursive: true, withFileTypes: true })).filter((x) => x.isFile())) {
  const file = join(name.parentPath, name.name)
  const key = relative(root, file).split(sep).join('/')
  const raw = await readFile(file)
  const digest = createHash('sha256').update(raw).digest('base64url').slice(0, 20)
  const meta = (catalog[key] = { size: raw.length, digest })
  if (!/\.(js|html|css|svg|glb|hdr|txt|json|wasm)$/.test(key) || raw.length < 960) continue
  const high = /\.(html|js|css|svg|json|txt)$/.test(key)
  const candidates = {
    br: brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: high ? 9 : 4 } }),
    gzip: gzipSync(raw, { level: high ? 9 : 5 }),
  }
  for (const [kind, compressed] of Object.entries(candidates)) {
    if (compressed.length > raw.length * 0.95) continue
    const dest = join(output, key + '.' + kind)
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, compressed)
    meta[kind] = compressed.length
  }
}
await writeFile('dist/catalog.json', JSON.stringify(catalog))
