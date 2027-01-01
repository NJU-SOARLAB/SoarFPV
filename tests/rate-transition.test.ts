import assert from 'node:assert/strict'
import test from 'node:test'
import { attitude, cold, G, neutral, SEA_LEVEL } from '../src/sim/aero'
import { frameById } from '../src/sim/fleet'
import { Flight, level, STEP, type Airspace, type Controls } from '../src/sim/flight'
import { clamp, DEG } from '../src/sim/math'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'

const zmo = frameById('zmo')!
const rate = { ...neutral(zmo), assist: false }
const flat: Airspace = {
  height: () => 0,
  collision: () => null,
  windAt: (_p, _t, out) => out.setScalar(0),
  elevation: 0,
  indoor: false,
}

function fly(a: Flight, sticks: Controls, seconds: number) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) a.step(sticks)
}

function hover(height: number, world = flat) {
  const a = new Flight(zmo, world)
  a.arm(0)
  fly(a, cold(), 520 * STEP)
  const sticks = neutral(zmo)
  for (let i = 0; i < 1500; i++) {
    sticks.throttle = clamp(0.5 + 0.15 * (height - a.agl) - 0.07 * a.vel.y, 0.5, 0.9)
    a.step(sticks)
  }
  assert.equal(a.phase, 'live')
  return a
}

test('ZMO Rate uses gear clearance for the interlock and carries lift through both handovers', () => {
  const outbound = { ...rate, cruise: true }
  const inbound = { ...rate, cruise: false }
  const low = hover(2.05)
  fly(low, outbound, 1)
  assert.equal(low.dyn.cruise, false)
  assert.equal(low.dyn.nacelle, 0)

  const a = hover(2.2)
  const start = a.agl
  for (let i = 0; i < 24 * 120; i++) {
    const y = a.pos.y
    const vertical = a.vel.y
    a.step(i < 15 * 120 ? outbound : inbound)
    // Verify the handover through force and momentum, including the dip.
    const force = a.dyn.force.clone().applyQuaternion(a.q)
    assert.ok(Math.abs(a.vel.y - vertical - (force.y / zmo.mass - G) * STEP) < 1e-10)
    assert.ok(Math.abs(a.pos.y - y - a.vel.y * STEP) < 1e-10)
    assert.ok(Math.abs(a.agl - start) < 0.65 && Math.abs(a.dyn.pitch) < 7 * DEG)
    if (i === 15 * 120 - 1) {
      assert.equal(a.dyn.nacelle, 1)
      assert.ok(Math.abs(-a.dyn.bodyAir.z - zmo.cruise) < 0.5)
    }
  }
  assert.equal(a.dyn.nacelle, 0)
  assert.ok(Math.abs(a.vel.y) < 0.15)
})

test('ZMO Rate converts at low altitude across throttle, wind, density and small attitude offsets', () => {
  for (const elevation of [0, 1950]) {
    for (const wind of [0, 3, 6, 10]) {
      for (const bearing of wind ? [0, 45, 90, 135, 180] : [0]) {
        const angle = bearing * DEG
        const world: Airspace = {
          ...flat,
          elevation,
          windAt: (_p, _t, out) => out.set(wind * Math.sin(angle), 0, -wind * Math.cos(angle)),
        }
        for (const [throttle, pitch, bank] of [
          [0.38, 3, -4],
          [0.5, 0, 0],
          [0.65, -3, 4],
          [0.8, 0, 0],
        ]) {
          const label = [elevation, wind, bearing, throttle, pitch, bank].join(' / ')
          const a = hover(3, world)
          a.q.copy(level(0, pitch * DEG, bank * DEG))
          const initial = a.agl
          const forward = { ...rate, cruise: true, throttle }
          const back = { ...rate, cruise: false }
          let converted = Infinity,
            lowest = initial,
            highest = initial,
            maxPitch = 0
          for (let i = 0; i < 19 * 120; i++) {
            const before = a.dyn.nacelle
            const cruise = i < 11 * 120
            a.step(cruise ? forward : back)
            const d = a.dyn
            const delta = d.nacelle - before
            assert.ok(delta <= 0.311 * STEP && delta >= -0.421 * STEP, label)
            lowest = Math.min(lowest, a.agl)
            highest = Math.max(highest, a.agl)
            maxPitch = Math.max(maxPitch, Math.abs(d.pitch))
            if (d.nacelle === 1 && before < 1) {
              converted = i * STEP
              assert.ok(-d.bodyAir.z * Math.sqrt(d.rho / SEA_LEVEL) >= 13, label)
              assert.ok(lowest > initial - 0.6, label)
            }
            if (i === 11 * 120 - 1) {
              assert.equal(d.nacelle, 1, label)
              assert.ok(d.motors[2] < 0.001 && d.separation < 0.05, label)
            }
          }
          assert.equal(a.fault, '', label)
          assert.ok(converted < 6 && a.dyn.nacelle === 0 && a.dyn.motors[2] > 0.45, label)
          assert.ok(lowest > 0.5 && highest < initial + 3 && maxPitch < 11 * DEG, label)
        }
      }
    }
  }
})

