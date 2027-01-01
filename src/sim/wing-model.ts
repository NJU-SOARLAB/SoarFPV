import type { Wing } from './fleet'
import { clamp, DEG, mix, smooth, track, wrap } from './math'

export const G = 9.80665
export const SEA_LEVEL = 1.225

// Aircraft axes are forward, right, down. Positive p, q, r mean right
// roll, nose up, nose right. Angles are radians, rates are radians/s.
export type WingHistory = {
  alpha: number
  beta: number
  alphaDot: number
  betaDot: number
  downwash: number
  leftSeparation: number
  rightSeparation: number
  leftAlpha?: number
  rightAlpha?: number
}

export type WingCondition = {
  speed: number
  alpha: number
  beta?: number
  p?: number
  q?: number
  r?: number
  alphaDot?: number
  betaDot?: number
  flap?: number
  gear?: number
  elevator?: number
  aileron?: number
  rudder?: number
  thrust?: number
  rho?: number
  clearance?: number
  extraDrag?: number
  separation?: number
  windDelta?: { x: number; y: number; z: number }
  previous?: WingHistory
  dt?: number
}

export type TrimOptions = Pick<WingCondition, 'flap' | 'gear' | 'rho' | 'thrust' | 'clearance' | 'extraDrag'> & {
  mass?: number
  load?: number
}

// Estimated at the clean design condition. q is normalized by c/2V,
// p and r by b/2V. Control derivatives are per unit servo travel.
function profile(
  Cmq: number,
  Cmde: number,
  CYbeta: number,
  Cnbeta: number,
  Cnr: number,
  Cndr: number,
  Cnp: number,
  Clr: number,
  Cldr: number,
  Cnda: number,
) {
  return { Cmq, Cmde, CYbeta, Cnbeta, Cnr, Cndr, Cnp, Clr, Cldr, Cnda }
}
const airframes = {
  trainer: profile(-10.6, 0.405, -0.58, 0.124, -0.205, 0.082, -0.031, 0.117, -0.006, -0.015),
  pattern: profile(-7.2, 0.545, -0.72, 0.145, -0.233, 0.115, -0.015, 0.071, -0.003, -0.008),
  vector: profile(-9.6, 0.385, -0.51, 0.119, -0.194, 0.066, -0.029, 0.089, -0.007, -0.009),
  turbine: profile(-12, 0.36, -0.48, 0.135, -0.23, 0.05, -0.021, 0.068, -0.006, -0.004),
  cirrus: profile(-14.2, 0.341, -0.434, 0.087, -0.153, 0.061, -0.041, 0.142, -0.009, -0.018),
  zmo: profile(-5.6, 0.34, -0.37, 0.057, -0.116, 0.076, -0.018, 0.17, -0.004, -0.012),
}

// Local tail dynamic pressure times reference area. The twin tractors
// on the tiltrotor use their own wash and moment allocation.
export function tailWash(f: Wing, thrust: number) {
  return f.engine === 'prop' && !f.tiltrotor ? Math.max(0, thrust) * (f.sailplane ? 0.33 : 0.69) : 0
}

export function parasiteDrag(f: Wing, flap: number, gear = 0) {
  return f.cd0 + 0.048 * flap + (f.engine === 'prop' ? 0 : 0.017 * gear)
}

/** Extra drag coefficient for a stopped turbine or an exposed tractor. */
export function idleDrag(f: Wing, running: boolean, rotor: number) {
  if (f.engine === 'jet') return running ? 0 : 0.004
  if (f.engine !== 'prop' || f.sailplane || f.tiltrotor) return 0
  return 0.009 * (1 - smooth(0.02, 0.29, rotor))
}

function preset(f: Wing) {
  if (f.tiltrotor) return airframes.zmo
  if (f.sailplane) return airframes.cirrus
  if (f.engine === 'jet') return airframes.turbine
  if (f.engine === 'edf') return airframes.vector
  return f.id === 'pattern' ? airframes.pattern : airframes.trainer
}

