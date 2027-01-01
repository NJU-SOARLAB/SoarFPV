import { G, SEA_LEVEL, type Dynamics } from './aero'
import type { Wing } from './fleet'
import type { Sticks } from './arena'
import { clamp, DEG, mix, smooth, track } from './math'

const elevatorMoment = 0.34
const pitchDamping = 13
const tailLift = 0.126
const flapMoment = 0.042

const inducedDrag = (f: Wing) => f.induced ?? f.area / (Math.PI * f.efficiency * f.span ** 2)
const cleanDrag = (f: Wing, flap: number) => f.cd0 + 0.048 * flap
const stallAngle = (f: Wing, flap: number, separated: number) => (f.stall - 1.5 * flap - 1.5 * separated) * DEG
const separation = (stall: number, a: number) => smooth(stall - 2 * DEG, stall + 6 * DEG, Math.abs(a))

// McCormick correction to induced drag in ground effect.
function groundEffect(f: Wing, clearance: number) {
  const h = (16 * Math.max(f.clearance, clearance)) / f.span
  return 1 - 1 / (1 + h * h)
}

function wingLift(f: Wing, alpha: number, flap: number, separated: number) {
  return mix(f.cl0 + f.slope * alpha + 0.37 * flap, 0.88 * Math.sin(2 * alpha), separated)
}

function wingDrag(cd0: number, induced: number, cl: number, sin: number, separated: number) {
  return cd0 + induced * cl * cl + 1.32 * sin * sin * separated
}

// The stand holds the wing at fixed incidence with neutral surfaces and
// gear up. Iterate the same reattachment law to its steady limit.
export function jetPolar(f: Wing, alpha: number, flap = 0, clearance = Infinity) {
  let separated = 0
  for (let i = 0; i < 16; i++) {
    const next = separation(stallAngle(f, flap, separated), alpha)
    if (next === separated) break
    separated = next
  }
  const cl = wingLift(f, alpha, flap, separated)
  const cd = wingDrag(
    cleanDrag(f, flap),
    inducedDrag(f) * groundEffect(f, clearance),
    cl,
    Math.sin(alpha),
    separated,
  )
  return { cl, cd, separation: separated }
}

function surfaces(
  d: Dynamics,
  f: Wing,
  s: Sticks,
  dt: number,
  qs: number,
  speed: number,
  k: number,
  cd0: number,
  trim: number,
) {
  let elevator = s.pitch,
    aileron = s.roll,
    rudder = s.yaw
  if (s.assist) {
    const weight = d.mass * G
    const clBase = f.cl0 + 0.37 * d.flap
    const stall = Math.sqrt((2 * weight) / (d.rho * f.area * (clBase + f.slope * f.stall * DEG)))
    const bank = Math.max(0.52, Math.cos(d.roll))
    const v = Math.max(6, speed)
    const rate = clamp(f.cruise / v, 0.55, 2.6)
    const bankTarget = s.roll * 62 * DEG
    aileron = 1.85 * (bankTarget - d.roll) + 0.14 * rate * d.omega.z
    if (!d.onGround) rudder += 0.35 * rate * (d.omega.y + (G * Math.sin(d.roll)) / v) + 0.9 * d.beta
    // Lift the nose gradually as the wing starts carrying weight.
    const rotate = d.running ? smooth(0.68, 0.93, s.throttle) : 0
    if (d.onGround) {
      const pull = clamp(rotate + s.pitch, 0, 1.25)
      const ramp = smooth(1.04, 1.45, -d.bodyAir.z / stall)
      elevator = s.brake ? 0 : ramp * pull * 0.72 - 2.6 * d.pitch - 0.44 * d.omega.x
    } else {
      // Command a flight path via normal acceleration. At idle let the
      // airframe descend near its best glide speed instead of holding height.
      const safe = (1.5 * stall) / Math.sqrt(bank)
      const glide = clamp(2 * Math.sqrt(k * cd0) - d.thrust / weight, 0, 0.16)
      const fade = 1 - Math.abs(s.pitch)
      const flare = d.gear * smooth(0.4, 2.8, 3.5 - d.clearance)
      const climb = rotate * 0.115 * (1 - smooth(3, 14, d.clearance))
      const path = s.pitch * 22 * DEG + fade * (climb - glide * (1 - 0.8 * flare))
      const gamma = Math.asin(clamp(d.vertical / v, -1, 1))
      const deficit = Math.min(0, v / safe - 1)
      const load = clamp((Math.cos(gamma) + (2 * (path + 0.38 * deficit - gamma) * v) / G) / bank, -1.5, 4.8)
      // Solve the trimmed lift and pitching moment together. Elevator
      // up adds a nose-up moment but also a downforce at the tail.
      const q = ((load - Math.cos(gamma) * bank) * G) / v
      const bias = flapMoment * d.flap + (pitchDamping * q * f.area) / (2 * v * f.span) - f.stability * trim
      const cl0 = clBase - (tailLift * bias) / elevatorMoment
      const slope = f.slope - (tailLift * f.stability) / elevatorMoment
      const target = clamp(
        (weight * load - qs * cl0) / Math.max(1, qs * slope + d.thrust),
        -0.73 * f.stall * DEG,
        (0.67 + 0.16 * Math.max(0, s.pitch)) * f.stall * DEG,
      )
      const feed = (f.stability * target + bias) / elevatorMoment
      elevator = feed + 1.3 * (target - d.alpha) + 0.17 * rate * (q - d.omega.x)
    }
  }
  // Hinge loads reduce maximum throw on a fast pass. The linkage and
  // servo limit how quickly a commanded reversal can actually happen.
  const pressure = qs / (0.5 * SEA_LEVEL * f.area * f.cruise ** 2)
  const max = 1 / (1 + 0.27 * Math.max(0, pressure - 1))
  const pitchMax = 1 / Math.max(1, pressure)
  d.surfaces.x = track(d.surfaces.x, clamp(elevator, -pitchMax, pitchMax), dt, 0.05)
  d.surfaces.y = track(d.surfaces.y, clamp(rudder, -max, max), dt, 0.065)
  d.surfaces.z = track(d.surfaces.z, clamp(aileron, -max, max), dt, 0.047)
}

