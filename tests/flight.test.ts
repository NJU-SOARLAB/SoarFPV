import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { attitude, cold, neutral, polar } from '../src/sim/aero'
import { Flight, STEP, type Airspace, type Controls } from '../src/sim/flight'
import { fleet } from '../src/sim/fleet'
import { DEG } from '../src/sim/math'

const flat: Airspace = {
  height: () => 0,
  windAt: (_p, _t, v) => {
    v.set(0, 0, 0)
  },
  collision: () => null,
  elevation: 0,
  indoor: false,
}
function advance(ship: Flight, s: Controls, t: number) {
  for (let i = 0; i < Math.round(t / STEP); i++) ship.step(s)
}
for (const f of fleet) {
  test(f.id + ' checks throttle on arm and through spool', () => {
    const a = new Flight(f, flat)
    a.power()
    const high = { ...cold(), throttle: 0.8 }
    advance(a, high, 2)
    a.arm(0.8)
    assert.equal(a.phase, 'ready')
    a.arm(0)
    advance(a, cold(), 0.5)
    assert.equal(a.phase, 'start')
    advance(a, high, 0.1)
    assert.equal(a.phase, 'ready')
    advance(a, cold(), 12)
    assert.equal(a.phase, 'ready')
    assert.equal(a.dyn.rotor, 0)
    assert.equal(a.pos.z, 0)
  })

  test(f.id + ' cold start, rotation, climb and steady flight', () => {
    const a = new Flight(f, flat)
    a.power(true)
    advance(a, cold(), f.startTime + 1.4)
    assert.equal(a.phase, 'live')
    assert.equal(a.flown, false)
    const s = neutral(f)
    advance(a, { ...s, throttle: f.kind === 'wing' ? 1 : 0.65 }, 6)
    assert.ok(a.agl > 2, `lift-off ${a.agl}`)
    if (f.kind === 'wing') assert.ok(a.pos.z < -35)
    const h = a.agl
    advance(a, s, 12)
    assert.equal(a.phase, 'live')
    assert.ok(Math.abs(a.agl - h) < 4)
    assert.ok(Math.abs(a.vel.y) < 0.25)
    assert.ok(Math.abs(attitude(a.q).roll) < 0.02)
    assert.ok(a.dyn.energy < 1 && a.dyn.energy > 0.75)
    assert.ok(Math.abs(a.q.length() - 1) < 1e-10)
    if (f.kind !== 'wing') {
      advance(a, { ...s, throttle: 0.42 }, 30)
      assert.equal(a.phase, 'live', a.fault)
      assert.ok(a.dyn.onGround)
    }
  })

  test(f.id + ' flight controls turn in the requested direction', () => {
    for (const sign of [1, -1]) {
      const a = new Flight(f, flat).launch(60, f.kind === 'wing' ? f.cruise : 0)
      const s = neutral(f)
      advance(a, { ...s, roll: sign * 0.6, yaw: sign * 0.18 }, 0.78)
      assert.ok(attitude(a.q).roll * sign > 0.15)
      assert.ok(attitude(a.q).heading * sign > 0)
      advance(a, s, 4)
      assert.ok(Math.abs(attitude(a.q).roll) < 0.05)
      assert.equal(a.phase, 'live')
    }
  })
  if (f.kind === 'wing') {
    test(f.id + ' post-stall changes lift and drag', () => {
      const peak = polar(f, (f.stall - 1) * DEG)
      const stalled = polar(f, 32 * DEG)
      assert.ok(stalled.cl < peak.cl)
      assert.ok(stalled.cd > peak.cd)
      assert.ok(stalled.cl / stalled.cd < (0.5 * peak.cl) / peak.cd)
      assert.ok(polar(f, -12 * DEG).cl < 0)
    })
  }
}

test('wind is evaluated in air-relative axes; reset ground state cannot ignore a crash', () => {
  const a = new Flight(fleet[0], {
    ...flat,
    windAt: (_p, _t, v) => {
      v.x = 5
    },
  }).launch(12, 0)
  advance(a, { ...cold(), assist: false }, 0.12)
  assert.ok(a.dyn.bodyAir.x < 0 && a.vel.x > 0)
  a.arm(0)
  advance(a, cold(), 4)
  assert.equal(a.phase, 'crashed')
  const p = new Vector3().copy(a.pos)
  a.power(true)
  advance(a, neutral(fleet[0]), 4)
  assert.ok(a.pos.equals(p))
})
