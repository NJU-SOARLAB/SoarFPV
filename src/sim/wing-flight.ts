import type { Dynamics } from './aero'
import type { Wing } from './fleet'
import type { Sticks } from './arena'
import { clamp, DEG, smooth, track } from './math'
import {
  G,
  SEA_LEVEL,
  wingDerivatives,
  wingForces,
  idleDrag,
  parasiteDrag,
  tailWash,
  type WingDerivatives,
  type WingLoads,
} from './wing-model'

export function airData(d: Dynamics) {
  const v = d.bodyAir
  const speed = (d.airspeed = v.length())
  d.alpha = v.y * v.y + v.z * v.z < 0.01 ? 0 : Math.atan2(-v.y, -v.z)
  d.beta = speed < 0.1 ? 0 : Math.asin(clamp(v.x / speed, -1, 1))
  return speed
}

export function wingLoads(d: Dynamics, f: Wing, dt: number, a: WingDerivatives, extraDrag = 0, travel = 1) {
  return wingForces(
    f,
    {
      speed: d.airspeed,
      alpha: d.alpha,
      beta: d.beta,
      p: -d.omega.z,
      q: d.omega.x,
      r: -d.omega.y,
      rho: d.rho,
      clearance: d.clearance,
      thrust: d.thrust,
      flap: d.flap,
      extraDrag,
      gear: d.gear,
      windDelta: d.wingWind,
      previous: d.wingLoads,
      dt,
      elevator: d.surfaces.x * travel,
      rudder: d.surfaces.y * travel,
      aileron: d.surfaces.z * travel,
    },
    a,
  )
}

export function saveLoads(d: Dynamics, wing: WingLoads) {
  d.wingLoads = wing
  d.alphaDot = wing.alphaDot
  d.betaDot = wing.betaDot
  d.downwash = wing.downwash
  d.separation = wing.separation
}