export function wingDerivatives(f: Wing) {
  const a = preset(f)
  const chord = f.area / f.span
  const aspect = f.span / chord
  const k = f.induced ?? 1 / (Math.PI * f.efficiency * aspect)
  const tail = f.length * (f.sailplane ? 0.48 : 0.45)
  const epsilonAlpha = clamp((2 * f.slope) / (Math.PI * aspect), 0.1, 0.59)
  // Keep control authority independent of a tuned damping coefficient.
  // A change to the effective tail strength also changes the corresponding
  // force and downwash derivatives.
  const Cmq = f.derivatives?.Cmq ?? a.Cmq
  const Cnbeta = f.derivatives?.Cnbeta ?? a.Cnbeta
  const CLq = (-Cmq * chord) / tail
  const Cmalpha = -(f.tiltrotor && f.stability === 0 ? 0.27 : f.stability)
  const clDesign = f.sailplane
    ? 0.91 * Math.sqrt(f.cd0 / k)
    : (2 * f.mass * G) / (SEA_LEVEL * f.area * f.cruise ** 2)
  const incidence = clamp((clDesign - f.cl0) / f.slope, -0.1, 0.56 * f.stall * DEG)
  const Clp = -0.125 * (f.slope + f.cd0 + k * f.cl0 ** 2) - 0.04
  const Clda = f.tiltrotor ? 0.133 : (-Clp * f.rates[2] * DEG * f.span) / (2 * f.cruise)
  return {
    ...a,
    Cmq,
    Cnbeta,
    Cnda: f.derivatives?.Cnda ?? a.Cnda,
    Cnr: f.derivatives?.Cnr ?? a.Cnr,
    chord,
    aspect,
    tail,
    epsilonAlpha,
    k,
    CD0: f.cd0,
    CLalpha: f.slope,
    CLq,
    CLadot: CLq * epsilonAlpha,
    Cmalpha,
    Cmbias: -Cmalpha * Math.sin(incidence),
    Cmadot: Cmq * epsilonAlpha,
    CLde: (-a.Cmde * chord) / tail,
    CLdf: 0.37,
    Cmdf: f.sailplane ? -0.065 : -0.042,
    Clbeta: f.derivatives?.Clbeta ?? -f.dihedral,
    Clp: f.derivatives?.Clp ?? Clp,
    Clda,
    CYp: -0.042,
    CYr: 2 * Cnbeta,
    CYdr: (-a.Cndr * f.span) / tail,
    CYbdot: -0.052,
    Cnbdot: 0.019,
    Clbdot: -0.01,
  }
}
export type WingDerivatives = ReturnType<typeof wingDerivatives>

function groundFactor(f: Wing, height: number) {
  const ratio = (16 * Math.max(f.clearance, height)) / f.span
  return 1 - 1 / (1 + ratio * ratio)
}

function onset(f: Wing, flap: number, alpha: number) {
  const camber = alpha < 0 ? Math.min(3, Math.max(0, 8 * f.cl0)) : 0
  return (f.stall - camber - (alpha < 0 ? -1.2 : 1.5) * flap) * DEG
}

function detached(f: Wing, alpha: number, flap: number) {
  const stall = onset(f, flap, alpha)
  return smooth(stall - 2 * DEG, stall + 5.4 * DEG, Math.abs(alpha))
}

function steadyLift(f: Wing, alpha: number, flap: number, fraction: number) {
  return mix(f.cl0 + f.slope * alpha + 0.37 * flap, 0.88 * Math.sin(2 * alpha), fraction)
}

function dragFactor(clean: number, k: number, cl: number, alpha: number, fraction: number) {
  return clean + k * cl * cl + (1.32 * Math.sin(alpha) ** 2 + 0.1 * Math.max(0, -Math.cos(alpha))) * fraction
}

