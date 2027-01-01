import assert from 'node:assert/strict'
import test from 'node:test'
import { attitude, cold, neutral } from '../src/sim/aero'
import { fleet, frameById, wingspeed, type Wing } from '../src/sim/fleet'
import { Flight, STEP, type Airspace, type Controls } from '../src/sim/flight'
import { DEG, random } from '../src/sim/math'
import {
  G,
  SEA_LEVEL,
  idleDrag,
  wingDerivatives,
  wingForces,
  wingPolar,
  wingTrim,
  type WingCondition,
  type WingDerivatives,
  type WingLoads,
} from '../src/sim/wing-model'

const wings = fleet.filter((f): f is Wing => f.kind === 'wing')
const trainer = frameById('trainer') as Wing
const cirrus = frameById('cirrus') as Wing
const flat: Airspace = {
  height: () => 0,
  collision: () => null,
  windAt: (_, _time, out) => out.setScalar(0),
  elevation: 0,
  indoor: false,
}
const near = (x: number, target: number, margin = 1e-6) =>
  assert.ok(Math.abs(x - target) <= margin, `${x} outside ${target} ± ${margin}`)
function fly(a: Flight, s: Controls, seconds: number) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) a.step(s)
}

// These tests differentiate the loads themselves, including the pressure
// and incidence differences between the semi-spans.
test('clean static, damping, cross and control derivatives are the actual slopes at zero incidence', () => {
  const columns: [keyof WingCondition, keyof WingLoads, keyof WingDerivatives][] = [
    ['alpha', 'cl', 'CLalpha'],
    ['alpha', 'cm', 'Cmalpha'],
    ['q', 'cl', 'CLq'],
    ['q', 'cm', 'Cmq'],
    ['alphaDot', 'cl', 'CLadot'],
    ['alphaDot', 'cm', 'Cmadot'],
    ['beta', 'cy', 'CYbeta'],
    ['beta', 'clRoll', 'Clbeta'],
    ['beta', 'cn', 'Cnbeta'],
    ['p', 'cy', 'CYp'],
    ['p', 'clRoll', 'Clp'],
    ['p', 'cn', 'Cnp'],
    ['r', 'cy', 'CYr'],
    ['r', 'clRoll', 'Clr'],
    ['r', 'cn', 'Cnr'],
    ['betaDot', 'cy', 'CYbdot'],
    ['betaDot', 'clRoll', 'Clbdot'],
    ['betaDot', 'cn', 'Cnbdot'],
    ['elevator', 'cl', 'CLde'],
    ['elevator', 'cm', 'Cmde'],
    ['aileron', 'clRoll', 'Clda'],
    ['aileron', 'cn', 'Cnda'],
    ['rudder', 'cy', 'CYdr'],
    ['rudder', 'clRoll', 'Cldr'],
    ['rudder', 'cn', 'Cndr'],
    ['flap', 'cl', 'CLdf'],
    ['flap', 'cm', 'Cmdf'],
  ]
  for (const f of wings) {
    const d = wingDerivatives(f)
    assert.ok(d.Cmalpha < 0 && d.Cmq < 0 && d.Clp < 0 && d.Cnr < 0)
    assert.ok(d.Cnbeta > 0 && d.CYbeta < 0 && d.Cnda < 0)
    for (const speed of [f.cruise, f.cruise * 1.47]) {
      const long = (2 * speed) / (f.area / f.span),
        lat = (2 * speed) / f.span
      const scale: Partial<Record<keyof WingCondition, number>> = {
        q: long,
        alphaDot: long,
        p: lat,
        r: lat,
        betaDot: lat,
      }
      const epsilon = 1e-6
      for (const [input, output, name] of columns) {
        const at = (sign: number) =>
          wingForces(f, { speed, alpha: 0, [input]: sign * epsilon * (scale[input] ?? 1) })[output]
        near((at(1) - at(-1)) / (2 * epsilon), d[name])
      }
    }
  }
})

