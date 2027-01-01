import { jetMass, primeJet } from './turbojet'
import {
  idleDrag,
  wingDerivatives,
  wingForces,
  wingPolar,
  wingTrim,
  type WingCondition,
  type WingDerivatives,
} from './wing-model'
import { governedSpeed } from './autorotation'
import { Dynamics, G, neutral, SEA_LEVEL } from './aero'
import type { Sticks } from './arena'
import { type Frame, isTiltrotor, type Wing } from './fleet'
import { type Airspace, Flight, STEP } from './flight'
import { clamp, DEG } from './math'
import { pitchLimit, preset, rotationAxes, type Rotation, type Tune, tuneSticks, validTune } from './rates'
import { packReading } from './telemetry'

export type BenchTest = 'power' | 'aero' | 'pitch' | 'rates'
// Every derivative drives a sweep of its independent variable. The second
// output is a coupled load from the same force evaluation, not a fitted line.
export const derivativeSpecs = {
  Cmq: ['q', 'cm', 'cl'],
  CLq: ['q', 'cl', 'cm'],
  Cmadot: ['alphaDot', 'cm', 'cl'],
  CLadot: ['alphaDot', 'cl', 'cm'],
  Cmalpha: ['alpha', 'cm', 'cl'],
  CLalpha: ['alpha', 'cl', 'cm'],
  Clp: ['p', 'clRoll', 'cn'],
  Clr: ['r', 'clRoll', 'cn'],
  Cnr: ['r', 'cn', 'cy'],
  Cnp: ['p', 'cn', 'clRoll'],
  CYbeta: ['beta', 'cy', 'cn'],
  Clbeta: ['beta', 'clRoll', 'cy'],
  Cnbeta: ['beta', 'cn', 'cy'],
  CYp: ['p', 'cy', 'clRoll'],
  CYr: ['r', 'cy', 'cn'],
  CYbdot: ['betaDot', 'cy', 'cn'],
  Clbdot: ['betaDot', 'clRoll', 'cy'],
  Cnbdot: ['betaDot', 'cn', 'cy'],
  Cmde: ['elevator', 'cm', 'cl'],
  CLde: ['elevator', 'cl', 'cm'],
  Clda: ['aileron', 'clRoll', 'cn'],
  Cnda: ['aileron', 'cn', 'clRoll'],
  Cndr: ['rudder', 'cn', 'cy'],
  CYdr: ['rudder', 'cy', 'cn'],
  Cldr: ['rudder', 'clRoll', 'cn'],
  CLdf: ['flap', 'cl', 'cm'],
  Cmdf: ['flap', 'cm', 'cl'],
} as const satisfies Partial<Record<keyof WingDerivatives, readonly [keyof WingCondition, string, string]>>
export type Derivative = keyof typeof derivativeSpecs
export type Perturbation = (typeof derivativeSpecs)[Derivative][0]
export type WingStudy = 'polar' | 'derivatives' | 'glide'
export type BenchSetup = {
  test: BenchTest
  transient: boolean
  axis: Rotation
  direction: 'forward' | 'side' | 'up'
  cruise: boolean
  flaps: boolean
  study: WingStudy
  derivative: Derivative
  incidence: number
  slip: number
  elevator: number
  aileron: number
  rudder: number
  gear: boolean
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
    study: 'polar',
    derivative: 'Cmq',
    incidence: 0,
    slip: 0,
    elevator: 0,
    aileron: 0,
    rudder: 0,
    gear: false,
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
  | 'deltaLift'
  | 'deltaSide'
  | 'deltaPitch'
  | 'deltaRoll'
  | 'deltaYaw'
  | 'localSlope'
  | 'angularAccel'
  | 'linearAccel'
  | 'sink'
  | 'glideRatio'
  | 'trimAlpha'
  | 'trimElevator'
export type Channels = [Signal, Signal, Signal, Signal]
export type Sample = {
  x: number
  values: [number, number, number, number]
  // The upper instrument follows the same sample as the traces.
  dial: number
  egt?: number
  untrimmed?: 'lift' | 'control' | 'drag' | 'balance'
}
export type Sweep = {
  channels: Channels
  points: Sample[]
  variable: 'time' | 'stick' | 'speed' | 'alpha' | 'beta' | 'angularRate' | 'surface'
  derivative?: {
    key: Derivative
    basis: number
    design: WingDerivatives
    pressure: number
    mass: number
  }
  glide?: { minSink: number; bestGlide: number; mass: number }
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
    study: setup.study === 'derivatives' || setup.study === 'glide' ? setup.study : 'polar',
    derivative: Object.hasOwn(derivativeSpecs, setup.derivative) ? setup.derivative : 'Cmq',
    incidence: bounded(setup.incidence, -30, 30, 0),
    slip: bounded(setup.slip, -20, 20, 0),
    elevator: bounded(setup.elevator, -100, 100, 0),
    aileron: bounded(setup.aileron, -100, 100, 0),
    rudder: bounded(setup.rudder, -100, 100, 0),
    gear: setup.gear === true,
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
    const p = wingPolar(f, x * DEG, b.flaps ? 1 : 0, f.engine === 'jet' ? b.clearance : Infinity)
    points.push({ x, values: [q * f.area * p.cl, q * f.area * p.cd, p.cl, p.cd], dial: x })
    separation.push(p.separation)
  }
  return { channels: ['lift', 'drag', 'cl', 'cd'], points, separation, variable: 'alpha' }
}

