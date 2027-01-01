import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attitude, cold, Dynamics, neutral, SEA_LEVEL } from '../src/sim/aero'
import { frameById, type Wing } from '../src/sim/fleet'
import { jetPolar } from '../src/sim/jet-wing'
import { Flight, STEP, type Airspace, type Controls } from '../src/sim/flight'
import { DEG } from '../src/sim/math'
import { JET_IDLE, primeJet } from '../src/sim/turbojet'

const jet = frameById('turbine') as Wing
const flat: Airspace = {
  height: () => 0,
  windAt: (_, _t, out) => out.setScalar(0),
  collision: () => null,
  elevation: 0,
  indoor: false,
}
const idle = cold()
const cruise = neutral(jet)
const full = { ...cruise, throttle: 1 }
function advance(ship: Flight, controls: Controls, seconds: number) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) ship.step(controls)
}
function range(value: number, low: number, high: number) {
  assert.ok(value >= low && value <= high, `${value} outside [${low}, ${high}]`)
}
function bench(throttle: number, frame = jet) {
  const d = new Dynamics(frame)
  d.running = true
  primeJet(d, frame, throttle)
  return d
}

test('jet cold start separates dry cranking, ignition, idle and cooldown', () => {
  const a = new Flight(jet, flat)
  const d = a.dyn
  a.power(true)
  advance(a, idle, 3)
  assert.equal(a.phase, 'start')
  assert.ok(d.rotor > 0 && d.rotor < 0.06)
  assert.deepEqual([d.egt, d.thrust, d.fuelFlow, d.energy], [20, 0, 0, 1])
  advance(a, idle, 4)
  assert.ok(d.egt > 550 && d.rotor < JET_IDLE && d.fuelFlow > 0)
  advance(a, idle, 5.5)
  assert.equal(a.phase, 'live')
  assert.equal(d.rotor, JET_IDLE)
  range((1 - d.energy) * jet.capacity, 7, 10)
  range(d.thrust, 2, 2.4)
  range(d.egt, 530, 550)
  range(d.fuelFlow, 79, 81)
  assert.equal(a.pose().egt, d.egt)
  assert.equal(a.pose().fuelFlow, d.fuelFlow)
  const fuel = d.energy
  a.disarm()
  advance(a, idle, 3)
  assert.deepEqual([d.power, d.thrust, d.fuelFlow, d.energy], [0, 0, 0, fuel])
  assert.ok(d.rotor > 0 && d.rotor < JET_IDLE && d.egt < 530 && d.egt > 200)
  advance(a, idle, 12)
  assert.equal(d.rotor, 0)
  assert.ok(d.egt > 20)
})

test('jet ECU has a slow pickup, stronger midrange acceleration and quicker rollback', () => {
  const d = bench(0)
  const slow = bench(0, { ...jet, spool: jet.spool * 1.5 })
  const samples: number[] = []
  for (let i = 1; i <= 4 / STEP; i++) {
    d.update(full, STEP)
    slow.update(full, STEP)
    if (i % 60 === 0) samples.push(d.thrust)
  }
  range(samples[1], 6, 12)
  range(samples[3], 39, 54)
  range(samples[5], 84, 85)
  assert.ok(samples[2] - samples[1] > 2 * (samples[1] - samples[0]))
  assert.ok(samples.every((value, i) => i === 0 || value > samples[i - 1]))
  assert.ok(slow.thrust < d.thrust)
  range(d.egt, 680, 700)
  for (let i = 0; i < 1 / STEP; i++) d.update(idle, STEP)
  range(d.thrust, 8, 14)
  assert.ok(d.rotor > JET_IDLE && d.egt > 520)
  for (let i = 0; i < 2 / STEP; i++) d.update(idle, STEP)
  range(d.thrust, 2.19, 2.21)
})