// The stability system drives the same finite servos as manual flight.
// Resolve the air-relative flight path, so an updraft carries a glider up.
function surfaces(d: Dynamics, f: Wing, s: Sticks, dt: number, a: WingDerivatives, extra: number) {
  const speed = d.airspeed
  const pressure = (d.rho * speed ** 2) / (SEA_LEVEL * f.cruise ** 2)
  let elevator = s.pitch,
    aileron = s.roll,
    rudder = s.yaw
  if (s.assist) {
    const qs = 0.5 * d.rho * f.area * (d.bodyAir.y ** 2 + d.bodyAir.z ** 2)
    const weight = d.mass * G
    const clBase = f.cl0 + a.CLdf * d.flap
    const stall = Math.sqrt((2 * weight) / (d.rho * f.area * (clBase + f.slope * f.stall * DEG)))
    const bank = Math.max(0.52, Math.cos(d.roll))
    const v = Math.max(4, speed)
    const rate = clamp(f.cruise / v, 0.55, 2.6)
    const maxBank = f.sailplane ? 48 : f.engine === 'jet' ? 62 : 56
    aileron = 1.85 * (s.roll * maxBank * DEG - d.roll) + 0.14 * rate * d.omega.z
    if (!d.onGround) rudder += 0.35 * rate * (d.omega.y + (G * Math.sin(d.roll)) / v) + 0.9 * d.beta
    const rotate = d.running ? smooth(0.68, 0.93, s.throttle) : 0
    if (d.onGround) {
      const pull = clamp(rotate + s.pitch, 0, 1.25)
      const ramp = smooth(1.04, 1.45, -d.bodyAir.z / stall)
      elevator = s.brake ? 0 : ramp * pull * 0.72 - 2.6 * d.pitch - 0.44 * d.omega.x
    } else {
      const clean = parasiteDrag(f, d.flap, d.gear) + extra
      const safe = ((f.sailplane ? 1.28 : 1.5) * stall) / Math.sqrt(bank)
      const glide = clamp(2 * Math.sqrt(a.k * clean) - d.thrust / weight, 0, 0.18)
      const flare = d.gear * smooth(0.4, 2.8, 3.5 - d.clearance)
      const climb = rotate * 0.115 * (1 - smooth(3, 14, d.clearance))
      const best = Math.sqrt((2 * weight) / (d.rho * f.area * bank * Math.sqrt(clean / a.k)))
      const surplus = f.sailplane ? clamp(0.18 * (v / best - 1), -0.08, 0.12) * smooth(0, 0.035, glide) : 0
      const path = s.pitch * 22 * DEG + (1 - Math.abs(s.pitch)) * (climb + surplus - glide * (1 - 0.8 * flare))
      const airflow = d.bodyAir
      const vertical =
        (airflow.y * Math.cos(d.roll) - airflow.x * Math.sin(d.roll)) * Math.cos(d.pitch) -
        airflow.z * Math.sin(d.pitch)
      const gamma = Math.asin(clamp(vertical / v, -1, 1))
      const deficit = Math.min(0, v / safe - 1)
      const load = clamp((Math.cos(gamma) + (2 * (path + 0.38 * deficit - gamma) * v) / G) / bank, -1.5, 4.8)
      const q = ((load - Math.cos(gamma) * bank) * G) / v
      const qhat = (q * a.chord) / (2 * v)
      const bias = -(a.Cmdf * d.flap + a.Cmq * qhat + a.Cmbias)
      const cl0 = clBase + (a.CLde * bias) / a.Cmde + a.CLq * qhat
      const slope = f.slope - (a.CLde * a.Cmalpha) / a.Cmde
      const target = clamp(
        (weight * load - qs * cl0) / Math.max(1, qs * slope + d.thrust),
        -0.73 * f.stall * DEG,
        (0.67 + 0.16 * Math.max(0, s.pitch)) * f.stall * DEG,
      )
      const wash = tailWash(f, d.thrust)
      const feed = ((bias - a.Cmalpha * Math.sin(target)) * qs) / (a.Cmde * Math.max(0.01, qs + wash))
      elevator = feed + 1.3 * (target - d.alpha) + 0.17 * rate * (q - d.omega.x)
    }
  }
  const max = 1 / (1 + 0.27 * Math.max(0, pressure - 1))
  const pitchMax = f.engine === 'jet' ? 1 / Math.max(1, pressure) : max
  const fast = f.id === 'pattern' || f.engine !== 'prop'
  d.surfaces.x = track(d.surfaces.x, clamp(elevator, -pitchMax, pitchMax), dt, fast ? 0.05 : 0.062)
  d.surfaces.y = track(d.surfaces.y, clamp(rudder, -max, max), dt, fast ? 0.065 : 0.077)
  d.surfaces.z = track(d.surfaces.z, clamp(aileron, -max, max), dt, fast ? 0.047 : 0.052)
}

export function flyWing(d: Dynamics, f: Wing, s: Sticks, dt: number) {
  airData(d)
  const profile = wingDerivatives(f)
  const drag = idleDrag(f, d.running, d.rotor)
  surfaces(d, f, s, dt, profile, drag)
  const loads = wingLoads(d, f, dt, profile, drag)
  saveLoads(d, loads)
  d.force.set(loads.forceX, loads.forceY, loads.forceZ - d.thrust)
  d.torque.set(loads.pitchMoment, -loads.yawMoment, -loads.rollMoment)
  if (f.engine === 'prop') d.torque.z += d.thrust * 0.004
  if (d.onGround) {
    const load = Math.max(0, d.mass * G - d.force.y * Math.cos(d.pitch) + d.force.z * Math.sin(d.pitch))
    d.torque.y *= 1 - 0.98 * smooth(0, 0.4 * d.mass * G, load)
    d.torque.x -= (f.sailplane ? 0.012 : 0.045) * f.length * load
    if (d.pitch <= 0) d.torque.x = Math.max(0, d.torque.x)
  }
}
