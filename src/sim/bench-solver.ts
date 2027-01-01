import { primeJet } from './turbojet'
import { jetPolar } from './jet-wing'
import { governedSpeed } from './autorotation'
import { Dynamics, G, neutral, polar, SEA_LEVEL } from './aero'
import type { Sticks } from './arena'
import { type Frame, isTiltrotor, type Wing } from './fleet'
import { type Airspace, Flight, STEP } from './flight'
import { clamp, DEG } from './math'
import { pitchLimit, preset, rotationAxes, type Rotation, type Tune, tuneSticks, validTune } from './rates'
import { packReading } from './telemetry'

export type BenchTest = 'power' | 'aero' | 'pitch' | 'rates'
export type BenchSetup = {
  test: BenchTest
  transient: boolean
  axis: Rotation
  direction: 'forward' | 'side' | 'up'
  cruise: boolean
  flaps: boolean
  elevation: number
  clearance: number
  energy: number
  speed: number
  stick: number
  pulse: number
}

export function initialSetup(f: Frame, test: BenchTest = 'power'): BenchSetup {
  return {
    test,
    transient: false,
    axis: 'roll',
    direction: 'forward',
    cruise: false,
    flaps: false,
    elevation: 0,
    clearance: 10,
    energy: 100,
    speed: test === 'aero' && f.kind === 'wing' ? f.cruise : 0,
    stick: test === 'power' ? 90 : f.kind === 'heli' ? 65 : f.kind === 'wing' ? 60 : 45,
    pulse: 55,
  }
}

export type Signal =
  | 'thrust'
  | 'power'
  | 'ratio'
  | 'current'
  | 'fuelFlow'
  | 'angle'
  | 'rpm'
  | 'lift'
  | 'drag'
  | 'cl'
  | 'cd'
  | 'loss'
  | 'pressure'
  | 'rate'
  | 'target'
  | 'travel'
  | 'speed'
  | 'height'
export type Channels = [Signal, Signal, Signal, Signal]
export type Sample = {
  x: number
  values: [number, number, number, number]
  // The upper instrument follows the same sample as the traces.
  dial: number
  egt?: number
}
export type Sweep = {
  channels: Channels
  points: Sample[]
  variable: 'time' | 'stick' | 'speed' | 'alpha'
  // Settled force under the post-step command, used to measure response time.
  targetThrust?: number
  // 0–1 separation from the polar, for the wing chart only.
  separation?: number[]
}

function bounded(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? clamp(value, min, max) : fallback
}

export function speedLimit(f: Frame) {
  return Math.ceil((f.cruise * 2) / 5) * 5
}

function conditions(f: Frame, setup: BenchSetup): BenchSetup {
  const normal = initialSetup(f, setup.test)
  const cruise = isTiltrotor(f) && setup.cruise === true
  const minSpeed = setup.test === 'aero' && f.kind === 'wing' ? 1 : cruise ? 14 : 0
  return {
    test: setup.test === 'pitch' && f.kind !== 'heli' ? 'power' : setup.test,
    axis: rotationAxes.includes(setup.axis) ? setup.axis : 'roll',
    direction: ['up', 'side'].includes(setup.direction) ? setup.direction : 'forward',
    cruise,
    flaps: setup.flaps === true,
    transient: (setup.test === 'power' || setup.test === 'rates') && setup.transient === true,
    elevation: bounded(setup.elevation, 0, 4000, 0),
    clearance: bounded(setup.clearance, f.clearance, 10, 10),
    speed: bounded(setup.speed, minSpeed, speedLimit(f), Math.max(minSpeed, normal.speed)),
    energy: bounded(setup.energy, 5, 100, 100),
    stick: bounded(setup.stick, 0, 100, normal.stick),
    pulse: bounded(setup.pulse, -100, 100, normal.pulse),
  }
}

const density = (b: BenchSetup) => SEA_LEVEL * Math.exp(-b.elevation / 9000)

function stand(f: Frame, b: BenchSetup, speed: number) {
  const d = new Dynamics(f)
  d.running = true
  d.onGround = false
  d.clearance = b.clearance
  d.gear = 0
  d.cruise = b.cruise
  d.nacelle = b.cruise ? 1 : 0
  d.rho = density(b)
  if (b.direction === 'side') d.bodyAir.x = d.groundX = speed
  else if (b.direction === 'up') d.bodyAir.y = d.vertical = speed
  else d.bodyAir.z = d.groundZ = -speed
  return d
}