test('jet static thrust, ram drag, inlet loss, density and engine tuning', () => {
  const half = bench(0.5)
  range(half.thrust, 20, 25)
  range(half.fuelFlow, 140, 160)
  const d = bench(1)
  assert.equal(d.power, jet.power)
  assert.equal(d.thrust, jet.thrust)
  d.bodyAir.z = -48
  d.update(full, STEP)
  range(d.thrust, 70, 78)
  const straight = d.thrust
  d.bodyAir.x = 30
  d.update(full, STEP)
  assert.ok(d.thrust < straight * 0.95)
  d.bodyAir.setScalar(0)
  d.rho = SEA_LEVEL * 0.75
  d.update(full, STEP)
  range(d.thrust, 63, 64)
  const tuned = bench(1, { ...jet, thrust: 100, power: jet.power * 1.1 })
  assert.equal(tuned.thrust, 100)
  range(tuned.fuelFlow, 357, 358)
})

test('jet metering conserves fuel volume and mass through exhaustion', () => {
  const d = bench(1)
  for (let i = 0; i < 60 / STEP; i++) d.update(full, STEP)
  range((1 - d.energy) * jet.capacity, 324.99, 325.01)
  range(jet.mass - d.mass, 0.2599, 0.2601)
  const a = new Flight({ ...jet, capacity: 10, mass: 7 }, flat).launch(100, 48)
  advance(a, full, 5)
  assert.equal(a.phase, 'cut')
  assert.deepEqual([a.dyn.energy, a.dyn.power, a.dyn.thrust, a.dyn.fuelFlow], [0, 0, 0, 0])
  range(a.dyn.mass, 6.9919, 6.9921)
  assert.ok(!a.quickArm(0))
})

test('jet takes off on dynamic pressure and requires more runway in thin air', () => {
  function takeoff(flaps = false, elevation = 0) {
    const a = new Flight(jet, { ...flat, elevation })
    assert.ok(a.quickArm(0))
    assert.equal(a.dyn.rotor, JET_IDLE)
    assert.equal(a.dyn.energy, 1)
    while (a.dyn.onGround && a.time < 7) a.step({ ...full, flaps })
    assert.ok(!a.dyn.onGround)
    assert.ok(attitude(a.q).pitch < 12 * DEG)
    return { time: a.time, speed: a.vel.length(), run: -a.pos.z }
  }
  const clean = takeoff()
  range(clean.time, 3.5, 4.5)
  range(clean.speed, 18, 24)
  range(clean.run, 19, 32)
  const flap = takeoff(true)
  assert.ok(flap.run < clean.run && flap.speed < clean.speed)
  const thin = takeoff(false, 1700)
  assert.ok(thin.run > clean.run * 1.2 && thin.speed > clean.speed)
})

test('jet cruise, full-speed pass and coordinated turn retain trim', () => {
  const a = new Flight(jet, flat).launch(60, jet.cruise)
  advance(a, cruise, 20)
  range(a.vel.length(), 46, 50)
  range(a.vel.y, -0.05, 0.05)
  range(a.dyn.load, 0.98, 1.02)
  advance(a, { ...cruise, roll: 0.8 }, 4)
  range(attitude(a.q).roll / DEG, 45, 54)
  range(a.dyn.load, 1.38, 1.68)
  assert.ok(Math.abs(a.dyn.beta) < 2 * DEG)
  advance(a, full, 30)
  range(a.vel.length(), 85, 93)
  range(a.vel.y, -0.1, 0.1)
  range(a.pos.y, 58, 62)
})

test('jet loses lift through a manual accelerated stall and recovers on release', () => {
  const a = new Flight(jet, flat).launch(50, 23)
  const pull = { ...cruise, assist: false, pitch: 1 }
  advance(a, pull, 0.4)
  const lift = a.dyn.load
  assert.ok(lift > 2 && a.dyn.separation < 0.15)
  advance(a, pull, 0.2)
  assert.ok(a.dyn.alpha > jet.stall * DEG && a.dyn.separation > 0.65)
  assert.ok(a.dyn.load < lift * 0.8)
  advance(a, cruise, 2.4)
  assert.ok(a.dyn.separation < 0.01 && Math.abs(a.dyn.alpha) < 8 * DEG)
  assert.equal(a.phase, 'live')
})

