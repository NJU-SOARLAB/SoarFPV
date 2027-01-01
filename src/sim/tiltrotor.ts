import { type Dynamics, polar, G, SEA_LEVEL } from './aero'
import type { Wing } from './fleet'
import type { Sticks } from './arena'
import { DEG, clamp, mix, smooth, track } from './math'
import { airData, saveLoads, wingLoads } from './wing-flight'
import { wingDerivatives } from './wing-model'

const fractionFront = 0.727
const tailArm = 0.36,
  foreArm = (tailArm * (1 - fractionFront)) / fractionFront,
  lateralArm = 0.282
const propSpeed = 25.7
const advance = (axialSpeed: number) => clamp(1 - axialSpeed / propSpeed, 0.07, 1)
const trimLimit = 0.15

// The wing can take over while the aircraft is still accelerating. Estimate
// its eventual incidence from thrust = drag on the attached branch of the
// polar. With too little power the estimate stops at the trim limit. The
// actual aircraft can still descend, stall or run out of power.
function cruiseTrim(f: Wing, flap: number, lift: number, pressureScale: number, thrust: number) {
  const cl0 = f.cl0 + 0.37 * flap
  let low = Math.sqrt(lift / (pressureScale * (cl0 + f.slope * trimLimit))),
    high = propSpeed
  // Reserve energy for airspeed recovery instead of chasing gusts when
  // the two tractors cannot sustain level flight at the trim limit.
  const required = pressureScale * low ** 2 * polar(f, trimLimit, flap).cd
  const margin = smooth(0.75, 1.05, (thrust * advance(low)) / required)
  for (let i = 0; i < 8; i++) {
    const speed = (low + high) * 0.5
    const q = pressureScale * speed ** 2
    const alpha = (lift / q - cl0) / f.slope
    if (thrust * advance(speed) > q * polar(f, alpha, flap).cd) low = speed
    else high = speed
  }
  return { target: clamp((lift / (pressureScale * low ** 2) - cl0) / f.slope, -0.05, trimLimit), margin }
}