test('ZMO Rate tolerates the site gust model in both directions', () => {
  const wind = new Site(placeById('field')!, zmo)
  wind.windSpeed = 10
  for (const elevation of [0, 1950]) {
    for (const bearing of [0, 45, 90, 135, 180]) {
      wind.windDirection = bearing
      const label = [elevation, bearing].join(' / ')
      const a = hover(4, { ...flat, elevation, windAt: wind.windAt.bind(wind) })
      const outbound = { ...rate, cruise: true }
      const inbound = { ...rate, cruise: false }
      for (let i = 0; i < 16 * 120; i++) {
        a.step(i < 8 * 120 ? outbound : inbound)
        assert.ok(a.agl > 0.5 && Math.abs(a.dyn.pitch) < 15 * DEG, label)
        if (i === 8 * 120 - 1) assert.equal(a.dyn.nacelle, 1)
      }
      assert.equal(a.fault, '')
      assert.equal(a.dyn.nacelle, 0)
    }
  }
})

test('ZMO can take off in Rate, reverse part-way and re-enter cruise with the keyboard midpoint', () => {
  const a = new Flight(zmo, flat)
  const outbound = { ...rate, cruise: true }
  const inbound = { ...rate, cruise: false }
  a.arm(0)
  fly(a, { ...cold(), assist: false, cruise: true }, 4.5)
  assert.equal(a.dyn.nacelle, 0)
  for (let i = 0; i < 480 && a.agl < 3; i++) a.step({ ...inbound, throttle: 0.6 })
  assert.ok(a.agl >= 3)
  fly(a, outbound, 2.5)
  const before = Number(a.dyn.nacelle)
  assert.ok(before > 0.4 && before < 0.95)
  fly(a, inbound, 0.75)
  assert.ok(a.dyn.nacelle < before && a.dyn.nacelle > 0)
  fly(a, outbound, 5)
  assert.equal(Number(a.dyn.nacelle), 1)
  fly(a, inbound, 8)
  assert.equal(a.dyn.nacelle, 0)
  assert.equal(a.fault, '')
  assert.ok(a.agl > 2 && a.agl < 8 && Math.abs(a.vel.y) < 0.35)
})

test('ZMO Rate tracks pilot body rates, stops rotating and retains the attitude at either endpoint', () => {
  for (const cruise of [false, true]) {
    for (const axis of ['pitch', 'roll', 'yaw'] as const) {
      const a = cruise ? new Flight(zmo, flat).launch(35, zmo.cruise) : hover(35)
      const start = attitude(a.q)
      const input = { ...rate, cruise }
      fly(a, { ...input, [axis]: 0.25 }, 0.5)
      const omega = a.dyn.omega
      const actual = axis === 'pitch' ? omega.x : axis === 'roll' ? -omega.z : -omega.y
      const target = zmo.rates[axis === 'pitch' ? 0 : axis === 'roll' ? 2 : 1] * DEG * 0.25
      const label = [axis, cruise, actual, target].join(' / ')
      assert.ok(Math.abs(actual - target) < target * 0.25, label)
      fly(a, input, 1)
      const end = attitude(a.q)
      const key = axis === 'yaw' ? 'heading' : axis
      assert.ok(end[key] - start[key] > 8 * DEG, label)
      assert.ok(a.dyn.omega.length() < 4 * DEG, label)
    }
  }
})

test('ZMO Rate permits a pitch override mid-conversion and respects a transmitter throttle on return', () => {
  for (const sign of [-1, 1]) {
    const a = hover(15)
    fly(a, { ...rate, cruise: true }, 1)
    fly(a, { ...rate, cruise: true, pitch: sign * 0.3 }, 0.3)
    assert.ok(sign * a.dyn.omega.x > 20 * DEG)
    const b = new Flight(zmo, flat).launch(18, zmo.cruise)
    fly(b, { ...rate, cruise: false, throttle: sign < 0 ? 0.38 : 0.65 }, 3)
    assert.equal(b.dyn.nacelle, 0)
    assert.ok(sign * b.vel.y > 0.25)
    assert.ok(-b.vel.z > 8 && -b.vel.z < zmo.cruise)
  }
})

test('ZMO Rate still loses lift with the motors stopped or throttle cut', () => {
  for (const disarm of [false, true]) {
    const a = hover(5)
    fly(a, { ...rate, cruise: true }, 0.6)
    if (disarm) a.disarm()
    fly(a, { ...rate, cruise: true, throttle: disarm ? 1 : 0 }, 4)
    assert.equal(a.phase, 'crashed')
    assert.ok(a.touchdown > 4.2)
  }
})

test('a forced stall in Rate cruise does not invoke an automatic hover recovery', () => {
  const a = new Flight(zmo, flat).launch(60, zmo.cruise)
  const pull = { ...rate, cruise: true, pitch: 0.9 }
  let peak = 0
  for (let i = 0; i < 150; i++) {
    a.step(pull)
    peak = Math.max(peak, a.dyn.separation)
    assert.equal(a.dyn.nacelle, 1)
    assert.equal(a.dyn.motors[2], 0)
  }
  assert.ok(peak > 0.8)
})
