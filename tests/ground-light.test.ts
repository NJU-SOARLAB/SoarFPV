import assert from 'node:assert/strict'
import { test } from 'node:test'
import { groundCover, mountainLight } from '../src/view/ground-light'
import { places } from '../src/world/terrain'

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
  const mask = groundCover({ props: Array(100).fill(tree) }, n)
  assert.equal(mask[254 * n + 258], 81)
  assert.equal(mask[250 * n + 258], 255)
  assert.equal(mask[258 * n + 254], 255)
})
