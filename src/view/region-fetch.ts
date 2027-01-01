import boundaries from './region-prefix.json'

const prefix: Record<string, { boundary: number; sha256: string }> = boundaries
const nearPath = './regions/near/'
const root = './regions/'
const limit = 24 * 1024 * 1024
type Stored = { bytes: ArrayBuffer; total: number; validator?: string }
type Transport = (url: string, init: RequestInit) => Promise<Response>

// KTX2 stores its smallest mips first, with independently compressed
// Zstandard frames. The first region ends immediately before mip 0.
// Remove one index entry and rebase the metadata, leaving every compressed
// block unchanged. This new buffer can be transferred to a Basis worker.
export function regionalMips(source: ArrayBuffer, side: number, total = source.byteLength) {
  const header = new DataView(source)
  const base = Number(header.getBigUint64(80, true))
  const levels = header.getUint32(40, true) - 1
  if (
    header.getUint32(0) !== 0xab4b5458 ||
    header.getUint32(4) !== 0x203230bb ||
    header.getUint32(20, true) !== side * 2 ||
    header.getUint32(24, true) !== side * 2 ||
    levels !== 1 + Math.floor(Math.log2(side)) ||
    header.getUint32(44, true) !== 2 ||
    header.getBigUint64(64, true) !== 0n ||
    base < 104 + 24 * levels ||
    base > source.byteLength ||
    base + Number(header.getBigUint64(88, true)) !== total
  )
    throw Error('Invalid regional mip index')
  const bytes = source.slice(24, base)
  new Uint8Array(bytes, 0, 80).set(new Uint8Array(source, 0, 80))
  const view = new DataView(bytes)
  for (const [i, v] of [
    [20, side],
    [24, side],
    [40, levels],
  ])
    view.setUint32(i, v, true)
  for (const key of [48, 56]) {
    const offset = view.getUint32(key, true)
    if (offset) view.setUint32(key, offset - 24, true)
  }
  for (let i = 0; i < levels; i++) {
    const at = 80 + 24 * i
    const offset = Number(view.getBigUint64(at, true))
    const length = Number(view.getBigUint64(at + 8, true))
    if (offset < 104 + 24 * levels || !length || offset + length > base) throw Error('Invalid regional mip offset')
    view.setBigUint64(at, BigInt(offset - 24), true)
  }
  return bytes
}

function partial(response: Response) {
  if (response.status !== 206 || response.headers.has('Content-Encoding')) return
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(response.headers.get('Content-Range') ?? '')
  if (!match) return
  const [first, last, total] = match.slice(1).map(Number)
  if (first > last || last >= total || !Number.isSafeInteger(total)) return
  return { first, last, total }
}

// Cache only compressed source bytes. Never combine ranges across a release:
// use If-Range for a strong ETag, or check the reassembled file against
// the build-time digest on static hosts that provide no strong validator.
// Hosts that ignore Range send the original once, reused on the next approach.
export class RegionFetch {
  private readonly kept = new Map<string, Stored>()
  private disposed = false
  constructor(private readonly transport: Transport = (url, init) => fetch(url, init)) {}

  private keep(name: string, item: Stored) {
    this.kept.delete(name)
    this.kept.set(name, item)
    let size = 0
    for (const value of this.kept.values()) size += value.bytes.byteLength
    for (const [key, value] of this.kept) {
      if (size <= limit) break
      size -= value.bytes.byteLength
      this.kept.delete(key)
    }
  }
  private async whole(url: string, signal: AbortSignal) {
    const response = await this.transport(url, { signal })
    if (response.status !== 200) throw Error(url + ' ' + response.status)
    return response.arrayBuffer()
  }

  read = async (url: string, signal: AbortSignal, size?: number): Promise<ArrayBuffer> => {
    signal.throwIfAborted()
    if (this.disposed) throw Error('Closed region stream')
    const near = url.startsWith(nearPath)
    const name = url.slice(near ? nearPath.length : root.length)
    const file = root + name
    const split = prefix[name]?.boundary
    if (near && size) {
      if (!split) return regionalMips(await this.whole(file, signal), size)
      const response = await this.transport(file, { signal, headers: { Range: 'bytes=0-' + (split - 1) } })
      const range = partial(response)
      const tag = response.headers.get('ETag')
      if (range?.first === 0 && range.last === split - 1) {
        const bytes = await response.arrayBuffer()
        signal.throwIfAborted()
        if (bytes.byteLength !== split) throw Error('Truncated texture prefix')
        const mips = regionalMips(bytes, size, range.total)
        const validator = tag?.startsWith('"') && tag.endsWith('"') ? tag : undefined
        if (!this.disposed) this.keep(name, { bytes, total: range.total, validator })
        return mips
      }
      // A server without byte serving can still provide a complete atlas.
      if (response.status !== 200) await response.body?.cancel()
      const bytes = await (response.status === 200 ? response.arrayBuffer() : this.whole(file, signal))
      signal.throwIfAborted()
      const mips = regionalMips(bytes, size)
      if (!this.disposed) this.keep(name, { bytes, total: bytes.byteLength })
      return mips
    }
    const prev = this.kept.get(name)
    if (!prev) return this.whole(url, signal)
    this.kept.delete(name)
    if (prev.bytes.byteLength === prev.total) return prev.bytes
    const start = prev.bytes.byteLength
    const response = await this.transport(url, {
      signal,
      headers: { Range: 'bytes=' + start + '-', ...(prev.validator ? { 'If-Range': prev.validator } : {}) },
    })
    if (response.status === 200) return response.arrayBuffer()
    const range = partial(response)
    if (
      range?.first === start &&
      range.last === prev.total - 1 &&
      range.total === prev.total &&
      (!prev.validator || response.headers.get('ETag') === prev.validator)
    ) {
      const top = await response.arrayBuffer()
      signal.throwIfAborted()
      if (top.byteLength + start === prev.total) {
        const restored = new Uint8Array(prev.total)
        restored.set(new Uint8Array(prev.bytes))
        restored.set(new Uint8Array(top), start)
        if (prev.validator) return restored.buffer
        const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', restored))
        signal.throwIfAborted()
        const digest = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
        if (digest === prefix[name].sha256) return restored.buffer
      }
    } else await response.body?.cancel()
    return this.whole(url, signal)
  }
  drop(id: string) {
    for (const channel of ['base', 'tangent', 'orm']) this.kept.delete(id + '-' + channel + '.ktx2')
  }
  dispose() {
    this.disposed = true
    this.kept.clear()
  }
}