test('air-relative work, finite reverse flow, gear, induced drag and the steady polar agree', () => {
  for (const f of wings) {
    for (const flap of [0, 1]) {
      for (let angle = -180; angle <= 180; angle += 3) {
        const alpha = angle * DEG,
          speed = f.cruise
        const p = wingPolar(f, alpha, flap)
        const a = wingForces(f, { speed, alpha, flap })
        near(a.cl, p.cl)
        near(a.cd, p.cd)
        near(a.separation, p.separation)
        assert.ok(a.drag > 0)
        for (const beta of [-0.35, 0, 0.3]) {
          const b = wingForces(f, { speed, alpha, beta, flap })
          const work =
            speed *
            (b.forceX * Math.sin(beta) - (b.forceY * Math.sin(alpha) + b.forceZ * Math.cos(alpha)) * Math.cos(beta))
          near(work, -speed * b.drag)
          assert.ok(work < 0)
        }
      }
    }
    const point = { speed: f.cruise, alpha: 7 * DEG }
    const clean = wingForces(f, point)
    near(wingForces(f, { ...point, gear: 1 }).cd - clean.cd, f.engine === 'prop' ? 0 : 0.017)
    const ground = wingForces(f, { ...point, clearance: f.clearance })
    near(ground.cl, clean.cl)
    assert.ok(ground.cd < clean.cd)
    const stopped = wingForces(f, { alpha: 0, speed: 0, rudder: 1, aileron: 1, elevator: 1 })
    near(stopped.rollMoment + stopped.yawMoment + stopped.pitchMoment, 0)
  }
})

test('passive aerodynamic forces and moments dissipate net mechanical energy even in tumbling flight', () => {
  const rng = random(138)
  for (const f of wings) {
    const a = wingDerivatives(f)
    for (let i = 0; i < 25000; i++) {
      const speed = 0.2 + rng() * f.cruise * 2
      const alpha = (rng() - 0.5) * 2 * Math.PI
      const beta = (rng() - 0.5) * Math.PI
      const p = (2 * rng() - 1) * 8,
        q = (2 * rng() - 1) * 6,
        r = (2 * rng() - 1) * 4
      const w = wingForces(f, { speed, alpha, beta, p, q, r }, a)
      const power = w.pitchMoment * q + w.rollMoment * p + w.yawMoment * r - speed * w.drag
      assert.ok(power <= 0, f.id)
    }
  }
})

test('power-off drag treats the folded propeller and stopped turbine separately', () => {
  assert.equal(idleDrag(cirrus, false, 0), 0)
  assert.equal(idleDrag(trainer, false, 0), 0.009)
  assert.equal(idleDrag(trainer, true, 0.6), 0)
  assert.equal(idleDrag(frameById('zmo') as Wing, false, 0), 0)
  assert.equal(idleDrag(frameById('turbine') as Wing, false, 0.05), 0.004)
})

test('convective wake and separated flow retain history and converge back to the static curve', () => {
  for (const f of wings) {
    const speed = f.sailplane ? 8 : f.cruise
    let prior = wingForces(f, { speed, alpha: (f.stall - 8) * DEG })
    const move = (quarterDegrees: number) => {
      prior = wingForces(f, { speed, alpha: (f.stall + quarterDegrees / 4) * DEG, previous: prior, dt: STEP })
    }
    for (let i = -31; i <= 4; i++) move(i)
    const rising = prior
    for (let i = 5; i <= 30; i++) move(i)
    for (let i = 29; i >= 4; i--) move(i)
    near(prior.alpha, rising.alpha)
    assert.ok(prior.separation > rising.separation + 0.22)
    assert.ok(prior.cl < rising.cl - 0.18)
    assert.ok(rising.alphaDot > 0 && prior.alphaDot < 0)
    assert.ok(rising.downwash > prior.downwash)
    for (let i = 0; i < 3 / STEP; i++) move(-32)
    const attached = wingPolar(f, (f.stall - 8) * DEG)
    near(prior.separation, attached.separation)
    near(prior.cl, attached.cl)
  }
})

test('opposing gusts and aileron camber can stall one panel before its partner', () => {
  const condition = { speed: 11, alpha: trainer.stall * DEG }
  const up = wingForces(trainer, { ...condition, windDelta: { x: 0, y: 2.3, z: 0 } })
  const down = wingForces(trainer, { ...condition, windDelta: { x: 0, y: -2.3, z: 0 } })
  near(up.rollMoment, -down.rollMoment)
  near(up.rightAlpha, down.leftAlpha)
  assert.ok(up.rightSeparation > up.leftSeparation + 0.6)
  const normal = wingForces(trainer, { speed: 11, alpha: 0.04, aileron: 0.6 })
  const slow = wingForces(trainer, { ...condition, alpha: condition.alpha + DEG, aileron: 0.6 })
  assert.ok(normal.rollMoment > 0 && normal.yawMoment < 0)
  assert.ok(slow.leftSeparation > slow.rightSeparation && slow.rollMoment < 0)
})

