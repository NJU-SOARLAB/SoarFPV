import assert from 'node:assert/strict'
import test from 'node:test'
import { loadDEM } from '../server/topography'
import type { Vec } from '../src/sim/arena'
import { frameById } from '../src/sim/fleet'
import { bakeIrradiance, irradianceInput, irradianceScale, type IrradianceVolume } from '../src/view/irradiance-bake'
import { Site } from '../src/world/site'
import { places, placeById } from '../src/world/terrain'
import type { Prop } from '../src/world/objects'

loadDEM('public')

// The same world -> texel mapping as a clamp-to-edge trilinear sampler.
function sample(volume: IrradianceVolume, x: number, y: number, z: number) {
  const { min, size, span, data } = volume
  const pos = [x, y, z].map((v, i) => Math.min(size[i] - 1, Math.max(0, ((v - min[i]) * size[i]) / span[i] - 0.5)))
  const rgb = [0, 0, 0, 0]
  for (let corner = 0; corner < 8; corner++) {
    let at = 0,
      weight = 1
    for (let k = 2; k >= 0; k--) {
      const low = Math.floor(pos[k]),
        fraction = pos[k] - low
      const high = (corner >> k) & 1
      weight *= high ? fraction : 1 - fraction
      at = at * size[k] + Math.min(size[k] - 1, low + high)
    }
    for (let c = 0; c < 4; c++) rgb[c] += weight * (data[4 * at + c] / 255) * (c === 3 ? 1 : irradianceScale)
  }
  return rgb
}

function fixture(props: Prop[] = [], height = (x: number, z: number) => 0) {
  const place = { ...placeById('field')!, angle: [1, 0.7, 0] as Vec }
  const input = irradianceInput({ place, props, height })
  input.min = [-18, -3, -18]
  input.size = [30, 12, 30]
  input.span = [36, 12, 36]
  input.heights = Float32Array.from({ length: 31 * 31 }, (_, i) =>
    height(-18 + 1.2 * (i % 31), -18 + 1.2 * Math.floor(i / 31)),
  )
  return input
}

test('the transferable probe field changes above and below an overhang and remains continuous through ground level', () => {
  const open = fixture()
  const copy = structuredClone(open, { transfer: [open.heights.buffer] })
  assert.equal(open.heights.byteLength, 0)
  const clear = bakeIrradiance(copy)
  const v = structuredClone(clear, { transfer: [clear.data.buffer] })
  assert.equal(clear.data.byteLength, 0)
  const roof: Prop = { kind: 'bridge', x: 0, y: 4, z: 0, w: 20, h: 0.5, d: 20, seed: 0 }
  const covered = bakeIrradiance(fixture([roof]))
  const below = sample(covered, 0, 1.5, 0),
    above = sample(covered, 0, 6, 0)
  const air = sample(v, 0, 1.5, 0),
    floor = sample(v, 0, 0, 0)
  assert.equal(air[3], 1)
  assert.ok(below[3] < 0.84 && above[3] > 0.97)
  assert.ok(above[0] > 2 * below[0] && air[0] > 1.45 * below[0])
  assert.ok(floor[0] > 0.04 && Math.abs(floor[0] - sample(v, 0, 0.5, 0)[0]) < 0.003)
  assert.deepEqual(sample(v, 0, 5, 500), [0, 0, 0, 1])
  assert.deepEqual(sample(v, -500, 1, 3), [0, 0, 0, 1])
})

test('a sunlit container bounces its paint color and changing solar azimuth reverses the lit face', () => {
  function wall(seed: number, sun = 1) {
    const input = fixture([{ kind: 'container', x: 0, y: 4, z: 0, w: 2, h: 8, d: 12, seed }])
    input.place.angle[0] = sun
    return bakeIrradiance(input)
  }
  const rust = wall(0),
    blue = wall(0.001),
    west = wall(0, -1)
  const warm = sample(rust, 2.2, 2, 0),
    cold = sample(blue, 2.2, 2, 0)
  assert.ok(warm[0] > 3 * cold[0] && cold[2] > 2 * warm[2])
  assert.equal(warm[3], cold[3])
  assert.ok(warm[0] > 3 * sample(rust, -2.2, 2, 0)[0])
  assert.ok(sample(west, -2.2, 2, 0)[0] > 3 * sample(west, 2.2, 2, 0)[0])
})

test('a raised ridge blocks skylight and bounced sun independently of the prop list', () => {
  const clear = bakeIrradiance(fixture())
  const ridge = bakeIrradiance(fixture([], (x) => (x > 3 && x < 10 ? 7 : 0)))
  const a = sample(clear, 0, 0.5, 0),
    b = sample(ridge, 0, 0.5, 0)
  assert.ok(a[3] - b[3] > 0.07)
  assert.ok(b[0] < a[0] * 0.8)
})

