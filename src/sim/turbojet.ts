import { jetWing } from './jet-wing'
import { SEA_LEVEL, type Dynamics } from './aero'
import type { Wing } from './fleet'
import type { Sticks } from './arena'
import { clamp, mix, smooth, track } from './math'

// Surrogate 85 N single-spool engine. JetCat P100-RX-BL idle and temperature
// range, Xicoy X85 full flow (260 g/min, 325 mL/min), K-85G2 bench curve shape.
// https://www.jetcat.de/de/productdetails/produkte/jetcat/produkte/RC%20ENGINES/Engines/p100_rx-bl
// https://www.xicoyturbines.com/X85kk.html
// https://www.bvmjets.com/images/KingTech/K85G-Review.pdf
export const JET_IDLE = 0.29
const idleFraction = 2.2 / 85
const idleEGT = 540

// Usable fuel in mL, full-tank mass in kg and kerosene at 0.8 kg/L.
export function jetMass(f: Wing, energy: number) {
  return f.mass - (1 - energy) * f.capacity * 0.0008
}

function consume(d: Dynamics, f: Wing, flow: number, dt: number) {
  d.fuelFlow = flow * (f.power / 14800)
  d.energy = clamp(d.energy - (dt * d.fuelFlow) / (60 * f.capacity))
  d.mass = jetMass(f, d.energy)
  if (d.energy === 0) d.thrust = d.power = d.fuelFlow = 0
}

// The twin intakes lose total pressure in crossflow and reverse flight.
// Fade the incidence effect near static conditions.
function recovery(d: Dynamics) {
  const v = d.bodyAir
  const offAxis = (v.x * v.x + v.y * v.y) / (225 + v.lengthSq())
  return 1 - 0.38 * offAxis - 0.45 * smooth(0, 38, v.z)
}

function operatingPoint(d: Dynamics, f: Wing, inlet: number, accel: number, dt: number) {
  const x = clamp((d.rotor - JET_IDLE) / (1 - JET_IDLE))
  const output = x * (0.17 + x * (0.43 + 0.4 * x))
  const gross = mix(idleFraction, 1, output)
  const axial = Math.max(0, -d.bodyAir.z)
  const density = d.rho / SEA_LEVEL
  // F = mdot (Ve - V0), P = mdot Ve_static²/2. Recover axial inlet
  // kinetic energy at the nozzle and subtract inlet momentum (ram drag).
  const airFlow = d.rotor ** 1.65
  const exhaust = (2 * f.power * gross) / (f.thrust * airFlow)
  const ratio = axial / exhaust
  d.thrust = (f.thrust * gross * density * inlet) / (Math.sqrt(1 + ratio * ratio) + ratio)
  d.power = f.power * ((gross * gross) / airFlow) * density * inlet
  const egt = idleEGT + x * (315 * x - 165) + 100 * accel + 75 * (1 - inlet)
  d.egt = dt === 0 ? egt : track(d.egt, egt, dt, egt > d.egt ? 0.34 : 0.8)
  consume(d, f, (80 + 245 * mix(output, x, 0.18) + 50 * accel) * density, dt)
}

// Initialize an already running turbine for quick arm and airborne spawns.
export function primeJet(d: Dynamics, f: Wing, throttle = 0) {
  d.rotor = mix(JET_IDLE, 1, clamp(throttle))
  operatingPoint(d, f, recovery(d), 0, 0)
}

export function startJet(d: Dynamics, f: Wing, t: number, dt: number) {
  if (d.energy <= 0) return coolJet(d, f, dt)
  const ignition = smooth(0.21, 0.37, t)
  const spool = smooth(0.35, 0.83, t)
  d.rotor = 0.065 * smooth(0, 0.35, t) + (JET_IDLE - 0.065) * spool
  d.egt = track(d.egt, mix(20, 630 - 90 * spool, ignition), dt, 0.6)
  const density = d.rho / SEA_LEVEL
  d.thrust = f.thrust * idleFraction * spool ** 2 * density
  d.power = f.power * (idleFraction ** 2 / JET_IDLE ** 1.65) * spool ** 3 * density
  consume(d, f, (38 + 42 * spool) * ignition * density, dt)
}

export function coolJet(d: Dynamics, f: Wing, dt: number) {
  const windmill = d.onGround ? 0 : clamp(-d.bodyAir.z * 0.001, 0, 0.12)
  d.rotor = track(d.rotor, windmill, dt, f.spool * 1.25)
  if (d.rotor < 0.001) d.rotor = 0
  d.thrust = d.power = d.fuelFlow = 0
  d.mass = jetMass(f, d.energy)
  d.egt = track(d.egt, 20, dt, 24 / (1 + 5 * d.rotor))
}

function engine(d: Dynamics, f: Wing, s: Sticks, dt: number) {
  if (!d.running || d.energy <= 0) return coolJet(d, f, dt)
  // ECU bounds fuel ramp to protect the compressor at low RPM. Larger
  // changes are slew limited, while small inputs settle at the governor.
  const x = clamp((d.rotor - JET_IDLE) / (1 - JET_IDLE))
  const error = clamp(s.throttle) - x
  const rising = error > 0
  const inlet = recovery(d)
  const margin = inlet * (1 - 0.65 * smooth(695, 740, d.egt))
  const limit = rising ? (0.225 + 0.4 * smooth(0, 0.76, x)) * margin : 0.38 + 0.51 * x
  const rate = 1.48 / f.spool
  const dx = clamp(track(0, error, dt * rate, rising ? 0.16 : 0.23), -limit * dt * rate, limit * dt * rate)
  d.rotor = mix(JET_IDLE, 1, x + dx)
  operatingPoint(d, f, inlet, dx / (dt * rate), dt)
}

export function turbojet(d: Dynamics, f: Wing, s: Sticks, dt: number) {
  if (!d.starting) engine(d, f, s, dt)
  jetWing(d, f, s, dt)
}
