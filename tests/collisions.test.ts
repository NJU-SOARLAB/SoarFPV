import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { neutral } from '../src/sim/aero'
import { frameById } from '../src/sim/fleet'
import { random } from '../src/sim/math'
import { Grid, type Solid } from '../src/world/objects'
import { addColliders } from '../src/world/object-colliders'
import { makeArena, Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'
import { treeProfile } from '../src/world/tree-profile'

const frame = frameById('spark5')!
const radius = frame.span * 0.68
const point = (x: number, y: number, z: number) => new Vector3(x, y, z)

test('the real FPV integrator clears the air under a fir and beside the narrower tower shaft, but still hits each centre', () => {
  const site = new Site(placeById('field')!, frame)
  const arena = makeArena('field', frame.id)!
  const tree = site.props.find((p) => p.kind === 'tree' && Math.hypot(p.x - 100.243, p.z - 167.322) < 0.005)!
  const tower = site.props.find((p) => p.kind === 'tower')!
  assert.equal(treeProfile(tree, site.place).model, 'fir')
  for (const [p, offset, altitude, distance, speed, steps] of [
    [tree, 1.42, tree.y - tree.h / 2 + 2, 1.7, 16, 32],
    [tower, 3.4, 6, 8, 28, 80],
  ] as const) {
    for (const direct of [false, true]) {
      const x = p.x + (direct ? 0 : offset)
      const a = point(x, altitude, p.z + distance),
        b = point(x, altitude, p.z - distance)
      assert.equal(site.grid.test(a, b, radius), direct)
      assert.equal(site.obstructed(a.toArray(), b.toArray()), direct)
      assert.equal(arena.obstructed(b.toArray(), a.toArray()), direct)
      const flight = site.cold().place(x, a.z, 0).launch(altitude, speed)
      for (let i = 0; i < steps; i++) flight.step(neutral(frame))
      assert.equal(flight.phase, direct ? 'crashed' : 'live')
      if (!direct) assert.ok(flight.pos.z < p.z - distance * 0.9)
    }
  }
  const c = point(tree.x + 1.42, tree.y + tree.h * 0.13, tree.z)
  assert.ok(site.grid.test(c, c, radius))
  const roof = point(tower.x + 3.4, 11.2, tower.z)
  assert.ok(site.grid.test(roof, roof, radius))
  const lodge = site.props.find((p) => p.kind === 'house' && p.x === -200 && p.z === 53)!
  const a = point(lodge.x + lodge.w * 0.45, lodge.y + lodge.h * 0.4, lodge.z - 1.4)
  assert.equal(site.collision(a, a.clone().add(point(0, 0, 2.8)), radius), null)
  assert.ok(site.grid.test(point(lodge.x, lodge.y, lodge.z), point(lodge.x, lodge.y, lodge.z), radius))
})

test('masts, antenna bracing, roof edges and office canopies preserve adjacent flyable air', () => {
  const city = new Site(placeById('metro')!, frame)
  const office = city.props.find(
    (o) => o.kind === 'office' && Math.abs(o.x) < 490 && Math.abs(o.z) < 516 && o.h > 80,
  )!
  const front = office.x + office.w / 2,
    az = office.z + 0.13 * office.d
  assert.ok(city.grid.test(point(front + 0.85, 2, az), point(front + 0.85, 6, az), radius))
  assert.ok(!city.grid.test(point(front + 0.85, 1, az), point(front + 0.85, 3.4, az), radius))
  const antenna = city.props.find((o) => o.kind === 'antenna')!
  const centre = point(antenna.x, 3.5, antenna.z)
  assert.ok(!city.grid.test(centre, centre, radius))
  assert.ok(city.grid.test(centre, centre.clone().add(point(0, 11, 0)), radius))
  const radiusAtHalf = antenna.w * (0.51 - (0.41 * 0.5) / 17)
  const joint = point(antenna.x + radiusAtHalf, (antenna.h * 0.5) / 17, antenna.z + radiusAtHalf)
  assert.ok(city.grid.test(joint, joint, 0))

  const coast = placeById('docks')!
  const out: Solid[] = []
  addColliders(out, { kind: 'crane', x: -50, z: 0, y: 25, h: 50, w: 69, d: 45, seed: 0.2 }, coast, () => 0)
  const crane = new Grid(out, 24)
  assert.ok(!crane.test(point(-78, 4, 0), point(-29, 4, 0), radius))
  assert.ok(crane.test(point(-78, 4, 8.3), point(-29, 4, 8.3), radius))
  const shed = new Site(placeById('meadow')!, frame)
  const bay = shed.props.find((o) => o.kind === 'hangar' && o.z === 0)!
  const entry = point(bay.x - 10, 2, 0),
    interior = point(bay.x + 2, 2, 0)
  assert.ok(!shed.grid.test(entry, interior, radius))
  assert.ok(shed.grid.test(interior, point(bay.x + 8, 2, 0), radius))
  assert.ok(shed.grid.test(interior, point(bay.x + 2, 10, 0), radius))
})

test('round tanks, tapered towers and the swept wind rotor have no square collision corners', () => {
  const out: Solid[] = []
  const p = placeById('docks')!
  addColliders(out, { kind: 'tank', x: 0, y: 10, z: 0, w: 20, h: 20, d: 20, seed: 0.2 }, p, () => 0)
  addColliders(out, { kind: 'turbine', x: 100, y: 42, z: 0, w: 76, h: 84, d: 76, seed: 0.3 }, p, () => 0)
  const g = new Grid(out, 24)
  assert.ok(!g.test(point(9, 1, 9), point(9, 19, 9), radius))
  assert.ok(g.test(point(7, 1, 7), point(7, 19, 7), radius))
  assert.ok(!g.test(point(10.12, 10, 0), point(10.12, 10, 0), 0.1))
  assert.ok(g.test(point(10.12, 10, 0), point(10.12, 10, 0), 0.121))
  // The tank is a 12-sided mesh. Halfway between adjacent vertices a
  // circular proxy would collide 34 cm before the actual side panel.
  const a = Math.PI / 12
  const nearFace = point(Math.sin(a) * 9.9, 10, Math.cos(a) * 9.9)
  assert.ok(!g.test(nearFace, nearFace, radius))
  assert.ok(g.test(nearFace, nearFace, 0.25))
  assert.ok(g.test(point(102, 1, 0), point(102, 2, 0), radius))
  assert.ok(!g.test(point(102, 74, 0), point(102, 75, 0), radius))
  assert.ok(!g.test(point(133, 117, -12), point(133, 117, 12), radius))
  assert.ok(g.test(point(128, 97, -12), point(128, 97, 12), radius))
})

test('dock fittings only block their own height and width beside the main wall', () => {
  const site = new Site(placeById('docks')!, frame)
  const factory = site.props.find((o) => o.kind === 'factory')!
  const wall = factory.x - factory.w / 2
  const window = (y: number, z: number) =>
    site.grid.test(point(wall - 1, y, factory.z + z), point(wall - 0.01, y, factory.z + z), 0)
  assert.ok(window(3.15, 1.5))
  assert.ok(!window(3.15, 0))
  assert.ok(!window(4.5, 1.5))
  const tank = site.props.find((o) => o.kind === 'tank')!
  const x = tank.x - tank.w / 2 - 0.59
  const valve = (y: number) => site.grid.test(point(x, y, tank.z - 1.8), point(x, y, tank.z - 0.8), radius)
  assert.ok(valve(1.2))
  assert.ok(!valve(2.4))
})

test('sphere sweeps clear Euclidean corners, catch exact tangency and cannot tunnel through millimetre panels', () => {
  const grid = new Grid([{ x: 0, y: 1, z: 0, w: 2, h: 2, d: 0.001 }], 4)
  const a = point(1.08, 2.08, -2000),
    b = point(1.08, 2.08, 2000)
  assert.equal(grid.test(a, b, 0.1), false)
  assert.equal(grid.test(a, b, Math.hypot(0.08, 0.08)), true)
  a.set(0.93, 1.9, -2000)
  b.set(0.93, 1.9, 2000)
  assert.equal(grid.test(b, a, 0), true)
  assert.equal(grid.test(a, b, 0.03), true)
  const c = point(1.08, 2.06, 0)
  assert.equal(grid.test(c, c, 0.099), false)
  assert.equal(grid.test(c, c, 0.101), true)
})

test('oblique sweeps across bucket boundaries match an independent distance minimizer in both directions', () => {
  const rnd = random(164)
  const dx = () => 50 * rnd() - 25
  const centre = point(-4, 1, 4)
  for (const round of [false, true]) {
    const o = { x: -4, y: 1, z: 4, w: 6, h: 8, d: 6 }
    const grid = new Grid([round ? { ...o, shape: 'round', bottom: 3, top: 0.7 } : o], 4)
    const pos = new Vector3()
    for (let i = 0; i < 650; i++) {
      const a = point(dx(), dx(), dx()),
        b = point(dx(), dx(), dx())
      if (i % 2 === 0)
        b.copy(centre)
          .multiplyScalar(2)
          .sub(a)
          .addScalar(dx() * 0.22)
      const distance = (t: number) => {
        pos.lerpVectors(a, b, t).sub(centre)
        const { x, y, z } = pos
        if (!round)
          return Math.hypot(Math.max(0, Math.abs(x) - 3), Math.max(0, Math.abs(y) - 4), Math.max(0, Math.abs(z) - 3))
        const rho = Math.hypot(x, z),
          s = y + 4
        if (s >= 0 && s <= 8 && rho <= 3 - (2.3 * s) / 8) return 0
        const u = Math.min(1, Math.max(0, (8 * s - 2.3 * (rho - 3)) / (64 + 2.3 ** 2)))
        return Math.min(
          Math.hypot(s, Math.max(0, rho - 3)),
          Math.hypot(8 - s, Math.max(0, rho - 0.7)),
          Math.hypot(s - 8 * u, rho - 3 + 2.3 * u),
        )
      }
      let lo = 0,
        hi = 1
      for (let j = 0; j < 72; j++) {
        const l = (2 * lo + hi) / 3,
          m = (lo + 2 * hi) / 3
        if (distance(l) < distance(m)) hi = m
        else lo = l
      }
      const r = rnd() * 1.8
      const expected = distance((lo + hi) / 2) <= r
      assert.equal(grid.test(a, b, r), expected)
      assert.equal(grid.test(b, a, r), expected)
    }
  }
})