test('jet roll authority builds with airspeed and hinge loads limit high-speed travel', () => {
  const roll = (speed: number) => {
    const a = new Flight(jet, flat).launch(150, speed)
    advance(a, { ...cruise, assist: false, roll: 1 }, 0.5)
    return -a.dyn.omega.z / DEG
  }
  const slow = roll(20),
    normal = roll(48),
    fast = roll(90)
  range(normal, 150, 220)
  assert.ok(slow < normal * 0.6 && fast > normal && fast < normal * 1.4)
})

test('jet cuts fuel before windmilling, glides, and lands with gear, flaps and brakes', () => {
  const a = new Flight(jet, flat).launch(100, jet.cruise)
  const before = a.dyn.rotor
  a.disarm()
  advance(a, idle, 0.25)
  assert.equal(a.dyn.thrust, 0)
  assert.ok(a.dyn.rotor < before && a.dyn.rotor > JET_IDLE)
  const coast = a.dyn.rotor
  assert.ok(a.quickArm(0))
  assert.equal(a.dyn.rotor, coast)
  a.disarm()
  advance(a, idle, 8)
  assert.equal(a.dyn.energy, 1)
  range(a.vel.y, -5, -2)
  range(a.vel.length(), 30, 40)
  assert.ok(a.dyn.rotor > 0 && a.dyn.rotor < 0.1)
  const landing = new Flight(jet, flat).launch(20, 20)
  advance(landing, { ...idle, gearUp: false, flaps: true, brake: true }, 16)
  assert.equal(landing.phase, 'live')
  assert.ok(landing.dyn.onGround)
  range(landing.touchdown, 0.1, 2)
  range(landing.vel.length(), 0, 0.01)
})

test('jet go-around from 60% reaches 90% of the requested thrust step sooner than from idle', () => {
  function response(from: number, to: number) {
    const d = bench(from)
    const initial = d.thrust
    const change = bench(to).thrust - initial
    const cmd = { ...idle, throttle: to }
    for (let i = 1; i <= 4 / STEP; i++) {
      d.update(cmd, STEP)
      if ((d.thrust - initial) / change >= 0.9) return i * STEP
    }
    assert.fail('failed to settle within 4 s')
  }
  range(response(0, 1), 2.2, 2.6)
  range(response(0.6, 1), 0.6, 0.8)
  range(response(1, 0.6), 0.45, 0.6)
})

test('jet steady wing sweep matches settled force vectors through both stalls', () => {
  const speed = 25
  const qs = 0.5 * SEA_LEVEL * speed ** 2 * jet.area
  const s = { ...idle, assist: false }
  for (const flap of [0, 1]) {
    for (const degrees of [-32, -20, -8, 0, 12, 18, 20, 30]) {
      const alpha = degrees * DEG,
        sin = Math.sin(alpha),
        cos = Math.cos(alpha)
      const d = bench(0)
      d.onGround = false
      d.clearance = 10
      d.gear = 0
      d.flap = flap
      d.bodyAir.set(0, -speed * sin, -speed * cos)
      // Hold angular velocity at zero as on a wind tunnel balance.
      for (let i = 0; i < 2 / STEP; i++) d.fixed(jet, s, STEP)
      const p = jetPolar(jet, alpha, flap, d.clearance)
      const z = d.force.z + d.thrust
      const cl = (d.force.y * cos - z * sin) / qs,
        cd = (d.force.y * sin + z * cos) / qs
      assert.ok(Math.abs(p.cl - cl) < 1e-5 && Math.abs(p.cd - cd) < 1e-5)
      assert.ok(cd > 0 && Math.abs(p.separation - d.separation) < 1e-5)
    }
  }
  const high = jetPolar(jet, 12 * DEG)
  const low = jetPolar(jet, 12 * DEG, 0, jet.clearance)
  assert.ok(low.cd < high.cd && low.cl === high.cl)
})

test('jet wheel contact resists crosswind yaw until the main gear unloads', () => {
  const a = new Flight(jet, { ...flat, windAt: (_, _t, out) => out.set(5, 0, 0) })
  assert.ok(a.quickArm(0))
  advance(a, full, 6)
  assert.ok(a.agl > 3 && Math.abs(a.pos.x) < 4)
  assert.ok(attitude(a.q).heading < 0)
})