// Two counter-rotating tilting tractors and an aft lift rotor. Angles run
// from vertical to horizontal. Forces always integrate on the same rigid
// body, including while the wing and three rotors share the load.
export function tiltrotor(d: Dynamics, f: Wing, s: Sticks, dt: number) {
  const v = d.bodyAir,
    om = d.omega
  const forward = Math.max(0, -v.z),
    speed = airData(d)
  const halfPi = Math.PI / 2
  if (d.running && s.cruise !== undefined && (!s.cruise || d.clearance - f.clearance >= 2.1)) d.cruise = s.cruise
  if (d.onGround) d.cruise = false

  // Rate hands off all lift to the wing at 13 m/s equivalent airspeed.
  // Once fully converted, loss of airspeed does not restart the lift rotor.
  const rho = d.rho / SEA_LEVEL
  const handoverSpeed = s.assist ? forward : forward * Math.sqrt(rho)
  const allowed = d.nacelle === 1 ? 1 : mix(0.46, 1, smooth(6.5, 13, handoverSpeed))
  const demand = d.cruise ? allowed : 0
  const motion = clamp(demand - d.nacelle, -dt * 0.42, dt * 0.31)
  d.nacelle = clamp(d.nacelle + motion)
  const changing = d.nacelle > 0 && d.nacelle < 1
  const tilt = halfPi * d.nacelle,
    c = Math.cos(tilt),
    sn = Math.sin(tilt)
  const fixed = d.nacelle === 1 ? 1 : smooth(0.38, 1, d.nacelle) * smooth(3, 12, handoverSpeed)
  const wingControl = smooth(0.28, 0.94, d.nacelle)
  const frontLimit = f.thrust * fractionFront * rho * (1 - 0.075 * (1 - d.energy))
  const rearLimit = f.thrust * (1 - fractionFront) * rho
  const pressureScale = 0.5 * d.rho * f.area
  const q = pressureScale * (v.y * v.y + v.z * v.z)
  const chord = f.area / f.span
  // In hover the exposed rotor discs already supply the extra axial
  // resistance. Hand over to the free-stream wing as the shafts rotate.
  const section = polar(f, d.alpha, d.flap)
  const coeff = fixed > 0 ? wingDerivatives(f) : undefined
  const prior = coeff && wingLoads(d, f, dt, coeff, 0, s.assist ? wingControl : 1)
  const separation = mix(section.separation, prior?.separation ?? 0, fixed)
  const cl = section.cl
  const cd = section.cd - 0.1 * Math.max(0, -Math.cos(d.alpha)) * section.separation
  const lift = q * cl,
    drag = q * cd
  const a = d.alpha
  // Fore-aft rotor drag peaks with vertical shafts and opposes airflow.
  const rotorDrag = -0.5 * d.rho * f.drag[2] * v.z * Math.abs(v.z) * c ** 2
  const w = G * f.mass
  const span = f.span,
    rateRef = 0.5 / Math.max(5, speed)
  const p = -om.z * span * rateRef,
    r = -om.y * span * rateRef,
    h = om.x * chord * rateRef
  const bankLift = w / Math.max(0.48, Math.cos(d.roll))
  const cl0 = f.cl0 + 0.37 * d.flap
  const trim = clamp((bankLift / Math.max(1, q) - cl0) / f.slope, -0.05, trimLimit)

  let xRate = (s.rates?.[1] ?? s.pitch * f.rates[0]) * DEG
  let zRate = -(s.rates?.[0] ?? s.roll * f.rates[2]) * DEG
  const yRate = -(s.rates?.[2] ?? s.yaw * f.rates[1]) * DEG
  if (s.assist) {
    // Brake ground motion in hover and limit incidence at high airspeed.
    const brake = -d.groundZ * 0.056 - Math.atan2(rotorDrag * d.rotor, w)
    const pitchRef = d.cruise
      ? trim * smooth(9, 15, forward)
      : clamp(brake * (1 - Math.abs(s.pitch)), -0.28, mix(0.31, 0.04, smooth(5, 16, forward)))
    const rollRef = clamp(-d.groundX * 0.062, -0.23, 0.23) * (1 - Math.abs(s.roll))
    xRate = clamp((s.pitch * 0.44 + pitchRef - d.pitch) * 4.2, -2.3, 2.3)
    zRate = clamp((d.roll - rollRef - s.roll * 0.56) * 4.7, -2.8, 2.8)
  } else if (changing) {
    // A bounded pitch trim only during conversion. The pilot can override
    // it, and both endpoints use pure body rates with no horizon reference.
    let incidence = trim * smooth(0.24, 0.74, d.nacelle)
    if (d.cruise) {
      const { target, margin } = cruiseTrim(f, d.flap, bankLift, pressureScale, frontLimit * s.throttle ** 2)
      incidence = mix(trim, target, 0.6 * smooth(0.67, 0.96, d.nacelle)) * smooth(0.42, 0.95, d.nacelle)
      // Pitch minus AoA is the air-relative path angle. Comparing it to
      // the climb angle captures vertical gusts and banked sideslip.
      const inflow = clamp(d.pitch - d.alpha - Math.atan2(d.vertical, forward), -0.03, 0.09)
      incidence = Math.min(trimLimit, incidence + 0.8 * margin * inflow * smooth(0.46, 0.8, d.nacelle))
    }
    xRate += clamp((incidence - d.pitch) * 5, -0.65, 0.65) * (1 - smooth(0, 20 * DEG, Math.abs(xRate)))
  }

  const [ix, iy, iz] = f.inertia
  const mx = clamp(((xRate - om.x) * ix) / 0.098, -1.14, 1.14)
  const mz = clamp(((zRate - om.z) * iz) / 0.092, -1.52, 1.52)
  const my = clamp(((yRate - om.y) * iy) / 0.13, -0.87, 0.87)

  // Rate allocates the requested moments after subtracting the passive
  // wing moments. The surfaces carry q / 16 of the demand up to q = 16 N
  // (dynamic pressure times wing area). Rotors supply the remainder.
  const hoverX = chord * q * (-4.9 * h - f.stability * Math.sin(a))
  const hoverZ = -span * q * (-f.dihedral * d.beta - 0.38 * p + 0.17 * r)
  const hoverY = -span * q * (0.037 * d.beta - 0.093 * r - 0.012 * d.surfaces.z)
  const control = (1 - 0.65 * separation) * (s.assist ? wingControl : 1)
  // Subtract only the direct derivative of each servo. Retain the other
  // surfaces' actual adverse yaw and roll in the allocator's feedback.
  const baseX = mix(hoverX, (prior?.pitchMoment ?? 0) - chord * q * control * 0.34 * d.surfaces.x, fixed)
  const baseZ = mix(hoverZ, -(prior?.rollMoment ?? 0) + span * q * control * 0.133 * d.surfaces.z, fixed)
  const baseY = mix(hoverY, -(prior?.yawMoment ?? 0) + span * q * control * 0.076 * d.surfaces.y, fixed)
  const fullAuthority = 16
  const rotorShare = Math.max(0, 1 - q / fullAuthority)
  const pressure = Math.max(q, fullAuthority) * control
  const trimElevator = coeff
    ? -(coeff.Cmbias + coeff.Cmalpha * Math.sin(trim) + coeff.Cmdf * d.flap) / coeff.Cmde
    : 0
  const elev = s.assist
    ? (trim + s.pitch * 0.43 - d.pitch) * 2.2 - 0.38 * om.x - 0.088 * d.vertical + fixed * trimElevator
    : (mx - baseX) / (chord * pressure * 0.34)
  const ail = s.assist ? (s.roll * 0.94 - d.roll) * 1.86 + 0.29 * om.z : -(mz - baseZ) / (span * pressure * 0.133)
  const yaw = s.assist
    ? s.yaw + 0.47 * (om.y + (Math.sin(d.roll) * G) / Math.max(speed, 7)) + 0.91 * d.beta
    : -(my - baseY) / (span * pressure * 0.076)
  d.surfaces.x = track(d.surfaces.x, clamp(elev, -1, 1), dt, 0.064)
  d.surfaces.z = track(d.surfaces.z, clamp(ail, -1, 1), dt, 0.058)
  d.surfaces.y = track(d.surfaces.y, clamp(yaw, -1, 1), dt, 0.072)
  // Evaluate the actual servo positions from the same prior flow state.
  // Only this evaluation advances the wing's history.
  const wing = coeff && wingLoads(d, f, dt, coeff, 0, s.assist ? wingControl : 1)
  if (wing) saveLoads(d, wing)
  else {
    d.wingLoads = undefined
    d.alphaDot = d.betaDot = d.downwash = 0
  }
  d.separation = mix(section.separation, wing?.separation ?? 0, fixed)
  const liftY = mix(lift * Math.cos(a) + drag * Math.sin(a), wing?.forceY ?? 0, fixed)
  const liftZ = mix(-lift * Math.sin(a) + drag * Math.cos(a), wing?.forceZ ?? 0, fixed)
  const momentX = mix(hoverX + chord * q * control * 0.34 * d.surfaces.x, wing?.pitchMoment ?? 0, fixed)
  const momentZ = mix(hoverZ - span * q * control * 0.133 * d.surfaces.z, -(wing?.rollMoment ?? 0), fixed)
  const momentY = mix(hoverY - span * q * control * 0.076 * d.surfaces.y, -(wing?.yawMoment ?? 0), fixed)

  // During conversion damp sink while exchanging wing and rotor lift.
  // Below 32% throttle taper the conversion power so the pilot can cut it.
  const available = s.assist ? 1 : smooth(0, 0.32, s.throttle)
  let rotorDemand: number
  if (!s.assist && d.nacelle === 0) {
    // Mid-stick commands level hover thrust, allowing for residual wing
    // lift at zero incidence. Actual AoA, attitude and drift are still free.
    const balance = Math.max(0, w - pressureScale * forward ** 2 * cl0)
    rotorDemand =
      s.throttle < 0.5 ? s.throttle * 2 * balance : mix(balance, frontLimit / fractionFront, s.throttle * 2 - 1)
  } else {
    const normal = clamp(Math.cos(d.pitch) * Math.cos(d.roll), 0.53, 1)
    const climb = (s.throttle - 0.5) * 10 * (s.assist ? 1 : d.cruise ? 0 : 1 - smooth(0, 0.45, d.nacelle))
    const accel = clamp((climb - d.vertical) * 3.25, -8.7, 7.8)
    rotorDemand =
      d.onGround && s.throttle <= 0.5 ? 0 : Math.max(0, (w + f.mass * accel) / normal - liftY) * available
  }
  const pitchMoment = s.assist ? mx : (mx - baseX) * rotorShare
  const rollMoment = s.assist ? mz * (1 - wingControl) : (mz - baseZ) * rotorShare
  const pitchCorrection = clamp(pitchMoment / (tailArm + foreArm), -rearLimit * 0.85, frontLimit * 0.35)
  const rollCorrection = rollMoment / (lateralArm * Math.max(0.38, c))
  const hoverFront = Math.max(0, rotorDemand * fractionFront + pitchCorrection) / Math.max(0.31, c)
  const frontMax = frontLimit * advance(forward * sn)
  const cruisePower = frontMax * s.throttle ** 2
  let sustained = 0
  if (d.cruise && changing) {
    // Bring up forward power only once the shafts have tipped far enough.
    sustained = s.assist
      ? frontMax * 0.3 * smooth(0, 0.3, d.nacelle)
      : frontMax * available * mix(0.94, 0.36, smooth(13, 17, handoverSpeed)) * smooth(0.44, 0.69, d.nacelle)
  }
  const front = Math.min(frontMax, Math.max(mix(hoverFront, cruisePower, fixed), sustained))
  let tailTarget = Math.max(0, rotorDemand * (1 - fractionFront) - pitchCorrection) * (1 - fixed)
  if (!s.assist) {
    // Match the tail to the *available* front vertical thrust one motor
    // time constant ahead. The shafts keep moving while the motors spool.
    const future = clamp(tilt + (dt > 0 ? (halfPi * motion * f.spool) / dt : 0), 0, halfPi)
    const airspeed = forward + ((front * sn - liftZ) * f.spool) / f.mass
    const vertical = (front * Math.cos(future) * advance(airspeed * Math.sin(future))) / advance(forward * sn)
    tailTarget = (vertical * foreArm - pitchMoment) / tailArm
  }
  const motor = (i: number, thrust: number, limit: number) => {
    const target =
      d.running && !(i === 2 && d.cruise && d.nacelle === 1)
        ? Math.sqrt(clamp(thrust / Math.max(0.1, limit), 0.006, 1))
        : 0
    d.motors[i] = track(d.motors[i], target, dt, f.spool)
    return d.motors[i] ** 2 * limit
  }
  const left = motor(0, (front - rollCorrection) * 0.5, frontMax * 0.5)
  const right = motor(1, (front + rollCorrection) * 0.5, frontMax * 0.5)
  const rear = motor(2, tailTarget, rearLimit)
  d.motors[3] = 0
  const tractors = left + right
  const vertical = tractors * c + rear
  d.rotor = (d.motors[0] + d.motors[1]) * 0.5
  d.thrust = tractors + rear
  d.power =
    (d.running ? 7.2 : 0) + f.power * (0.32 * (d.motors[0] ** 3 + d.motors[1] ** 3) + 0.275 * d.motors[2] ** 3)
  const side = mix(-0.5 * d.rho * f.area * speed * v.x * 0.37, wing?.forceX ?? 0, fixed)
  d.force.set(side, liftY + vertical, liftZ - tractors * sn + rotorDrag * d.rotor)
  const forwardWash = smooth(0, 0.26, d.rotor) * (1 - fixed)
  const rotorX = tractors * c * foreArm - rear * tailArm
  const rotorZ = (right - left) * c * lateralArm
  const damp = 1 / (1 + ((1 - fixed) * dt * q * span * span * 0.19) / (iz * Math.max(5, speed)))
  if (s.assist) {
    // Assist retains the ideal differential mixer under prop wash.
    d.torque.set(
      momentX + forwardWash * mix(rotorX, mx, Math.max(wingControl, 1 - c)),
      momentY + forwardWash * my,
      (momentZ + forwardWash * mix(rotorZ, mz, wingControl)) * damp,
    )
  } else {
    // Differential tilt is limited by the available tractor thrust.
    const yawLimit = tractors * lateralArm * c * 0.26
    const rotorY = clamp((my - baseY) * rotorShare, -yawLimit, yawLimit)
    d.torque.set(momentX + rotorX, momentY + rotorY, (momentZ + rotorZ) * damp)
  }
}
