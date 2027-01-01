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
    if (f.kind === 'wing') {
      if (f.tiltrotor) assert.ok(Math.abs(a.pos.z) < 2)
      else assert.ok(a.pos.z < -35)
    }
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

for (const f of fleet.filter((x) => x.kind === 'wing' && x.engine !== 'prop')) {
  test(f.id + ' retracts interlock on the ground, reverse smoothly and stay in the snapshot', () => {
    const ship = new Flight(f, flat).place(0, 0, 0)
    advance(ship, { ...cold(), gearUp: true }, 2.5)
    assert.equal(ship.dyn.gear, 1)
    ship.launch(100, f.cruise)
    assert.equal(ship.pose().gear, 0)
    const extend = { ...neutral(f), gearUp: false }
    advance(ship, extend, 0.55)
    const mid = ship.dyn.gear
    assert.ok(mid > 0 && mid < 1)
    ship.step({ ...extend, gearUp: true })
    assert.ok(ship.dyn.gear < mid && ship.dyn.gear > mid - 0.01)
    assert.equal(ship.dyn.gear, ship.pose().gear)
    // A dropped command (including a disconnected controller) retains
    // the last gear target, even if the other axes have gone neutral.
    advance(ship, neutral(f), 0.85)
    assert.equal(ship.dyn.gear, 0)
    advance(ship, extend, 2.2)
    assert.equal(ship.dyn.gear, 1)
    assert.equal(ship.clearance, f.clearance)
  })
  test(f.id + ' rejects an unlocked landing and adds drag only with gear extended', () => {
    const up = new Flight(f, flat).place(0, 0, 0).launch(20, f.cruise)
    const down = new Flight(f, flat).place(0, 0, 0).launch(20, f.cruise)
    down.dyn.gear = 1
    up.step({ ...neutral(f), gearUp: true })
    down.step({ ...neutral(f), gearUp: false })
    assert.ok(down.dyn.force.z > up.dyn.force.z)
    for (const s of [up, down]) {
      s.pos.y = s.clearance + 0.0002
      s.vel.y = -0.39
      s.step(neutral(f))
    }
    assert.equal(up.fault, '起落架未锁定')
    assert.ok(down.dyn.onGround)
    assert.equal(down.phase, 'live')
  })
}

test('a lake stops the flight at the surface and the altimeter excludes submerged terrain', () => {
  const f = fleet[0]
  const world = { ...flat, height: () => -56, water: -4 }
  const a = new Flight(f, world).place(0, 0, 0).launch(-3.9, 0)
  assert.ok(a.agl >= 0 && a.agl < 0.1)
  a.vel.y = -2
  advance(a, { ...cold(), assist: false }, 0.24)
  assert.equal(a.fault, '触水')
  assert.ok(a.pos.y > -4.06)
})

test('a cliff cannot be used as a runway by holding vertical speed at zero', () => {
  const f = fleet.find((f) => f.id === 'trainer')!
  const world = { ...flat, height: (_x: number, z: number) => Math.max(0, -z * 2) }
  const a = new Flight(f, world).place(0, 0, 0).launch(2, f.cruise)
  advance(a, neutral(f), 0.2)
  assert.equal(a.fault, '地形过陡')
})