// A restrained dynamometer. The mount reacts all torques and the supply holds
// its state of charge. Settle the exponential actuators at constant command first,
// then read forces at the simulator time step. Never advance Flight by a long step.
function advance(d: Dynamics, s: Sticks, b: BenchSetup, dt: number) {
  d.omega.setScalar(0)
  d.energy = b.energy / 100
  d.update(s, dt)
}
function settle(d: Dynamics, s: Sticks, b: BenchSetup) {
  if (d.f.kind === 'wing' && d.f.engine === 'jet') {
    d.energy = b.energy / 100
    primeJet(d, d.f, s.throttle)
    advance(d, s, b, STEP)
    return
  }
  if (d.f.kind === 'heli') {
    // Start at the no-droop equilibrium, then let the same torque and power
    // limits as the flight model set the actual head speed. The freewheel
    // is an energy integrator. It cannot be settled by stepping several
    // seconds in one go like a closed-form exponential actuator.
    d.collective = s.collective ?? 0
    d.rotor = governedSpeed(d.collective)
    let previous = Infinity
    for (let i = 0; i < Math.ceil(Math.max(4, d.f.spool * 24) / STEP); i++) {
      const rpm = d.rotor
      advance(d, s, b, STEP)
      if (i >= 3 && Math.abs(d.rotor - rpm) < 1e-10 && Math.abs(d.power - previous) < 1e-5) break
      previous = d.power
    }
    return
  }
  const interval = Math.max(0.4, d.f.spool * 4)
  for (let i = 0; i < 5; ++i) advance(d, s, b, interval)
  advance(d, s, b, STEP)
}
function controls(f: Frame, t: Tune, b: BenchSetup, percent: number, deflection = 0) {
  const s = { ...neutral(f), assist: false, throttle: percent / 100, cruise: b.cruise }
  s[b.axis] = deflection / 100
  return tuneSticks(s, f, t)
}

function drive(f: Frame, stock: Frame, t: Tune, b: BenchSetup): Sweep {
  const pitch = b.test === 'pitch'
  const channels: Channels = pitch
    ? ['angle', 'thrust', 'ratio', 'rpm']
    : ['thrust', 'power', 'ratio', f.cells ? 'current' : 'fuelFlow']
  const points: Sample[] = []
  const read = (x: number, d: Dynamics) => {
    const rpm = d.rotor * f.maxRPM
    const ratio = d.thrust / (d.mass * G)
    const angle = d.collective * pitchLimit
    const pack = packReading(f, b.energy / 100, d.power)
    points.push({
      x,
      dial: pitch ? angle : rpm,
      ...(f.kind === 'wing' && f.engine === 'jet' ? { egt: d.egt } : {}),
      values: pitch ? [angle, d.thrust, ratio, rpm] : [d.thrust, d.power, ratio, pack?.current ?? d.fuelFlow],
    })
  }
  let targetThrust: number | undefined
  if (b.transient) {
    const d = stand(f, b, b.speed)
    const before = controls(f, t, b, f.kind === 'heli' ? 50 : 0)
    const after = controls(f, t, b, b.stick)
    settle(d, before, b)
    read(0, d)
    // Use the stock timebase even after adjusting the lag. Compare at identical times.
    const duration = Math.max(0.5, Math.ceil(stock.spool * 7 * 2) / 2)
    for (let i = 1; i <= Math.round(duration / STEP); ++i) {
      advance(d, after, b, STEP)
      read(i * STEP, d)
    }
    settle(d, after, b)
    targetThrust = d.thrust
  } else {
    for (let i = 0; i <= 200; ++i) {
      const x = i / 2
      const d = stand(f, b, b.speed)
      const s = controls(f, t, b, x)
      settle(d, s, b)
      read(x, d)
    }
  }
  return { channels, points, variable: b.transient ? 'time' : 'stick', targetThrust }
}

function wingSweep(f: Wing, b: BenchSetup): Sweep {
  const points: Sample[] = []
  const separation: number[] = []
  const q = 0.5 * density(b) * b.speed ** 2
  for (let i = -120; i <= 120; ++i) {
    const x = i / 4
    const p =
      f.engine === 'jet' ? jetPolar(f, x * DEG, b.flaps ? 1 : 0, b.clearance) : polar(f, x * DEG, b.flaps ? 1 : 0)
    points.push({ x, values: [q * f.area * p.cl, q * f.area * p.cd, p.cl, p.cd], dial: x })
    separation.push(p.separation)
  }
  return { channels: ['lift', 'drag', 'cl', 'cd'], points, separation, variable: 'alpha' }
}