export function jetWing(d: Dynamics, f: Wing, s: Sticks, dt: number) {
  const v = d.bodyAir,
    w = d.omega,
    speed = v.length()
  const longitudinalSq = v.y * v.y + v.z * v.z
  const a = (d.alpha = longitudinalSq < 0.01 ? 0 : Math.atan2(-v.y, -v.z))
  d.beta = speed < 0.1 ? 0 : Math.asin(clamp(v.x / speed, -1, 1))
  const ref = Math.max(4, speed)
  const chord = f.area / f.span
  const qs = 0.5 * d.rho * f.area * longitudinalSq
  const k = inducedDrag(f)
  const cd0 = cleanDrag(f, d.flap) + 0.017 * d.gear + (d.running ? 0 : 0.004)
  const trim = ((2 * f.mass * G) / (SEA_LEVEL * f.area * f.cruise ** 2) - f.cl0) / f.slope
  surfaces(d, f, s, dt, qs, speed, k, cd0, trim)

  // Separation builds and recovers over several chord lengths. Residual
  // separation delays reattachment as the nose drops through the stall.
  const stall = stallAngle(f, d.flap, d.separation)
  const target = separation(stall, a)
  d.separation = track(d.separation, target, dt, ((target > d.separation ? 3 : 7) * chord) / ref)
  const ctrl = 1 - 0.72 * d.separation
  const elevator = d.surfaces.x * ctrl,
    rudder = d.surfaces.y * ctrl,
    aileron = d.surfaces.z * ctrl
  const side = -0.5 * d.rho * f.area * v.x * (0.55 * Math.abs(v.x) + 0.48 * speed) - qs * 0.105 * rudder
  d.force.set(side, 0, -d.thrust)
  d.torque.setScalar(0)
  // Integrate each half wing at quarter span. Omega cross r changes its
  // local airspeed and incidence, so the two wings can stall independently.
  const induced = k * groundEffect(f, d.clearance)
  const cd = cd0 + 0.018 * (elevator ** 2 + aileron ** 2 + rudder ** 2)
  const differential = (f.rates[2] * DEG * f.span * f.slope) / (4 * f.cruise)
  for (let sign = -1; sign <= 1; sign += 2) {
    const x = (sign * f.span) / 4
    const u = -v.z + w.y * x
    const down = -v.y - w.z * x
    const alpha = Math.atan2(down, u)
    const local = separation(stall, alpha)
    const separated = clamp(
      local + d.separation - target,
      smooth(stall + 3 * DEG, stall + 10 * DEG, Math.abs(alpha)),
      1,
    )
    const sin = Math.sin(alpha),
      cos = Math.cos(alpha)
    const cl = wingLift(f, alpha, d.flap, separated) - sign * differential * aileron - tailLift * elevator
    const q = 0.25 * d.rho * f.area * (u * u + down * down)
    const lift = q * cl,
      drag = q * wingDrag(cd, induced, cl, sin, separated)
    const y = lift * cos + drag * sin,
      z = -lift * sin + drag * cos
    d.force.y += y
    d.force.z += z
    d.torque.y -= x * z
    d.torque.z += x * y
  }
  const q = (w.x * chord) / (2 * ref)
  const r = (-w.y * f.span) / (2 * ref)
  const p = (-w.z * f.span) / (2 * ref)
  const pitch =
    f.stability * (trim - Math.sin(a)) - pitchDamping * q + elevatorMoment * elevator - flapMoment * d.flap
  const yaw = 0.135 * d.beta - 0.23 * r + 0.05 * rudder - 0.0035 * aileron
  const roll = -f.dihedral * d.beta - 0.055 * p
  d.torque.x = qs * chord * pitch
  d.torque.y -= qs * f.span * yaw
  d.torque.z -= qs * f.span * roll
  if (d.onGround) {
    const noseLoad = Math.max(0, d.mass * G - d.force.y * Math.cos(d.pitch) + d.force.z * Math.sin(d.pitch))
    // Wheel contact resists weathercocking until the gear unloads.
    d.torque.y *= 1 - 0.98 * smooth(0, 0.4 * d.mass * G, noseLoad)
    d.torque.x -= 0.045 * f.length * noseLoad
    if (d.pitch <= 0) d.torque.x = Math.max(0, d.torque.x)
  }
}