test('a water plane replaces the seabed bounce while preserving an unobstructed sky', () => {
  const input = fixture()
  const dry = sample(bakeIrradiance(input), 0, 1.5, 0)
  input.place.water = 1.25
  const sea = bakeIrradiance(input)
  const wet = sample(sea, 0, 1.5, 0)
  assert.ok(wet[0] < 0.5 * dry[0] && wet[2] > 2 * wet[0])
  assert.ok(wet[3] === 1 && dry[3] === 1)
  assert.deepEqual(sample(sea, 0, 1.25, 0), wet)
})

test('garage partitions occlude the light-to-surface and surface-to-probe segments', () => {
  const place = placeById('garage')!
  const input = irradianceInput({ place, props: [], height: () => 0 })
  input.lights = [{ x: -3, y: 2.8, z: 2, intensity: 150, rgb: [1, 0, 0] }]
  const clear = bakeIrradiance(input)
  input.props.push({
    kind: 'column',
    x: 0,
    y: place.ceiling / 2,
    z: 0,
    w: 0.35,
    h: place.ceiling,
    d: 2 * place.depth,
    seed: 0,
  })
  const wall = bakeIrradiance(input)
  const lit = sample(wall, -2, 1.3, 2),
    occluded = sample(wall, 2, 1.3, 2)
  assert.ok(lit[0] > 0.25 && lit[0] > 8 * occluded[0])
  assert.ok(sample(clear, 2, 1.3, 2)[0] > 5 * occluded[0])
  assert.ok(sample(wall, 0.4, 1.3, 2)[0] < 0.05)
})

test('sunlight admitted by the hangar high windows bounces off the floor while the roof blocks overhead light', () => {
  const place = placeById('hangar')!
  const input = irradianceInput({ place, props: [], height: () => 0 })
  input.lights = []
  const side = bakeIrradiance(input)
  const overhead = bakeIrradiance({ ...input, place: { ...place, angle: [0, 1, 0] } })
  const end = bakeIrradiance({ ...input, place: { ...place, angle: [0, 0.55, -1] } })
  assert.ok(sample(side, 5, 0.25, 5)[0] > 2 * sample(overhead, 5, 0.25, 5)[0])
  assert.ok(sample(side, 20, 8.8, 0)[2] > 2 * sample(side, 20, 8.8, 31)[2])
  assert.deepEqual(sample(end, 0, 0.4, -15), sample(overhead, 0, 0.4, -15))
  assert.ok(sample(end, 0, 10.5, -34)[0] > 2 * sample(end, 0, 5.5, -34)[0])
})

for (const p of places)
  test(p.id + ' bakes its own terrain, wet surfaces, lighting and aircraft-specific obstructions', () => {
    const site = new Site(p, frameById(p.indoor ? 'whoop3' : 'spark5')!)
    const input = irradianceInput(site)
    const v = bakeIrradiance(input)
    assert.equal(v.data.length, 4 * v.size[0] * v.size[1] * v.size[2])
    assert.ok(v.data.byteLength < 1024 * 1024)
    const launch = sample(v, 0, 0.2, 32)
    assert.ok(launch[3] > 0.75 && launch[0] > 0 && launch[2] > 0)
    if (!p.indoor) {
      assert.ok(launch[3] > 0.89)
      assert.deepEqual(sample(v, 0, 180, 0), [0, 0, 0, 1])
      assert.ok(sample(v, p.id === 'meadow' ? 76 : 20, 1.5, 0)[3] < launch[3] - 0.13)
    }
    if (p.dem) assert.ok(input.heights.some((h) => Math.abs(h) > 1))
    if (p.id === 'field') {
      const small = irradianceInput(new Site(p, frameById('whoop3')!))
      const bay = (o: Prop) => o.kind === 'hangar' && o.x === 20 && o.z === 0
      assert.ok(input.props.some(bay) && !small.props.some(bay))
      const empty = bakeIrradiance(small)
      assert.ok(sample(empty, 20, 1.5, 0)[3] > sample(v, 20, 1.5, 0)[3] + 0.12)
    }
    if (p.id === 'garage') {
      const left = sample(v, -13, 1.5, 13),
        right = sample(v, 13, 1.5, 13)
      assert.ok(left[2] > 0.2 && left[2] > left[0] * 3)
      assert.ok(right[0] > 0.2 && right[0] > right[2] * 2)
    }
    if (p.id === 'hangar') {
      const lamp = sample(v, 13, 1.5, 13)
      assert.ok(lamp[0] > 0.16 && lamp[0] > lamp[2] * 1.25)
      assert.ok(sample(v, 20, 8.8, 0)[2] > 1.6 * sample(v, 20, 8.8, 31)[2])
    }
    if (p.id === 'canyon') {
      const sand = sample(v, 47, 1.5, 0)
      assert.ok(sand[0] > sand[1] * 1.7)
    }
  })
