// Offline helpers for the project's static, single-buffer glTF sources.
// Texture bytes never pass through the mesh codec. Keep virtual, decoded
// offsets separate from offsets in the file so no fallback copy is shipped.
import { strict as assert } from 'node:assert'
import { readFile, writeFile } from 'node:fs/promises'
import { MeshoptEncoder as encoder } from 'meshoptimizer/encoder'
import { MeshoptDecoder as decoder } from 'meshoptimizer/decoder'

export const codec = 'EXT_meshopt_compression'
const pad4 = (n) => (4 - (n % 4)) % 4
export function extension(g, key) {
  for (const list of ['extensionsRequired', 'extensionsUsed']) {
    g[list] ??= []
    if (!g[list].includes(key)) g[list].push(key)
  }
}
export async function source(file) {
  const data = await readFile(file)
  assert.equal(data.readUInt32LE(0), 0x46546c67)
  assert.equal(data.readUInt32LE(4), 2)
  assert.equal(data.readUInt32LE(8), data.length)
  const end = 20 + data.readUInt32LE(12)
  const g = JSON.parse(data.toString('utf8', 20, end))
  const start = end + 8
  assert.equal(g.buffers.length, 1, 'Supply the editable uncompressed source: ' + file)
  const views = g.bufferViews.map((v) => {
    assert.equal(v.buffer, 0)
    const base = start + (v.byteOffset || 0)
    const bytes = data.subarray(base, base + v.byteLength)
    assert.equal(bytes.length, v.byteLength)
    return bytes
  })
  return { g, views }
}

export function append(doc, bytes, settings = {}) {
  const idx = doc.g.bufferViews.push({ buffer: 0, byteLength: bytes.length, ...settings }) - 1
  doc.views.push(bytes)
  return idx
}

export function values(doc, id, dimensions) {
  const a = doc.g.accessors[id]
  const v = doc.g.bufferViews[a.bufferView]
  const b = doc.views[a.bufferView]
  const [width, method, divisor] = {
    5120: [1, 'readInt8', 127],
    5121: [1, 'readUInt8', 255],
    5122: [2, 'readInt16LE', 32767],
    5123: [2, 'readUInt16LE', 65535],
    5125: [4, 'readUInt32LE', 4294967295],
    5126: [4, 'readFloatLE', 1],
  }[a.componentType]
  const out = dimensions === 1 ? new Uint32Array(a.count) : new Float32Array(a.count * dimensions)
  const stride = v.byteStride || dimensions * width
  for (let i = 0; i < a.count; i++)
    for (let j = 0; j < dimensions; j++) {
      const x = b[method]((a.byteOffset || 0) + stride * i + width * j)
      out[i * dimensions + j] = a.normalized ? Math.max(-1, x / divisor) : x
    }
  return out
}
function roundTrip(raw, packed, info) {
  const { mode, count, byteStride } = info
  const output = Buffer.alloc(count * byteStride)
  decoder.decodeGltfBuffer(output, count, byteStride, packed, mode)
  if (mode !== 'TRIANGLES') return assert(output.equals(raw), 'Attribute decode was not lossless')
  // The triangle codec can cycle the first vertex while preserving winding.
  const Type = byteStride === 2 ? Uint16Array : Uint32Array
  const a = new Type(raw.buffer, raw.byteOffset, count),
    b = new Type(output.buffer, output.byteOffset, count)
  for (let i = 0; i < count; i += 3) {
    if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) continue
    assert(
      (a[i] === b[i + 1] && a[i + 1] === b[i + 2] && a[i + 2] === b[i]) ||
        (a[i] === b[i + 2] && a[i + 1] === b[i] && a[i + 2] === b[i + 1]),
      'Changed triangle',
    )
  }
}
export async function pack(doc, path) {
  await Promise.all([encoder.ready, decoder.ready])
  const { g, views } = doc
  extension(g, codec)
  let fallback = 0,
    total = 0,
    payload = 0
  const parts = []
  for (const [idx, view] of g.bufferViews.entries()) {
    const attr = view.target === 34962,
      index = view.target === 34963
    const raw = views[idx]
    let bytes = raw
    if (attr || index) {
      const mode = index ? 'TRIANGLES' : 'ATTRIBUTES'
      const stride = index
        ? g.accessors.find((a) => a.bufferView === idx).componentType === 5125
          ? 4
          : 2
        : view.byteStride
      const count = raw.byteLength / stride
      assert(Number.isInteger(count) && count > 0, 'Inconsistent buffer view')
      const compressed = encoder.encodeGltfBuffer(raw, count, stride, mode, 0)
      const info = {
        buffer: 0,
        byteOffset: total,
        byteLength: compressed.byteLength,
        byteStride: stride,
        count,
        mode,
      }
      roundTrip(raw, compressed, info)
      view.buffer = 1
      view.byteOffset = fallback
      view.extensions = { ...view.extensions, [codec]: info }
      fallback += raw.byteLength + pad4(raw.byteLength)
      bytes = compressed
      payload += bytes.byteLength
    } else {
      view.byteOffset = total
    }
    const fill = pad4(bytes.byteLength)
    parts.push(bytes, Buffer.alloc(fill))
    total += bytes.byteLength + fill
  }
  g.buffers = [{ byteLength: total }, { byteLength: fallback, extensions: { [codec]: { fallback: true } } }]
  const json = Buffer.from(JSON.stringify(g))
  const jLength = json.length + pad4(json.length)
  const header = Buffer.alloc(20)
  const binary = Buffer.alloc(8)
  const length = 28 + jLength + total
  ;[0x46546c67, 2, length, jLength, 0x4e4f534a].forEach((v, i) => header.writeUInt32LE(v, i * 4))
  binary.writeUInt32LE(total)
  binary.writeUInt32LE(0x004e4942, 4)
  await writeFile(
    path,
    Buffer.concat([header, json, Buffer.alloc(jLength - json.length, 32), binary, ...parts], length),
  )
  return { length, payload, decoded: fallback }
}

// Keep a byte-identical tail of the offline-filtered mip chain for the
// distance material. Removing whole level records retains 8-byte alignment.
export function mipTail(data, limit = 512) {
  const width = data.readUInt32LE(20),
    height = data.readUInt32LE(24)
  const count = data.readUInt32LE(40)
  assert.equal(data.readUInt32LE(44), 2) // Independent Zstandard levels.
  assert.equal(Number(data.readBigUInt64LE(64)), 0)
  const drop = Math.max(0, Math.ceil(Math.log2(Math.max(width, height) / limit)))
  if (!drop) return data
  assert(drop < count)
  const levels = 24 * drop
  const end = Number(data.readBigUInt64LE(80 + levels) + data.readBigUInt64LE(88 + levels))
  const out = Buffer.concat([data.subarray(0, 80), data.subarray(80 + levels, end)])
  out.writeUInt32LE(Math.max(1, width >> drop), 20)
  out.writeUInt32LE(Math.max(1, height >> drop), 24)
  out.writeUInt32LE(count - drop, 40)
  for (const key of [48, 56]) if (data.readUInt32LE(key)) out.writeUInt32LE(data.readUInt32LE(key) - levels, key)
  for (let k = 0; k < count - drop; k++) {
    const offset = 80 + k * 24
    out.writeBigUInt64LE(out.readBigUInt64LE(offset) - BigInt(levels), offset)
  }
  return out
}
