import { type Dynamics, polar, G, SEA_LEVEL } from './aero'
import type { Wing } from './fleet'
import type { Sticks } from './arena'
import { DEG, clamp, mix, smooth, track } from './math'

// Two counter-rotating tilting tractors and an aft lift rotor. Angles run
// from vertical to horizontal. Forces always integrate on the same rigid
// body, including while the wing and three rotors share the load.
export function tiltrotor(d: Dynamics, f: Wing, s: Sticks, dt: number) {
  const v = d.bodyAir,
    om = d.omega
  const forward = Math.max(0, -v.z),
    speed = v.length()
  const halfPi = Math.PI / 2
  if (!d.running && d.onGround) d.cruise = false
  if (d.running && s.cruise !== undefined && (!s.cruise || d.clearance > 2.1)) d.cruise = s.cruise
  if (d.onGround) d.cruise = false
  const allowed = d.nacelle >= 0.999 ? 1 : mix(0.46, 1, smooth(6.5, 13, forward))
  const demand = d.cruise ? allowed : 0
  d.nacelle = clamp(d.nacelle + clamp(demand - d.nacelle, -dt * 0.42, dt * 0.31))
  const tilt = halfPi * d.nacelle,
    c = Math.cos(tilt),
    sn = Math.sin(tilt)
  const fixed = smooth(0.38, 1, d.nacelle) * smooth(3, 12, forward)
  const wingControl = smooth(0.28, 0.94, d.nacelle)
  const rho = d.rho / SEA_LEVEL
  const q = 0.5 * d.rho * (v.y * v.y + v.z * v.z) * f.area
  const chord = f.area / f.span
  d.alpha = speed < 0.12 ? 0 : Math.atan2(-v.y, -v.z)
  d.beta = speed < 0.12 ? 0 : Math.asin(clamp(v.x / speed, -1, 1))
  const { cl, cd, separation } = polar(f, d.alpha, d.flap)
  d.separation = separation
  const lift = q * cl,
    drag = q * cd
  const a = d.alpha
  const liftY = lift * Math.cos(a) + drag * Math.sin(a)
  const liftZ = -lift * Math.sin(a) + drag * Math.cos(a)
  const normal = clamp(Math.cos(d.pitch) * Math.cos(d.roll), 0.53, 1)
  const w = G * f.mass
  const span = f.span,
    rateRef = 0.5 / Math.max(5, speed)
  const p = -om.z * span * rateRef,
    r = -om.y * span * rateRef,
    h = om.x * chord * rateRef
  // Servo demand in cruise accounts for the lift needed in a bank. Small
  // pitching stiffness and rate damping make raw manual flight distinct.
  const trim = clamp(
    (w / (Math.max(1, q) * Math.max(0.48, Math.cos(d.roll))) - f.cl0 - 0.37 * d.flap) / f.slope,
    -0.05,
    0.15,
  )
  const forwardPitch = trim + s.pitch * 0.43
  const elev = s.assist ? clamp((forwardPitch - d.pitch) * 2.2 - 0.38 * om.x - 0.088 * d.vertical, -1, 1) : s.pitch
  const ail = s.assist ? clamp((s.roll * 0.94 - d.roll) * 1.86 + 0.29 * om.z, -1, 1) : s.roll
  const yaw = s.yaw + (s.assist ? 0.47 * (om.y + (Math.sin(d.roll) * G) / Math.max(speed, 7)) + 0.91 * d.beta : 0)
  d.surfaces.x = track(d.surfaces.x, elev, dt, 0.064)
  d.surfaces.z = track(d.surfaces.z, ail, dt, 0.058)
  d.surfaces.y = track(d.surfaces.y, clamp(yaw, -1, 1), dt, 0.072)
  const control = (1 - 0.65 * separation) * wingControl
  const momentX = chord * q * (-4.9 * h + control * 0.34 * d.surfaces.x - f.stability * Math.sin(a))
  const momentZ = -span * q * (-0.054 * d.beta - 0.38 * p + 0.17 * r + control * 0.133 * d.surfaces.z)
  const momentY = -span * q * (0.037 * d.beta - 0.093 * r - 0.012 * d.surfaces.z + control * 0.076 * d.surfaces.y)
  // When reversing the transition the pitch controller brakes translational
  // motion. At high airspeed keep the incidence small to avoid ballooning.
  const pitchRef = d.cruise
    ? trim * smooth(9, 15, forward)
    : clamp(-d.groundZ * 0.056 * (1 - Math.abs(s.pitch)), -0.28, mix(0.31, 0.04, smooth(5, 16, forward)))
  const rollRef = clamp(-d.groundX * 0.062, -0.23, 0.23) * (1 - Math.abs(s.roll))
  const xRate = s.assist ? clamp((s.pitch * 0.44 + pitchRef - d.pitch) * 4.2, -2.3, 2.3) : s.pitch * DEG * f.rates[0]
  const zRate = s.assist ? clamp((d.roll - rollRef - s.roll * 0.56) * 4.7, -2.8, 2.8) : -s.roll * DEG * f.rates[2]
  const yRate = -s.yaw * DEG * f.rates[1]
  const [ix, iy, iz] = f.inertia
  const mx = clamp(((xRate - om.x) * ix) / 0.098, -1.14, 1.14)
  const mz = clamp(((zRate - om.z) * iz) / 0.092, -1.52, 1.52)
  const my = clamp(((yRate - om.y) * iy) / 0.13, -0.87, 0.87)
  const climb = (s.throttle - 0.5) * 10
  const accel = clamp((climb - d.vertical) * 3.25, -8.7, 7.8)
  const normalDemand = d.onGround && s.throttle <= 0.5 ? 0 : Math.max(0, (w + f.mass * accel) / normal - liftY)
  const fractionFront = 0.727
  const tailArm = 0.36,
    foreArm = (tailArm * (1 - fractionFront)) / fractionFront
  const frontLimit = f.thrust * fractionFront * rho * (1 - 0.075 * (1 - d.energy))
  const rearLimit = f.thrust * (1 - fractionFront) * rho
  const assisted = d.cruise || s.assist || d.nacelle > 0.02
  const rotorDemand = assisted ? normalDemand : f.thrust * rho * (0.06 + 0.94 * s.throttle) ** 2
  const pitchCorrection = clamp(mx / (tailArm + foreArm), -rearLimit * 0.85, frontLimit * 0.35)
  const hoverFront = Math.max(0, rotorDemand * fractionFront + pitchCorrection) / Math.max(0.31, c)
  const hoverRear = Math.max(0, rotorDemand * (1 - fractionFront) - pitchCorrection)
  const advance = clamp(1 - (forward * sn) / 25.7, 0.07, 1)
  const cruisePower = frontLimit * advance * s.throttle ** 2
  const sustained = d.cruise && d.nacelle < 0.995 ? frontLimit * advance * 0.3 * smooth(0, 0.3, d.nacelle) : 0
  const front = Math.max(mix(hoverFront, cruisePower, fixed), sustained)
  const rollCorrection = (mz / (0.282 * Math.max(0.38, c))) * (1 - wingControl)
  const motor = (i: number, thrust: number, limit: number) => {
    const target =
      d.running && !(i === 2 && d.cruise && d.nacelle > 0.997)
        ? Math.sqrt(clamp(thrust / Math.max(0.1, limit), 0.006, 1))
        : 0
    d.motors[i] = track(d.motors[i], target, dt, f.spool)
    return d.motors[i] ** 2 * limit
  }
  const left = motor(0, (front - rollCorrection) * 0.5, frontLimit * advance * 0.5)
  const right = motor(1, (front + rollCorrection) * 0.5, frontLimit * advance * 0.5)
  const tailTarget = hoverRear * (1 - fixed)
  const rear = motor(2, tailTarget, rearLimit)

  d.motors[3] = 0
  const tractors = left + right
  const vertical = tractors * c + rear
  d.rotor = (d.motors[0] + d.motors[1]) * 0.5
  d.thrust = tractors + rear
  d.power =
    (d.running ? 7.2 : 0) + f.power * (0.32 * (d.motors[0] ** 3 + d.motors[1] ** 3) + 0.275 * d.motors[2] ** 3)
  const side = -0.5 * d.rho * f.area * speed * v.x * 0.37
  d.force.set(side, liftY + vertical, liftZ - tractors * sn)
  const forwardWash = smooth(0, 0.26, d.rotor) * (1 - fixed)
  // The ideal symmetric mixer trims the mean vertical moment. What remains
  // is the differential thrust, tilt differential and the wing moments.
  const rotorX = tractors * c * foreArm - rear * tailArm
  const rotorZ = (right - left) * c * 0.282
  const damp = 1 / (1 + (dt * q * span * span * 0.19) / (iz * Math.max(5, speed)))
  d.torque.set(
    momentX + forwardWash * mix(rotorX, mx, Math.max(wingControl, 1 - c)),
    momentY + forwardWash * my,
    (momentZ + forwardWash * mix(rotorZ, mz, wingControl)) * damp,
  )
}