function rotorSweep(f: Frame, t: Tune, b: BenchSetup): Sweep {
  const points: Sample[] = []
  const s = controls(f, t, b, b.stick)
  const limit = speedLimit(f)
  for (let i = 0; i <= limit * 4; ++i) {
    const x = i / 4
    const d = stand(f, b, x)
    settle(d, s, b)
    // +X right, +Y up, -Z forward. Remove axial rotor thrust in a vertical test.
    const drag = b.direction === 'forward' ? d.force.z : b.direction === 'side' ? -d.force.x : d.thrust - d.force.y
    points.push({ x, dial: d.rotor * f.maxRPM, values: [drag, drag * x, d.thrust, 0.5 * d.rho * x * x] })
  }
  return { channels: ['drag', 'loss', 'thrust', 'pressure'], points, variable: 'speed' }
}

function response(f: Frame, t: Tune, b: BenchSetup): Sweep {
  const world: Airspace = {
    elevation: b.elevation,
    indoor: false,
    height: () => 0,
    collision: () => null,
    windAt: (_p, _time, v) => {
      v.setScalar(0)
    },
  }
  const origin = 120
  const launch = () => new Flight(f, world).launch(origin, f.kind === 'wing' ? f.cruise : 0)
  const command = (value: number) => controls(f, t, { ...b, cruise: isTiltrotor(f) }, b.stick, value)
  const axis = rotationAxes.indexOf(b.axis)
  const points: Sample[] = []
  const read = (x: number, a: Flight, s: Sticks, stick: number) => {
    const w = a.dyn.omega
    const rate = [-w.z, w.x, -w.y][axis] / DEG
    points.push({
      x,
      dial: stick,
      values: [rate, s.rates?.[axis] ?? 100 * s[b.axis], a.vel.length(), a.pos.y - origin],
    })
  }
  if (b.transient) {
    const a = launch()
    const input = command(b.pulse),
      released = command(0)
    read(0, a, input, b.pulse)
    for (let i = 1; i <= Math.round(1.5 / STEP); ++i) {
      const held = i <= Math.round(0.5 / STEP)
      const s = held ? input : released
      a.step(s)
      read(i * STEP, a, s, held ? b.pulse : 0)
    }
  } else {
    // Each angle-rate measurement starts from a fresh airborne state. We don't
    // carry momentum, actuator state or energy across points in a stick sweep.
    for (let x = -100; x <= 100; x += 2) {
      const a = launch()
      const s = command(x)
      for (let i = 0; i < Math.round(0.25 / STEP); ++i) a.step(s)
      read(x, a, s, x)
    }
  }
  return {
    channels: ['rate', f.kind === 'wing' ? 'travel' : 'target', 'speed', 'height'],
    points,
    variable: b.transient ? 'time' : 'stick',
  }
}

export function solveBench(frame: Frame, tune: Tune, setup: BenchSetup, stock = frame): Sweep {
  const b = conditions(frame, setup)
  const t = validTune(tune) ? tune : preset(frame)
  if (b.test === 'aero') return frame.kind === 'wing' ? wingSweep(frame, b) : rotorSweep(frame, t, b)
  if (b.test === 'rates') return response(frame, t, b)
  return drive(frame, stock, t, b)
}

// All shortcuts point to measured samples, including non-monotone collective curves.
export function landmark(s: Sweep, f: Frame) {
  const { points, channels, targetThrust } = s
  const best = (metric: (p: Sample) => number) =>
    points.reduce((i, p, j) => (metric(p) > metric(points[i]) ? j : i), 0)
  if (targetThrust !== undefined) {
    const start = points[0].values[0]
    const delta = targetThrust - start
    if (Math.abs(delta) < 1e-6) return
    const index = points.findIndex((p) => (p.values[0] - start) / delta >= 0.9)
    if (index >= 0) return { kind: 't90', index, value: points[index].x } as const
    return
  }
  if (channels[0] === 'rate') {
    const index = best((p) => Math.abs(p.values[0]))
    return { kind: 'peak', index, value: Math.abs(points[index].values[0]) } as const
  }
  if (channels[0] === 'lift') {
    const ratio = (p: Sample) => p.values[0] / p.values[1]
    const index = best(ratio)
    return { kind: 'glide', index, value: ratio(points[index]) } as const
  }
  if (channels[0] === 'drag') {
    const index = best((p) => -Math.abs(p.x - f.cruise))
    return { kind: 'cruise', index, value: points[index].x } as const
  }
  const crossing = points.findIndex((p, i) => p.values[2] >= 1 && i > 0 && points[i - 1].values[2] < 1)
  if (crossing >= 0) {
    const index = points[crossing].values[2] - 1 < 1 - points[crossing - 1].values[2] ? crossing : crossing - 1
    return { kind: 'balance', index, value: points[index].x } as const
  }
  const index = best((p) => p.values[2])
  return { kind: 'ratio', index, value: points[index].values[2] } as const
}