function wingState(f: Wing, b: BenchSetup) {
  return {
    rho: density(b),
    mass: f.engine === 'jet' ? jetMass(f, b.energy / 100) : f.mass,
    gear: b.gear && f.engine !== 'prop' ? 1 : 0,
    flap: b.flaps ? 1 : 0,
    extraDrag: idleDrag(f, false, 0),
  }
}

const loads = {
  cm: ['pitchMoment', 'deltaPitch', 0],
  cn: ['yawMoment', 'deltaYaw', 1],
  clRoll: ['rollMoment', 'deltaRoll', 2],
  cy: ['side', 'deltaSide', null],
  cl: ['lift', 'deltaLift', null],
} as const

function derivativeSweep(f: Wing, b: BenchSetup): Sweep {
  const key = b.derivative
  const [input, output, coupled] = derivativeSpecs[key]
  const [force, signal, inertia] = loads[output]
  const [other, secondary] = loads[coupled]
  const design = wingDerivatives(f)
  const { mass, ...config } = wingState(f, b)
  const state: WingCondition = {
    ...config,
    speed: b.speed,
    alpha: b.incidence * DEG,
    beta: b.slip * DEG,
    elevator: b.elevator / 100,
    aileron: b.aileron / 100,
    rudder: b.rudder / 100,
  }
  const read = (x: number) => {
    state[input] = x
    return wingForces(f, state, design)
  }
  const neutral = read(0)
  const surface = input === 'elevator' || input === 'aileron' || input === 'rudder' || input === 'flap'
  const variable = surface ? 'surface' : input === 'alpha' || input === 'beta' ? input : 'angularRate'
  const extent = surface ? 100 : input === 'alpha' ? 30 : input === 'beta' ? 20 : input === 'p' ? 240 : 120
  const unit = surface ? 0.01 : DEG
  const length = input === 'q' || input === 'alphaDot' ? design.chord : f.span
  const basis = variable === 'angularRate' ? length / (2 * Math.max(1.5, b.speed)) : 1
  // A small perturbation of the *normalised* input. At servo stops use a
  // one-sided difference to stay within the physically attainable travel.
  const h = 1e-5 / basis
  const points: Sample[] = [],
    separation: number[] = []
  const n = surface ? 100 : 120
  for (let i = input === 'flap' ? 0 : -n; i <= n; i++) {
    const x = (extent * i) / n
    const v = x * unit
    const point = read(v)
    const a = surface ? Math.max(input === 'flap' ? 0 : -1, v - h) : v - h
    const z = surface ? Math.min(1, v + h) : v + h
    const local = (read(z)[output] - read(a)[output]) / ((z - a) * basis)
    const delta = point[force] - neutral[force]
    const acceleration = inertia === null ? delta / mass : delta / f.inertia[inertia] / DEG
    points.push({ x, dial: v * basis, values: [delta, point[other] - neutral[other], local, acceleration] })
    separation.push(point.separation)
  }
  return {
    channels: [signal, secondary, 'localSlope', inertia === null ? 'linearAccel' : 'angularAccel'],
    points,
    separation,
    variable,
    derivative: { key, basis, design, pressure: neutral.qbar, mass },
  }
}

