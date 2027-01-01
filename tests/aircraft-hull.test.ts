import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { fleet, frameById } from '../src/sim/fleet'
import { level, type SweepPose } from '../src/sim/flight'
import { AircraftHull } from '../src/world/aircraft-hull'
import { Grid, type Solid } from '../src/world/collision'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'

const flat = level()
const bank = level(0, 0, Math.PI / 2)
const pose = (q = flat, previousQ = q, rotor = 0, gear = 1): SweepPose => ({
  q,
  previousQ,
  dyn: { nacelle: 0, rotor, gear },
})
function sweep(id: string, o: Solid, attitude: SweepPose) {
  const hull = new AircraftHull(frameById(id)!)
  const grid = new Grid([o], 2)
  const a = new Vector3(0, 1.5, 3),
    b = new Vector3(0, 1.5, -3)
  return !!hull.sweep(a, b, attitude, (from, to, r) => (grid.test(from, to, r) ? 'contact' : null))
}

test('Cirrus clears a lintel level, clips it in a bank and cannot tunnel through a 2 mm post at the outer wing', () => {
  const bar = { x: 0, y: 1.99, z: 0, w: 4, h: 0.02, d: 0.01 }
  const corner = { x: 1.28, y: 1.66, z: 0, w: 0.002, h: 0.05, d: 0.002 }
  assert.equal(sweep('cirrus', bar, pose()), false)
  assert.equal(sweep('cirrus', bar, pose(bank)), true)
  assert.equal(sweep('cirrus', corner, pose()), true)
  assert.equal(sweep('cirrus', corner, pose(bank)), false)
  assert.equal(sweep('cirrus', { ...corner, x: 1.35 }, pose()), false)
})
test('actual Site checks floor-relative pose against a ceiling and turning prop disks', () => {
  const ship = frameById('spark5')!
  const site = new Site(placeById('hangar')!, ship)
  const a = new Vector3(0, site.place.ceiling - 0.11, 0)
  assert.ok(site.collision(a, a, ship.span * 0.68))
  // Remove ambient fixtures for this precise ceiling check, retaining bounds.
  Object.assign(site, { grid: new Grid([], 4) })
  assert.equal(site.collision(a, a, ship.span * 0.68, pose()), null)
  assert.equal(site.collision(a, a, ship.span * 0.68, pose(bank)), '触碰墙面或天花板')
  const corner = { x: 0.144, y: 1.516, z: 0, w: 0.002, h: 0.006, d: 0.002 }
  assert.ok(sweep('spark5', corner, pose()))
  assert.ok(!sweep('spark5', { ...corner, x: 0.161 }, pose()))
})
test('retracted gear and folded blades clear narrow features that their extended counterparts touch', () => {
  const gear = { x: 0.105, y: 1.335, z: 0, w: 0.026, h: 0.01, d: 0.003 }
  assert.ok(sweep('vector', gear, pose(flat, flat, 0, 1)))
  assert.ok(!sweep('vector', gear, pose(flat, flat, 0, 0)))
  const blade = { x: 0.065, y: 1.61, z: 0, w: 0.011, h: 0.009, d: 0.01 }
  assert.ok(sweep('cirrus', blade, pose(flat, flat, 1)))
  assert.ok(!sweep('cirrus', blade, pose(flat, flat, 0)))
})
test('the candidate sphere contains all swept probes with gear extended and motor on, for all aircraft', () => {
  for (const f of fleet) {
    const hull = new AircraftHull(f)
    const a = new Vector3(5, 3, 2),
      b = new Vector3(-2, 9, 1)
    const q = new Quaternion().setFromAxisAngle(new Vector3(0.64, 0.91, 0.1).normalize(), 2.1)
    let count = 0
    for (const nacelle of [0, 0.5, 1]) {
      const snapshot = pose(q, q, 1)
      snapshot.dyn.nacelle = nacelle
      hull.sweep(a, b, snapshot, (start, end, radius) => {
        assert.ok(Math.max(start.distanceTo(a), end.distanceTo(b)) + radius <= hull.radius + 1e-8, f.id)
        count++
        return null
      })
    }
    assert.ok(count >= 36)
  }
})