test('trim simultaneously balances pitching moment and the requested normal force', () => {
  for (const f of wings) {
    for (const rho of [SEA_LEVEL, 0.96]) {
      const opts = { mass: f.mass * 0.95, flap: 0.28, rho, gear: 0.3, thrust: f.mass * G * 0.16, load: 1.23 }
      const t = wingTrim(f, f.cruise, opts)
      const forces = wingForces(f, { speed: f.cruise, alpha: t.alpha, elevator: t.elevator, ...opts })
      assert.ok(t.valid)
      near(t.lift + opts.thrust * Math.sin(t.alpha), opts.mass * G * opts.load, 0.0001)
      near(forces.pitchMoment, 0, 0.00001)
      near(forces.lift / forces.drag, t.glide)
    }
    assert.ok(!wingTrim(f, 0.6 * wingspeed(f)).valid)
  }
})

test('wing station wind differences reach the integrator and change the roll without a centre gust', () => {
  const bank = (gradient: number) => {
    const a = new Flight(cirrus, { ...flat, windAt: (p, _t, v) => v.set(0, p.x * gradient, 0) }).launch(
      100,
      7.9,
      true,
    )
    a.step({ ...cold(), assist: false })
    near(a.wind.y, 0)
    near(a.dyn.wingWind.length(), Math.abs(gradient) * 0.7 * cirrus.span)
    return attitude(a.q).roll
  }
  const left = bank(1.1),
    right = bank(-1.1)
  assert.ok(left < 0 && right > 0)
  near(left, -right)
  near(bank(0), 0)
})

test('power-off control is aerodynamic, and centering manual roll does not level the aircraft', () => {
  for (const f of wings.filter((f) => !f.tiltrotor)) {
    const a = new Flight(f, flat).launch(120, f.sailplane ? 7.9 : f.cruise, !!f.sailplane)
    a.disarm()
    const free = { ...cold(), assist: false }
    fly(a, { ...free, roll: 0.33 }, 0.3)
    const bank = attitude(a.q).roll
    assert.ok(bank > 3 * DEG && a.dyn.surfaces.z > 0.3)
    fly(a, free, 0.6)
    assert.ok(attitude(a.q).roll > bank * 0.75)
    assert.ok(Math.abs(a.dyn.surfaces.z) < 0.001)
    assert.equal(a.phase, 'ready')
    assert.equal(a.dyn.power, 0)
    fly(a, free, 1)
    assert.equal(a.dyn.thrust, 0)
  }
})

test('powered-down fixed wings can reach a positive stall and regain attached flow by unloading', () => {
  for (const f of wings.filter((f) => !f.tiltrotor)) {
    const a = new Flight(f, flat).launch(170, wingspeed(f) * 1.56)
    a.disarm()
    a.dyn.rotor = 0
    for (let i = 0; i < 120 && a.dyn.separation < 0.8; i++) a.step({ ...cold(), assist: false, pitch: 1 })
    assert.ok(a.dyn.separation >= 0.8 && a.dyn.alpha > f.stall * DEG, f.id)
    const height = a.pos.y
    fly(a, cold(), 4)
    assert.ok(a.dyn.separation < 0.01 && a.dyn.alpha < f.stall * DEG)
    assert.ok(a.pos.y < height)
    assert.equal(a.dyn.thrust, 0)
    assert.equal(a.fault, '')
  }
})

test('converted tiltrotor uses the same aerodynamic moments while the aft motor is stopped', () => {
  const f = frameById('zmo') as Wing
  const a = new Flight(f, flat).launch(60, f.cruise)
  fly(a, { ...neutral(f), cruise: true, assist: false, pitch: 0.08, roll: 0.12, yaw: 0.1 }, 0.25)
  const d = a.dyn,
    w = d.wingLoads!
  assert.equal(d.nacelle, 1)
  assert.equal(d.motors[2], 0)
  near(d.force.x, w.forceX)
  near(d.force.y, w.forceY)
  near(d.force.z, w.forceZ - d.thrust)
  near(d.torque.x, w.pitchMoment)
  near(d.torque.y, -w.yawMoment)
  near(d.torque.z, -w.rollMoment)
})

