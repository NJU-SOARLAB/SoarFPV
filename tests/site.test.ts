import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { loadDEM } from '../server/topography'
import { fleet, supported } from '../src/sim/fleet'
import { places } from '../src/world/terrain'
import { passage, touchesGate } from '../src/world/course'
import { Site, makeArena } from '../src/world/site'
import { lesson, Mission } from '../src/sim/mission'
import { surfaceHeight } from '../src/sim/flight'
import { neutral } from '../src/sim/aero'
import { Grid } from '../src/world/objects'
loadDEM('public')
for (const place of places) {
  test(place.id + ': race, battle and cold spawn envelopes', () => {
    const problems: string[] = []
    for (const f of fleet) {
      if (!supported(f, place.indoor)) continue
      const site = new Site(place, f)
      if (f.kind === 'wing') assert.equal(site.props.filter((p) => p.kind === 'hangar').length, 6, f.id)
      const flights = [site.cold(), site.airborne()]
      for (let slot = 0; slot < 8; slot++) flights.push(site.battle(slot))
      for (const [i, s] of flights.entries()) {
        for (let j = 0; j < 36; j++) s.step(neutral(f))
        const obstacle = site.collision(s.pos, s.pos, 0.13)
        if (obstacle || s.fault) problems.push([f.id, 'start ' + i, obstacle || s.fault].join(' '))
      }
      const r = f.kind === 'quad' ? f.span * 0.68 : f.span * 0.42
      for (const [i, t] of lesson(site).entries())
        if (site.grid.test(t.goal, t.goal, r)) problems.push(f.id + ' lesson ' + i)
      const challenge = new Mission(site, 'target', site.airborne())
      assert.equal(challenge.targets.length, 10)
      for (const [i, t] of challenge.targets.entries()) {
        if (site.grid.test(t.p, t.p, 0.1) || t.p.y <= surfaceHeight(site, t.p.x, t.p.z))
          problems.push(f.id + ' target ' + i)
      }
      site.activeCourse = true
      for (const [i, g] of site.gates.entries()) {
        const a = g.center.clone().addScaledVector(g.axis, -1)
        const b = g.center.clone().addScaledVector(g.axis, 1)
        assert.ok(passage(g, a, b))
        assert.equal(passage(g, b, a), false)
        a.y += g.radius
        b.y += g.radius
        assert.ok(touchesGate(g, a, b, 0.1))
        const error = site.collision(g.center, g.center, 0.25)
        if (error) problems.push(f.id + ' gate ' + i + ' ' + error)
        const next = site.gates[(i + 1) % site.gates.length].center
        if (site.grid.test(g.center, next, r) || site.stays.touches(g.center, next, r))
          problems.push(f.id + ' blocked line ' + i)
        for (let j = 1; j < 100; j++) {
          const point = a.lerpVectors(g.center, next, j / 100)
          if (point.y - surfaceHeight(site, point.x, point.z) < Math.max(r, 0.58)) {
            problems.push(f.id + ' terrain ' + i)
            break
          }
        }
        for (let slot = 0; slot < 8; slot++) {
          const s = site.race(slot, i)
          const sticks = neutral(f)
          for (let j = 0; j < (f.kind === 'wing' ? 175 : 75); j++) s.step(sticks)
          if (s.fault || s.dyn.onGround)
            problems.push([f.id, 'gate spawn', i, slot, s.fault || 'unexpected touchdown'].join(' '))
        }
      }
    }
    assert.deepEqual(problems, [])
  })
}
test('terrain blocks a shot, indoor maps block jets, no unsupported maps', () => {
  const a = makeArena('field', 'spark5')!
  assert.ok(a.obstructed([0, -1, 0], [0, -1, 20]))
  assert.ok(!a.obstructed([0, 5, 0], [0, 5, 20]))
  assert.equal(makeArena('garage', 'turbine'), undefined)
  assert.equal(makeArena('invalid', 'whoop3'), undefined)
})
test('swept collision prevents tunnelling through a thin post', () => {
  const g = new Grid([{ x: 0, y: 1, z: 0, w: 1, h: 2, d: 0.08 }], 4)
  assert.equal(g.test(new Vector3(0, 1, -2), new Vector3(0, 1, 2), 0.1), true)
  assert.equal(g.test(new Vector3(0.8, 1, -2), new Vector3(0.8, 1, 2), 0.1), false)
})

test('bridge stays block swept flight and shots only on the actual wire', () => {
  const site = new Site(
    places.find((p) => p.id === 'islands')!,
    fleet[0],
  )
  assert.equal(site.stays.wires.length, 64)
  const a = new Vector3(94, 58.4, -310)
  const b = new Vector3(94, 58.4, -360)
  assert.equal(site.collision(a, b, 0.13), '碰撞障碍物')
  assert.ok(site.obstructed(a.toArray(), b.toArray()))
  assert.ok(site.stays.touches(b, a, 0))
  const p = new Vector3(94, 58.4, -330.25)
  assert.ok(site.stays.touches(p, p, 0.1))
  assert.ok(!site.stays.touches(p, p, 0))
  assert.ok(!site.stays.touches(new Vector3(20, 33, -334), new Vector3(168, 83.8, -334), 1))
  assert.ok(site.stays.touches(new Vector3(12.6, 30.46, -330), new Vector3(25, 34.72, -330), 0))
  assert.ok(!site.stays.touches(new Vector3(12.6, 30.46, -330), new Vector3(19, 32.66, -330), 0))
  assert.ok(!site.obstructed([94, 64, -310], [94, 64, -360]))
})