/** Steady neutral controls, no gear or propulsion effects. */
export function wingPolar(f: Wing, alpha: number, flap = 0, clearance = Infinity) {
  const separation = detached(f, alpha, flap)
  const cl = steadyLift(f, alpha, flap, separation)
  const k = (f.induced ?? f.area / (Math.PI * f.efficiency * f.span ** 2)) * groundFactor(f, clearance)
  const cd = dragFactor(parasiteDrag(f, flap), k, cl, alpha, separation)
  return { cl, cd, separation }
}

// A convective lag and a bounded shift of the separation curve. The two
// semi-spans carry independent histories through a roll or a vertical gust.
function separationAt(
  f: Wing,
  angle: number,
  flap: number,
  rate: number,
  old: number | undefined,
  dt: number,
  transit: number,
) {
  if (old === undefined || dt <= 0) return detached(f, angle, flap)
  const lag = clamp(rate * transit * 0.7, -2.2 * DEG, 2.2 * DEG)
  const target = detached(f, angle - lag, flap)
  const response = track(old, target, dt, transit * (target > old ? 2.7 : 6.4))
  const stall = onset(f, flap, angle)
  return Math.max(response, smooth(stall + 4 * DEG, stall + 10 * DEG, Math.abs(angle)))
}

/** SI forces and moments. Thrust changes the slipstream but is not included in the returned force. */
export function wingForces(f: Wing, input: WingCondition, a = wingDerivatives(f)) {
  const {
    alpha,
    beta = 0,
    p = 0,
    q = 0,
    r = 0,
    rho = SEA_LEVEL,
    dt = 0,
    previous,
    windDelta,
    flap = 0,
    gear = 0,
    thrust = 0,
    clearance = Infinity,
    elevator = 0,
    aileron = 0,
    rudder = 0,
    extraDrag = 0,
  } = input
  const speed = Math.max(0, input.speed)
  const ref = Math.max(1.5, speed)
  const transit = a.chord / ref
  const sin = Math.sin(alpha),
    cos = Math.cos(alpha)
  const sb = Math.sin(beta),
    cb = Math.cos(beta)
  const qbar = 0.5 * rho * speed ** 2
  const qs = qbar * f.area
  const scale = 0.5 * rho * f.area
  const moving = smooth(1, 4, speed)
  const attached = smooth(-0.08, 0.6, cos)
  const history = dt > 0 && previous
  const alphaDot =
    input.alphaDot ??
    (history
      ? moving *
        track(previous.alphaDot, clamp(wrap(alpha - previous.alpha) / dt, -18, 18), dt, Math.max(dt, 0.85 * transit))
      : 0)
  const betaDot =
    input.betaDot ??
    (history
      ? moving *
        track(previous.betaDot, clamp((beta - previous.beta) / dt, -18, 18), dt, Math.max(dt, 0.85 * transit))
      : 0)
  const gradient = 0.7 * f.span
  const rollRate = p + (windDelta?.y ?? 0) / gradient
  const yawRate = r - (windDelta?.z ?? 0) / gradient
  const ph = (rollRate * f.span) / (2 * ref)
  const rh = (yawRate * f.span) / (2 * ref)
  const qh = (q * transit) / 2
  const bh = (betaDot * f.span) / (2 * ref)
  const dx = 0.25 * f.span
  // Only the lateral gradient is projected onto the dihedral panels.
  // The common slip is already accounted for by Clbeta.
  const sideShear = ((windDelta?.x ?? 0) * dx) / gradient
  const u = speed * cos * cb,
    down = speed * sin * cb + (4 * a.Clbeta * sideShear) / a.CLalpha
  const uL = u + yawRate * dx,
    uR = u - yawRate * dx
  const wL = down - rollRate * dx,
    wR = down + rollRate * dx
  const leftAlpha = Math.atan2(wL, uL),
    rightAlpha = Math.atan2(wR, uR)
  // Down aileron increases local camber and advances separation. In a
  // near-stall turn this can reverse the commanded rolling moment.
  const delta = 4 * a.Clda * aileron * attached
  const shift = (0.44 * delta) / a.CLalpha
  const rateAt = (angle: number, old: number | undefined) =>
    history && old !== undefined
      ? alphaDot + moving * clamp(wrap(angle - old - alpha + previous.alpha) / dt, -10, 10)
      : alphaDot
  const leftSeparation =
    input.separation ??
    separationAt(
      f,
      leftAlpha + shift,
      flap,
      rateAt(leftAlpha, previous?.leftAlpha),
      previous?.leftSeparation,
      dt,
      transit,
    )
  const rightSeparation =
    input.separation ??
    separationAt(
      f,
      rightAlpha - shift,
      flap,
      rateAt(rightAlpha, previous?.rightAlpha),
      previous?.rightSeparation,
      dt,
      transit,
    )
  const separation = 0.5 * (leftSeparation + rightSeparation)
  const tailFlow = attached * (1 - 0.69 * separation)
  const k = a.k * groundFactor(f, clearance)
  const clBase = steadyLift(f, alpha, flap, separation)
  const wake = (a.epsilonAlpha * clBase) / a.CLalpha
  const travel = a.tail / ref
  const downwash = history ? track(previous.downwash, wake, dt, travel) : wake
  // Use the convected wake defect or the small-perturbation derivative,
  // never both. Center the exponential update over the simulation step.
  const delayed =
    history && input.alphaDot === undefined
      ? ((wake - 0.5 * (downwash + previous.downwash)) * a.chord) / (2 * a.tail * a.epsilonAlpha)
      : (alphaDot * transit) / 2
  const ah = clamp(delayed, -0.25, 0.25) * tailFlow
  const liftRate = (a.CLq * qh + a.CLadot * ah) * (0.3 + 0.7 * tailFlow)
  const tailLift = liftRate + a.CLde * elevator * tailFlow
  const parasite = parasiteDrag(f, flap, gear) + extraDrag
  const clean = parasite + 0.018 * (elevator ** 2 + aileron ** 2 + rudder ** 2) * tailFlow ** 2
  const clL = steadyLift(f, leftAlpha, flap, leftSeparation) + tailLift + delta * (1 - 0.83 * leftSeparation)
  const clR = steadyLift(f, rightAlpha, flap, rightSeparation) + tailLift - delta * (1 - 0.83 * rightSeparation)
  const cdL = dragFactor(clean, k, clL, leftAlpha, leftSeparation)
  const cdR = dragFactor(clean, k, clR, rightAlpha, rightSeparation)
  const halfL = 0.5 * scale * (uL * uL + wL * wL),
    halfR = 0.5 * scale * (uR * uR + wR * wR)
  const sinL = Math.sin(leftAlpha),
    cosL = Math.cos(leftAlpha)
  const sinR = Math.sin(rightAlpha),
    cosR = Math.cos(rightAlpha)
  const yL = halfL * (clL * cosL + cdL * sinL),
    yR = halfR * (clR * cosR + cdR * sinR)
  const zL = halfL * (-clL * sinL + cdL * cosL),
    zR = halfR * (-clR * sinR + cdR * cosR)

  // Remove the zero-incidence strip derivatives already integrated above.
  // This preserves the requested tangent and leaves real nonlinear coupling
  // at finite lift, differential induced drag and asymmetric stall.
  const cdZero = a.CD0 + a.k * f.cl0 ** 2
  const roll =
    a.Clbeta * sb * attached +
    a.Clbdot * bh +
    (a.Clp + 0.125 * (f.slope + cdZero)) * ph +
    (a.Clr - 0.25 * f.cl0) * rh * attached +
    a.Cldr * rudder * tailFlow
  const yaw =
    a.Cnbeta * sb * cos +
    (a.Cnr + 0.25 * cdZero) * rh +
    (a.Cnp - 0.125 * f.cl0 * (2 * a.k * f.slope - 1)) * ph * attached +
    a.Cnbdot * bh +
    ((a.Cnda + 2 * a.k * f.cl0 * a.Clda) * aileron + a.Cndr * rudder) * tailFlow
  const pitch =
    a.Cmbias * attached +
    a.Cmalpha * sin +
    (a.Cmq * qh + a.Cmadot * ah) * (0.55 + 0.45 * tailFlow) +
    a.Cmde * elevator * tailFlow +
    a.Cmdf * flap * attached -
    0.105 * separation * sin
  const sideStatic = sb * (a.CYbeta - 0.52 * Math.abs(sb))
  const sideDynamic = (a.CYp * ph + a.CYr * rh + a.CYbdot * bh + a.CYdr * rudder) * tailFlow
  const frontal = qs * cb * cb
  const wash = tailWash(f, thrust)
  const forceX = qs * sideStatic + frontal * sideDynamic + wash * a.CYdr * rudder
  const forceY = yL + yR + wash * a.CLde * elevator
  const forceZ = zL + zR
  const pitchMoment = a.chord * (frontal * pitch + wash * a.Cmde * elevator)
  const rollMoment = dx * (yL - yR) + f.span * (frontal * roll + 0.13 * wash * a.Clda * aileron)
  const yawMoment = dx * (zR - zL) + f.span * (frontal * yaw + wash * a.Cndr * rudder)
  const lift = forceY * cos - forceZ * sin
  const drag = (forceY * sin + forceZ * cos) * cb - forceX * sb
  const side = forceX
  const inv = qs > 1e-7 ? 1 / qs : 0
  return {
    alpha,
    beta,
    alphaDot,
    betaDot,
    downwash,
    leftAlpha,
    rightAlpha,
    leftSeparation,
    rightSeparation,
    separation,
    qbar,
    cl: lift * inv,
    cd: drag * inv,
    cy: side * inv,
    cm: (pitchMoment * inv) / a.chord,
    clRoll: (rollMoment * inv) / f.span,
    cn: (yawMoment * inv) / f.span,
    lift,
    drag,
    side,
    forceX,
    forceY,
    forceZ,
    pitchMoment,
    rollMoment,
    yawMoment,
  }
}
export type WingLoads = ReturnType<typeof wingForces>

