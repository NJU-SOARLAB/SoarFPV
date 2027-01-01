import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { fleet, frameById } from '../src/sim/fleet'
import { random } from '../src/sim/math'
import { cargoHull } from '../src/view/cargo-water'
import { Grid, type Prop } from '../src/world/objects'
import { makeArena, Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'

const islands = placeById('islands')!
const gap = (a: Prop, b: Prop) =>
  Math.hypot(Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2), Math.max(0, Math.abs(a.z - b.z) - (a.d + b.d) / 2))

// Sample twice as densely as the placement pass, including the full box
// corners and the overhanging bow and stern outside the painted waterline.
function sound(site: Site, p: Prop, extra = 0) {
  let depth = Infinity
  for (let x = -p.w / 2 - extra; x <= p.w / 2 + extra; x++)
    for (let z = -p.d / 2 - extra; z <= p.d / 2 + extra; z++)
      depth = Math.min(depth, site.water! - site.height(p.x + x, p.z + z))
  return depth
}

test('every island course has six separated deep-water ships and retains its usable original slots', (t) => {
  let minimum = Infinity
  let clearance = Infinity
  let retained = 0
  for (const frame of fleet) {
    const site = new Site(islands, frame)
    const ships = site.props.filter((p) => p.kind === 'ship')
    assert.equal(ships.length, 6, frame.id)
    // The beacon precedes the original six x, z, heading triples.
    const beacon = site.props.find((p) => p.kind === 'beacon')!
    const rng = random(beacon.seed * 2 ** 32)
    const kept: Prop[] = []
    for (const ship of ships) {
      const original = { ...ship, x: 300 + rng() * 550, z: rng() * 450 - 215 }
      assert.equal(ship.seed, rng())
      if (sound(site, original) > 2 && kept.every((p) => gap(original, p) > 0)) {
        assert.deepEqual(ship, original)
        kept.push(ship)
        retained++
      }
      const depth = sound(site, ship)
      assert.ok(depth >= 6 && sound(site, ship, 4) >= 6)
      assert.equal(ship.y - ship.h / 2, site.water! - 2)
      minimum = Math.min(minimum, depth)
      for (const other of site.props) {
        if (ship === other) continue
        const distance = gap(ship, other)
        if (other.kind === 'ship') {
          clearance = Math.min(clearance, distance)
          assert.ok(distance >= 50)
        } else if (other.kind === 'bridge' || other.kind === 'pier') assert.ok(distance >= 20)
        else assert.ok(distance > 0)
      }
    }
  }
  t.diagnostic(JSON.stringify({ minimumDepth: minimum, shipSeparation: clearance, retained }))
})

test('the visible waterline and the entire keel stay above terrain at the far terrain resolutions', () => {
  // All grid levels use this same lower-left to upper-right diagonal.
  for (const id of ['spark5', 'atlas7', 'turbine']) {
    const s = new Site(islands, frameById(id)!)
    for (const p of s.props.filter((p) => p.kind === 'ship')) {
      const hull = cargoHull(p, s.water!)
      let contacts = 0
      for (let i = -8; i <= 8; i++)
        for (let j = -34; j <= 34; j++) {
          const x = p.x + i
          const z = p.z + j
          if (Math.abs(hull.distance(x, z)) < 0.6) {
            contacts++
            assert.ok(s.height(x, z) < p.y - p.h / 2)
          }
          for (const n of [14, 24, 80])
            for (const size of [320, 640, 1280]) {
              const step = size / n
              const u = x / step
              const v = z / step
              const a = Math.floor(u)
              const b = Math.floor(v)
              const dx = u - a
              const dz = v - b
              const east = s.height((a + 1) * step, b * step)
              const south = s.height(a * step, (b + 1) * step)
              const y =
                dx + dz <= 1
                  ? (1 - dx - dz) * s.height(a * step, b * step) + dx * east + dz * south
                  : (dx + dz - 1) * s.height((a + 1) * step, (b + 1) * step) + (1 - dz) * east + (1 - dx) * south
              assert.ok(y < p.y - p.h / 2 - 4)
            }
        }
      assert.ok(contacts > 100)
    }
  }
})

test('island ships leave every gate and restart corridor clear and block the same shots on both ends', () => {
  for (const frame of fleet) {
    const site = new Site(islands, frame)
    const arena = makeArena(islands.id, frame.id)!
    const ships = site.props.filter((p) => p.kind === 'ship')
    const grid = new Grid(ships, 24)
    for (const [i, gate] of site.gates.entries()) {
      const next = site.gates[(i + 1) % site.gates.length]
      const radius = gate.radius + frame.span
      assert.ok(!grid.test(gate.center, next.center, radius))
      for (let slot = 0; slot < 8; slot++) assert.ok(!grid.test(site.race(slot, i).pos, gate.center, radius))
    }
    for (const p of ships) {
      // At y=0 both ends are above the sloping hull and clear of the
      // superstructure. Lower the ray to meet the real bow and stern.
      const stern = Math.floor(1000 * p.seed) % 2 ? -1 : 1
      for (const [along, y, blocked] of [
        [-35, 0, false],
        [-33.9, 0, false],
        [-31, -2, true],
        [-29, 0, true],
        [0, 0, true],
        [29, 0, true],
        [33.9, -3, true],
        [33.9, 0, false],
        [35, 0, false],
        [0, p.y + p.h / 2 + 0.25, false],
      ] as const) {
        const z = p.z + stern * along
        const from = new Vector3(p.x - 10, y, z)
        const to = new Vector3(p.x + 10, y, z)
        for (const [a, b] of [
          [from, to],
          [to, from],
        ]) {
          assert.equal(site.grid.test(a, b, 0), blocked)
          assert.equal(arena.obstructed(a.toArray(), b.toArray()), blocked)
        }
      }
    }
  }
})
