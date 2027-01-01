// node tools/region-mips.mjs          Catalogue the byte boundary of the finest KTX2 level.
// node tools/region-mips.mjs --check  Verify the catalogue and the byte identity of every shared mip.
// node tools/region-mips.mjs --dry-run  Validate and count the payload without writing.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { read } from 'three/addons/libs/ktx-parse.module.js'
import { mipTail } from './geometry-codec.mjs'

const mode = process.argv[2] ?? '--write'
assert(['--check', '--dry-run', '--write'].includes(mode) && process.argv.length <= 3, 'Unknown options')
const root = new URL('../public/regions/', import.meta.url)
const output = new URL('../src/view/region-prefix.json', import.meta.url)
const files = (folder) => readdir(folder).then((names) => names.filter((name) => name.endsWith('.ktx2')).sort())
const source = await files(root)
const expected = {}
let originalBytes = 0,
  nearBytes = 0

for (const base of source.filter((name) => name.endsWith('-base.ktx2'))) {
  const id = base.slice(0, -'-base.ktx2'.length)
  let size
  for (const channel of ['base', 'tangent', 'orm']) {
    const name = id + '-' + channel + '.ktx2'
    const bytes = await readFile(new URL(name, root))
    const full = read(bytes)
    size ??= full.pixelWidth
    assert.equal(full.pixelWidth, size, name)
    assert.equal(full.pixelHeight, size, name)
    assert.equal(full.levels.length, 1 + Math.floor(Math.log2(size)), name)
    if (size <= 1024) continue

    // Keep the same UASTC blocks, DFD and Zstd streams. Only offsets,
    // dimensions and level count change. A 1536 atlas yields a 768 tail.
    const data = mipTail(bytes, 1024)
    const near = read(data)
    const drop = full.levels.length - near.levels.length
    assert.ok(drop > 0 && near.pixelWidth > 512 && near.pixelWidth <= 1024, name)
    assert.equal(near.pixelWidth, size >> drop, name)
    assert.equal(near.pixelHeight, near.pixelWidth, name)
    assert.deepEqual(near.dataFormatDescriptor, full.dataFormatDescriptor, name)
    for (const [i, level] of near.levels.entries()) {
      const original = full.levels[i + drop]
      assert.equal(level.uncompressedByteLength, original.uncompressedByteLength, name)
      assert.ok(Buffer.from(level.levelData).equals(original.levelData), name + ' mip ' + i)
    }
    const boundary = Number(bytes.readBigUInt64LE(80))
    assert.equal(drop, 1)
    assert.equal(boundary + Number(bytes.readBigUInt64LE(88)), bytes.length)
    assert.equal(boundary, data.length + 24)
    expected[name] = { boundary, sha256: createHash('sha256').update(bytes).digest('hex') }
    originalBytes += bytes.length
    nearBytes += data.length
  }
}
const filesWritten = Object.keys(expected).length
assert.ok(filesWritten, 'No large regional atlases found')
if (mode === '--write') await writeFile(output, JSON.stringify(expected, null, 2) + '\n')
if (mode === '--check')
  assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), expected, 'Stale regional texture index')
console.log(JSON.stringify({ files: filesWritten, originalBytes, nearBytes, mode }))
