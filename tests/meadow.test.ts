import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { neutral } from '../src/sim/aero'
import { frameById } from '../src/sim/fleet'
import { STEP } from '../src/sim/flight'
import { LandingShadow } from '../src/view/landing-shadow'
import { Resources } from '../src/view/landscape'
import { disposeTree } from '../src/view/studio'
import { quadtree } from '../src/view/terrain-grid'
import { TerrainPins } from '../src/view/terrain-pins'
import { meadowCrest, meadowPavement, meadowThermals } from '../src/world/meadow'
import { loadTerrain } from '../src/world/load'
import { Site } from '../src/world/site'
import { horizonSize, placeById, terrain } from '../src/world/terrain'
import { forecasts } from '../src/world/weather'

const place = placeById('meadow')!
const height = terrain(place)
const cirrus = frameById('cirrus')!
test('Meridian keeps the entire west infield and both extended approaches clear', () => {
  const s = new Site(place, cirrus)
  assert.equal(s.cold().pos.z, 127)
  for (const p of s.props) {
    const inside = Math.abs(p.x) - p.w / 2
    if (p.kind === 'tree') assert.ok(inside > 650)
    else {
      assert.ok(p.x - p.w / 2 >= 48)
      assert.ok(Math.abs(p.z) + p.d / 2 < 160)
    }
  }
  for (const x of [-90, -57, -42, -27, -11, 0, 11, 30, 45]) {
    for (let z = -1800; z <= 1800; z += 10) assert.equal(height(x, z), 0)
    for (const y of [0.2, 2.6, 9])
      assert.equal(s.grid.test(new Vector3(x, y, -1800), new Vector3(x, y, 1800), 2), false)
  }
  for (let z = 240; z <= place.depth; z += 4) {
    const width = 50 + 0.09 * z
    for (const end of [-1, 1])
      for (const x of [-width, 0, width]) {
        const h = height(x, z * end)
        if (z <= 1800) assert.equal(h, 0)
        assert.ok(h <= (z - 240) * Math.tan(Math.PI / 60))
      }
  }
})

test('the left-hand circuit stays above the field and clear of the operations apron', () => {
  for (const id of ['cirrus', 'trainer', 'turbine', 'whoop3', 'spark5']) {
    const s = new Site(place, frameById(id)!)
    const { gates } = s
    assert.equal(gates.length, 14)
    assert.equal(gates[0].axis.z, -1)
    assert.equal(gates.at(-1)!.center.x, 0)
    for (const [i, g] of gates.entries()) {
      assert.ok(g.center.x + g.radius < 48)
      const p = new Vector3()
      const next = gates[(i + 1) % gates.length]
      for (let j = 0; j <= 24; j++) {
        p.lerpVectors(g.center, next.center, j / 24)
        assert.ok(p.y - height(p.x, p.z) > g.radius)
        assert.equal(s.grid.test(p, p, g.radius), false)
      }
    }
  }
})

test('Cirrus can release and gain altitude with its motor off on the windward face', () => {
  const s = new Site(place, cirrus)
  s.air.configure(forecasts.ridge)
  const probe = { thermal: 0, gust: 0, wave: 0, background: 0, slope: 0 }
  const velocity = new Vector3()
  for (let z = -1700; z <= 1700; z += 50) {
    const crest = meadowCrest(z),
      x = crest - 222
    assert.ok(height(crest, z) > height(x, z) + 35)
    s.air.sample(x, height(x, z) + 135, z, 0, velocity, probe)
    assert.ok(probe.slope > 1)
  }
  const ship = s.airborne(true)
  const start = ship.pos.clone()
  const stick = { ...neutral(cirrus), throttle: 0 }
  for (let i = 0; i < 10 / STEP; i++) ship.step(stick)
  assert.equal(ship.phase, 'live')
  assert.ok(ship.pos.y > start.y + 10)
  assert.ok(ship.pos.z < start.z - 30)
  assert.ok(ship.dyn.rotor < 0.01)
  s.air.configure(forecasts.cumulus)
  for (const [x, z] of meadowThermals)
    assert.ok(s.air.cells.some((c) => c.x === x && c.z === z && c.base === height(x, z)))
})