/** Solve attached incidence and elevator together at the requested normal load. */
export function wingTrim(f: Wing, speed: number, options: TrimOptions = {}) {
  const { mass = f.mass, load = 1, rho = SEA_LEVEL, thrust = 0, flap = 0 } = options
  const a = wingDerivatives(f)
  const qs = 0.5 * rho * f.area * Math.max(0, speed) ** 2
  const target = mass * G * load
  const limit = 0.95 * onset(f, flap, 1)
  let alpha = clamp((target / Math.max(0.01, qs) - f.cl0 - a.CLdf * flap) / f.slope, -limit, limit)
  let elevator = 0
  const point = () => wingForces(f, { ...options, speed, alpha, elevator }, a)
  let result = point()
  for (let i = 0; i < 7; ++i) {
    const error = target - result.lift - thrust * Math.sin(alpha)
    if (Math.abs(error) < 0.00001 && Math.abs(result.pitchMoment) < 0.00001) break
    const slope = Math.max(0.01, qs * (a.CLalpha - (a.CLde * a.Cmalpha) / a.Cmde) + thrust * Math.cos(alpha))
    const da = clamp((error + (a.CLde * result.pitchMoment) / (a.chord * a.Cmde)) / slope, -0.1, 0.1)
    alpha = clamp(alpha + da, -limit, limit)
    const wash = tailWash(f, thrust)
    elevator = clamp(
      (-(a.Cmbias + a.Cmalpha * Math.sin(alpha) + a.Cmdf * flap) * qs) / (a.Cmde * Math.max(0.01, qs + wash)),
      -1,
      1,
    )
    result = point()
  }
  const { cl, cd, lift, drag, pitchMoment } = result
  const valid =
    Math.abs(lift + thrust * Math.sin(alpha) - target) < 0.005 * mass * G &&
    Math.abs(pitchMoment) < 0.001 * mass * G * a.chord
  return { alpha, elevator, cl, cd, lift, drag, glide: drag > 0 ? lift / drag : 0, valid }
}