// Solve a straight, power-off descent in still air. The steady normal load
// is cos(gamma), with sin(gamma) = D/W. Do not connect an infeasible
// low-speed branch to the valid polar or use it for either optimum.
function glideSweep(f: Wing, b: BenchSetup): Sweep {
  const options = { ...wingState(f, b), load: 1 }
  const weight = options.mass * G
  const points: Sample[] = []
  let bestGlide = -1,
    minSink = -1
  for (let i = 10; i <= 10 * speedLimit(f); i++) {
    const speed = i / 10
    options.load = 1
    let trim = wingTrim(f, speed, options)
    let residual = Math.hypot(trim.lift, trim.drag) - weight
    // A direct normal-load correction converges quickly near best glide.
    // Bound each successive estimate by the measured force residual. If a
    // steep descent oscillates between bounds, bisect the remaining range.
    let low = 0,
      high = 1
    for (let j = 0; j < 22 && Math.abs(residual) > weight * 1e-6; j++) {
      if (residual > 0) high = options.load
      else low = options.load
      if (high - low < 1e-8) break
      const next = Math.sqrt(Math.max(0, 1 - (trim.drag / weight) ** 2))
      options.load = j < 5 && next >= low && next <= high && next !== options.load ? next : (low + high) / 2
      trim = wingTrim(f, speed, options)
      residual = Math.hypot(trim.lift, trim.drag) - weight
    }
    if (!trim.valid || trim.glide <= 0 || Math.abs(residual) > 0.0001 * weight) {
      const untrimmed =
        Math.abs(trim.elevator) > 0.999
          ? 'control'
          : trim.drag >= weight
            ? 'drag'
            : trim.lift < weight * options.load * 0.995
              ? 'lift'
              : 'balance'
      points.push({ x: speed, dial: 0, values: [0, 0, 0, 0], untrimmed })
      continue
    }
    const angle = Math.atan2(trim.drag, trim.lift)
    const sink = speed * Math.sin(angle)
    const index = points.length
    if (minSink < 0 || sink < points[minSink].values[0]) minSink = index
    if (bestGlide < 0 || trim.glide > points[bestGlide].values[1]) bestGlide = index
    points.push({ x: speed, dial: angle / DEG, values: [sink, trim.glide, trim.alpha / DEG, 100 * trim.elevator] })
  }
  return {
    channels: ['sink', 'glideRatio', 'trimAlpha', 'trimElevator'],
    points,
    variable: 'speed',
    glide: { minSink, bestGlide, mass: options.mass },
  }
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
  if (b.test === 'aero') {
    if (frame.kind !== 'wing') return rotorSweep(frame, t, b)
    if (b.study === 'derivatives') return derivativeSweep(frame, b)
    if (b.study === 'glide') return glideSweep(frame, b)
    return wingSweep(frame, b)
  }
  if (b.test === 'rates') return response(frame, t, b)
  return drive(frame, stock, t, b)
}

// All shortcuts point to measured samples, including non-monotone collective curves.
export function landmark(s: Sweep, f: Frame) {
  if (s.derivative || s.glide) return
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
