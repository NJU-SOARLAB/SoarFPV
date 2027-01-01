import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { groundCover } from '../src/view/ground-light'
import { mountainLight } from '../tools/horizon'
import { horizon, loadTerrain } from '../src/world/load'
import { AssetError } from '../src/ui/errors'
import { places, hasGround, horizonSize } from '../src/world/terrain'

test('a flat apron stays lit and a ridge shields the terrain down-sun', () => {
  const place = { ...places[0], angle: [1, 0.4, 0] as [number, number, number] }
  const n = 128
  const flat = mountainLight({ place, height: () => 0 }, n)
  assert.ok(flat.every((x) => x === 255))
  const ridge = mountainLight({ place, height: (x) => (Math.abs(x) < 71 ? 230 : 0) }, n)
  const j = 64 * n
  assert.ok(ridge[j + 59] < ridge[j + 69] * 0.63)
  assert.equal(ridge[j + 15], 255)
})
test('ground footprints are bounded, world aligned and independent of camera LOD', () => {
  const n = 512
  const tree = { kind: 'tree' as const, x: 25, y: 4, z: -15, w: 12, h: 8, d: 12, seed: 0.42 }
  const mask = groundCover({ props: Array(100).fill(tree), height: () => 0, place: places[0] }, n)
  assert.equal(mask[2 * (254 * n + 258)], 81)
  assert.equal(mask[2 * (250 * n + 258)], 255)
  assert.equal(mask[2 * (258 * n + 254)], 255)
})

test('distant tree shadows follow sun azimuth and shorten on a rising slope', () => {
  const n = 1024
  const tree = { kind: 'tree' as const, x: 2.5, y: 15, z: 2.5, w: 12, h: 30, d: 12, seed: 0.12 }
  function render(sun: number, slope: number) {
    const mask = groundCover(
      { props: [tree], height: (x) => slope * (x - tree.x), place: { ...places[0], angle: [sun, 0.5, 0] } },
      n,
    )
    return (delta: number, channel = 1) => mask[2 * (512 * n + 512 + delta) + channel]
  }
  const flat = render(1, 0),
    up = render(1, -0.5),
    down = render(1, 0.61),
    west = render(-1, 0)
  assert.ok(flat(-8) < 140)
  assert.equal(flat(-8, 0), 255)
  assert.equal(flat(8), 255)
  assert.equal(west(8), flat(-8))
  assert.ok(up(-4) < 140)
  assert.equal(up(-8), 255)
  assert.equal(down(-8), 255)
  assert.equal(render(0, 0)(0), 255)
})
test('every terrain has a complete horizon with a lit apron and shaded slopes', () => {
  const outdoor = places.filter(hasGround)
  assert.deepEqual(new Set(outdoor.map((p) => p.id)), new Set(['field', 'meadow', 'sierra', 'canyon', 'islands']))
  for (const p of outdoor) {
    const buf = gunzipSync(readFileSync('public/light/' + p.id + '.gz'))
    assert.equal(buf.length, horizonSize ** 2)
    assert.ok(buf[(horizonSize / 2) * (horizonSize + 1)] > 172, p.id)
    assert.ok(
      buf.some((x) => x < 155),
      p.id,
    )
  }
})
test('incomplete illumination is rejected, can retry, and valid maps stay cached', async (t) => {
  const field = places.find((p) => p.id === 'field')!
  const compressed = readFileSync('public/light/field.gz')
  const pixels = gunzipSync(compressed)
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(compressed))
  request.mock.mockImplementationOnce(async () => new Response(new Uint8Array([255, 255])))
  await assert.rejects(loadTerrain(field), AssetError)
  assert.throws(() => horizon(field))
  await loadTerrain(field)
  await loadTerrain(field)
  assert.equal(request.mock.callCount(), 2)
  assert.deepEqual(Buffer.from(horizon(field)), pixels)
  const uncompressed = gunzipSync(readFileSync('public/light/islands.gz'))
  request.mock.mockImplementationOnce(async () => new Response(uncompressed))
  const island = places.find((p) => p.id === 'islands')!
  await loadTerrain(island)
  assert.deepEqual(Buffer.from(horizon(island)), uncompressed)
  await loadTerrain(places.find((p) => p.id === 'hangar')!)
  assert.equal(request.mock.callCount(), 3)
})