test('folded propeller glide, crosswind drift and lift in rising air over sixty seconds', (t) => {
  const { k } = wingDerivatives(cirrus)
  const best = 1 / (2 * Math.sqrt(cirrus.cd0 * k))
  near(best, 21.62, 0.04)
  for (const assist of [true, false])
    for (const up of [0, 1.6]) {
      const cross = up ? 5 : 0
      const a = new Flight(cirrus, { ...flat, windAt: (_p, _t, v) => v.set(cross, up, 0) }).launch(160, 7.91, true)
      a.disarm()
      fly(a, { ...cold(), assist }, 60)
      const sink = up - a.vel.y
      const glide = -a.vel.z / sink
      t.diagnostic(JSON.stringify({ assist, up, sink, glide, speed: a.dyn.airspeed }))
      assert.ok(sink > 0.31 && sink < 0.41)
      assert.ok(glide > 20.5 && glide < best + 0.5)
      assert.ok(a.dyn.airspeed > 7.3 && a.dyn.airspeed < 8.25)
      assert.equal(a.dyn.thrust, 0)
      assert.equal(a.dyn.power, 0)
      near(a.pos.x, cross * 60, 0.001)
      assert.equal(a.pos.y > 160, up > 0)
    }
})

test('neutral manual glider shows a decaying exchange of airspeed for height', () => {
  const a = new Flight(cirrus, flat).launch(175, 9.5, true)
  a.disarm()
  const s = { ...cold(), assist: false }
  const peaks: number[] = [],
    valleys: number[] = []
  let last = a.vel.length(),
    slope = 0
  for (let i = 0; i < 26 / STEP; i++) {
    a.step(s)
    const next = a.vel.length()
    if (slope > 0 && next < last) peaks.push(last)
    if (slope < 0 && next > last) valleys.push(last)
    slope = next - last
    last = next
    assert.ok(a.dyn.separation < 0.03)
  }
  assert.ok(peaks.length >= 4 && valleys.length >= 4)
  assert.ok(peaks[1] - valleys[0] > 1.5)
  assert.ok(peaks[3] < peaks[2] && peaks[2] < peaks[1])
  assert.ok(valleys[3] > valleys[2] && valleys[2] > valleys[1])
})

test('rollout, steady flight, roll authority and coordinated turn checks', (t) => {
  for (const f of wings.filter((f) => !f.tiltrotor)) {
    const s = neutral(f)
    const launch = new Flight(f, flat)
    assert.ok(launch.quickArm(0))
    while (launch.dyn.onGround && launch.time < 7) launch.step({ ...s, throttle: 1 })
    assert.ok(!launch.dyn.onGround)
    const takeoff = launch.vel.length()
    assert.ok(takeoff > wingspeed(f) && takeoff < 2 * wingspeed(f))
    const start = () => new Flight(f, flat).launch(120, f.cruise)
    const cruise = start(),
      roll = start(),
      turn = start()
    fly(cruise, s, 20)
    fly(roll, { ...s, assist: false, roll: 1 }, 0.5)
    fly(turn, { ...s, roll: 0.65 }, 5)
    const rate = -roll.dyn.omega.z / DEG
    assert.ok(Math.abs(cruise.vel.y) < 0.1 && Math.abs(cruise.dyn.roll) < DEG)
    assert.ok(cruise.vel.length() > 0.8 * f.cruise && cruise.vel.length() < 1.4 * f.cruise)
    assert.ok(rate > 0.6 * f.rates[2] && rate < 1.25 * f.rates[2])
    assert.ok(turn.dyn.roll > 29 * DEG && Math.abs(turn.dyn.beta) < 2 * DEG)
    near(turn.dyn.load, 1 / Math.cos(turn.dyn.roll), 0.055)
    t.diagnostic(
      JSON.stringify({
        id: f.id,
        run: -launch.pos.z,
        takeoff,
        cruise: cruise.vel.length(),
        rate,
        bank: turn.dyn.roll / DEG,
        slip: turn.dyn.beta / DEG,
      }),
    )
  }
})

test('turn and recovery trajectories converge at twice the simulation rate', () => {
  for (const f of wings.filter((f) => !f.tiltrotor)) {
    const run = (dt: number) => {
      const a = new Flight(f, flat).launch(120, f.cruise)
      const s = neutral(f)
      for (let i = 0; i < 7 / dt; i++) a.step({ ...s, roll: i * dt < 2.25 ? 0.72 : 0 }, dt)
      return a
    }
    const a = run(STEP),
      b = run(STEP / 2)
    assert.ok(a.pos.distanceTo(b.pos) < 0.2)
    assert.ok(a.vel.distanceTo(b.vel) < 0.05)
    assert.ok(a.q.angleTo(b.q) < 0.1 * DEG)
  }
})
