import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { RegionFetch, regionalMips } from '../src/view/region-fetch'
import boundaries from '../src/view/region-prefix.json'

const signal = new AbortController().signal
const near = './regions/near/'
const root = './regions/'
const sample = 'forklift-base.ktx2'
const get = async (name: string) => new Uint8Array(await readFile('public/regions/' + name))

test('every regional prefix is a complete reduced KTX2, every promotion transfers exactly the missing bytes', async () => {
  assert.equal(Object.keys(boundaries).length, 30)
  for (const [name, { boundary }] of Object.entries(boundaries)) {
    const file = await get(name)
    const original = new DataView(file.buffer)
    const full = original.getUint32(20, true)
    assert.equal(boundary, Number(original.getBigUint64(80, true)))
    let loaded = 0
    const stream = new RegionFetch(async (url, { headers }) => {
      assert.equal(url, root + name)
      const h = new Headers(headers)
      const start = loaded ? boundary : 0,
        end = loaded ? file.length : boundary
      assert.equal(h.get('Range'), loaded ? 'bytes=' + boundary + '-' : 'bytes=0-' + (boundary - 1))
      assert.equal(h.get('If-Range'), loaded ? '"same"' : null)
      loaded += end - start
      return new Response(file.slice(start, end), {
        status: 206,
        headers: { ETag: '"same"', 'Content-Range': 'bytes ' + start + '-' + (end - 1) + '/' + file.length },
      })
    })
    const compressed = await stream.read(near + name, signal, full / 2)
    assert.equal(compressed.byteLength, boundary - 24)
    const half = new DataView(compressed)
    assert.equal(half.getUint32(20, true), full / 2)
    assert.equal(half.getUint32(24, true), full / 2)
    const levels = half.getUint32(40, true)
    assert.equal(levels, original.getUint32(40, true) - 1)
    for (let i = 0; i < levels; i++) {
      const at = 80 + 24 * i
      const position = Number(half.getBigUint64(at, true))
      const length = Number(half.getBigUint64(at + 8, true))
      assert.equal(half.getBigUint64(at + 16, true), original.getBigUint64(at + 40, true))
      assert.equal(position + 24, Number(original.getBigUint64(at + 24, true)))
      assert.equal(length, Number(original.getBigUint64(at + 32, true)))
      assert.ok(
        Buffer.from(compressed, position, length).equals(file.subarray(position + 24, position + 24 + length)),
      )
    }
    structuredClone(compressed, { transfer: [compressed] })
    assert.equal(compressed.byteLength, 0)
    assert.ok(Buffer.from(await stream.read(root + name, signal, full)).equals(file), name)
    assert.equal(loaded, file.length)
    stream.dispose()
  }
})

test('a static host ignoring Range transfers a texture once and reuses its full source for the upgrade', async () => {
  const file = await get(sample)
  let calls = 0
  const stream = new RegionFetch(async () => {
    calls++
    return new Response(file)
  })
  const middle = await stream.read(near + sample, signal, 1024)
  assert.equal(middle.byteLength, boundaries[sample].boundary - 24)
  assert.ok(Buffer.from(await stream.read(root + sample, signal, 2048)).equals(file))
  assert.equal(calls, 1)
  await stream.read(near + sample, signal, 1024)
  stream.drop('forklift')
  await stream.read(root + sample, signal, 2048)
  assert.equal(calls, 3)
  stream.dispose()
  await assert.rejects(stream.read(root + sample, signal), /Closed/)
  await assert.rejects(stream.read(root + sample, AbortSignal.abort()), { name: 'AbortError' })
})

for (const mode of ['weak', 'changed', 'range ignored', 'malformed', 'truncated']) {
  test('no cross-version assembly with ' + mode + ' ranges', async () => {
    const file = await get(sample)
    const old = file.slice()
    const boundary = boundaries[sample].boundary
    old[boundary - 117] ^= 31
    let calls = 0
    const stream = new RegionFetch(async (url, init) => {
      calls++
      const range = new Headers(init.headers).get('Range')
      if (!range) return new Response(file)
      if (calls === 1)
        return new Response(old.slice(0, boundary), {
          status: 206,
          headers: {
            ETag: mode === 'weak' ? 'W/"v1"' : '"v1"',
            'Content-Range': 'bytes 0-' + (boundary - 1) + '/' + file.length,
          },
        })
      if (mode === 'range ignored') return new Response(file)
      return new Response(file.slice(boundary + (mode === 'truncated' ? 1 : 0)), {
        status: 206,
        headers: {
          ETag: mode === 'changed' ? '"v2"' : '"v1"',
          'Content-Range':
            'bytes ' + (boundary + (mode === 'malformed' ? 4 : 0)) + '-' + (file.length - 1) + '/' + file.length,
        },
      })
    })
    await stream.read(near + sample, signal, 1024)
    const received = await stream.read(root + sample, signal, 2048)
    assert.ok(Buffer.from(received).equals(file))
    assert.equal(calls, mode === 'range ignored' ? 2 : 3)
    stream.dispose()
  })
}
test('reject damaged regional metadata before handing bytes to the transcoder', async () => {
  const file = await get(sample)
  const half = boundaries[sample].boundary
  assert.throws(() => regionalMips(file.buffer, 768))
  assert.throws(() => regionalMips(file.slice(0, half - 1).buffer, 1024, file.length))
  assert.throws(() => regionalMips(file.slice(0, half).buffer, 1024, file.length - 1))
  const corrupt = file.slice()
  new DataView(corrupt.buffer).setBigUint64(104, BigInt(file.length), true)
  assert.throws(() => regionalMips(corrupt.buffer, 1024), /offset/)
})

test('a static host with weak validators still transfers each byte once for unmodified files', async () => {
  const file = await get(sample)
  const split = boundaries[sample].boundary
  let loaded = 0
  const stream = new RegionFetch(async (_, init) => {
    const headers = new Headers(init.headers)
    assert.ok(headers.has('Range'))
    assert.ok(!headers.has('If-Range'))
    const from = loaded,
      to = loaded ? file.length : split
    loaded = to
    return new Response(file.slice(from, to), {
      status: 206,
      headers: {
        ETag: 'W/"cache"',
        'Content-Range': 'bytes ' + from + '-' + (to - 1) + '/' + file.length,
      },
    })
  })
  await stream.read(near + sample, signal, 1024)
  assert.ok(Buffer.from(await stream.read(root + sample, signal, 2048)).equals(file))
  assert.equal(loaded, file.length)
  stream.dispose()
})