test('wing shadows straddle the actual runway, grass and taxiway surface levels', () => {
  const s = new Site(place, cirrus)
  const ship = s.cold()
  const shadow = new LandingShadow(s)
  for (const [x, z, levels] of [
    [0, 205, [0.006]],
    [-42, 70, [0]],
    [32, -91, [0.004]],
    [76, 0, [0.004]],
    [11, 91, [0.004, 0.006]],
    [11, 100, [0, 0.006]],
    [48, -30, [0, 0.004]],
  ] as const) {
    ship.pos.x = x
    ship.pos.z = z
    shadow.update(ship)
    assert.ok(shadow.visible)
    const g = shadow.geometry
    const seen = new Set<number>()
    for (let i = 0; i < g.drawRange.count; i += 3) {
      const p = g.attributes.position
      const cx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3
      const cz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3
      const surface = meadowPavement(x + cx, z + cz)
      seen.add(surface)
      const clearance = ship.pos.y + p.getY(i) - surface
      assert.ok(clearance > 0 && clearance < 0.002)
    }
    assert.deepEqual(seen, new Set(levels))
  }
  disposeTree(shadow)
})

test('the extended terrain surrounds the flight box with a visible horizon and bounded residency', () => {
  const p = new Vector3()
  for (let x = -4096; x <= 4096; x += 64) {
    for (let z = -4096; z <= 4096; z += 128) {
      let near = 0,
        far = 0,
        west = Infinity,
        east = -Infinity,
        north = Infinity,
        south = -Infinity
      quadtree(
        p.set(x, 500, z),
        place.vis,
        (a, b, size) => {
          if (size >= 320) far++
          else near++
          west = Math.min(a, west)
          north = Math.min(b, north)
          east = Math.max(a + size, east)
          south = Math.max(b + size, south)
        },
        true,
      )
      assert.ok(near < 160 && far < 160 && near + far < 320)
      assert.ok(x - west >= place.vis && east - x >= place.vis && z - north >= place.vis && south - z >= place.vis)
    }
  }
})

test('tiles beyond the cover map cannot move trees in the next or previous row', () => {
  const props = [{ kind: 'tree' as const, x: -2540, y: 5, z: 60, w: 4, h: 10, d: 4, seed: 0 }]
  const pins = new TerrainPins({ props, height: () => 0 })
  const data = new Float32Array(16).fill(3)
  pins.apply({ x: -2560, z: 40, size: 40 }, 1, data, 0)
  assert.equal(pins.shifts.array[1], 3)
  pins.apply({ x: 2560, z: 0, size: 40 }, 1, data.fill(12), 0)
  assert.equal(pins.shifts.array[1], 3)
  pins.shifts.dispose()
})

test('the central daylight atlas keeps its 5 m pitch and fades before the far landscape', async (t) => {
  const pixels = new Uint8Array(horizonSize * horizonSize).fill(51)
  pixels[(horizonSize / 2 - 12) * horizonSize + horizonSize / 2 + 8] = 204
  t.mock.method(globalThis, 'fetch', async () => new Response(pixels))
  await loadTerrain(place)
  const resources = new Resources({ features: new Set() } as unknown as GPUDevice)
  try {
    resources.terrainLight(new Site(place, cirrus))
    assert.equal(resources.sunlight(42, -57), 0.8)
    assert.equal(resources.sunlight(47, -57), 0.2)
    assert.equal(resources.sunlight(2260, 0), 0.2)
    assert.ok(Math.abs(resources.sunlight(0, -2422.5) - 0.6) < 1e-8)
    for (const d of [-4100, -2560, 2560, 4100]) {
      assert.equal(resources.sunlight(d, 0), 1)
      assert.equal(resources.sunlight(0, d), 1)
    }
  } finally {
    resources.dispose()
  }
})
