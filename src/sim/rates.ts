import { clamp } from './math'
import type { Sticks } from './arena'
import type { Frame } from './fleet'
import { save, saved } from './mission'

export const rotationAxes = ['roll', 'pitch', 'yaw'] as const
export type Rotation = (typeof rotationAxes)[number]
export type RateAxis = { weight: number; stickExpo: number; center: number; max: number; expo: number }
export type PitchCurve = [number, number, number, number, number]
export type Tune = Record<Rotation, RateAxis> & { mid: number; throttleExpo: number; collective: PitchCurve }
export const pitchLimit = 14
export const curves: Record<'normal' | 'sport' | 'threeD', PitchCurve> = {
  normal: [-6.5, -0.5, 5, 8.5, 12],
  sport: [-8, -2.5, 3, 8, 12.5],
  threeD: [-12.5, -6.25, 0, 6.25, 12.5],
}
export function collectiveAngle(x: number, points: PitchCurve) {
  const t = clamp(x) * 4,
    k = Math.min(3, Math.floor(t))
  return points[k] + (points[k + 1] - points[k]) * (t - k)
}
// Curves need not be monotone. Of the crossings closest to the requested
// collective use the nearest stick position, including flat segments.
export function collectivePosition(angle: number, points: PitchCurve, previous = 0.5) {
  let best = previous,
    score = Infinity
  for (let k = 0; k < 4; k++) {
    const delta = points[k + 1] - points[k]
    const f = delta ? clamp((angle - points[k]) / delta) : clamp(previous * 4 - k)
    const x = (k + f) * 0.25
    const cost = Math.abs(angle - collectiveAngle(x, points)) + 1e-5 * Math.abs(x - previous)
    if (cost < score) {
      best = x
      score = cost
    }
  }
  return best
}
export type Style = 'stock' | 'cinema' | 'freestyle' | 'race'
export const rateLimit = 1450
export type FlightMode = 'angle' | 'horizon' | 'acro'
export function flightMode(s: { assist: boolean; horizon?: boolean }, f: Frame): FlightMode {
  return s.assist ? 'angle' : s.horizon && f.kind === 'quad' ? 'horizon' : 'acro'
}

export function preset(frame: Frame, style: Style = 'stock'): Tune {
  const row = (axis: Rotation): RateAxis => {
    const yaw = axis === 'yaw'
    const base = frame.rates[axis === 'roll' ? 2 : yaw ? 1 : 0]
    let center = Math.min(90, Math.round(base * 0.19)),
      max = base,
      expo = 18
    let weight = 100,
      stickExpo = 0
    if (frame.kind === 'wing') {
      weight = style === 'cinema' ? 68 : style === 'race' ? 90 : 100
      stickExpo = style === 'cinema' ? 35 : style === 'freestyle' ? 20 : style === 'race' ? 12 : 0
    } else if (style === 'cinema') {
      center = yaw ? 40 : 50
      max = Math.min(base, yaw ? 220 : 300)
      expo = 35
    } else if (style === 'freestyle') {
      center = yaw ? 100 : 120
      max = frame.kind === 'heli' ? Math.round(base * 1.35) : yaw ? 680 : 900
      expo = 25
    } else if (style === 'race') {
      center = yaw ? 140 : 170
      max = frame.kind === 'heli' ? Math.round(base * 1.15) : yaw ? 510 : 670
      expo = 8
    }
    return { weight, stickExpo, center, max, expo }
  }
  return {
    roll: row('roll'),
    pitch: row('pitch'),
    yaw: row('yaw'),
    mid: 50,
    throttleExpo: 0,
    collective: [...(frame.kind === 'heli' && frame.aerobatic ? curves.threeD : curves.normal)],
  }
}
export function validTune(t: Tune) {
  const within = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max
  return (
    t &&
    Array.isArray(t.collective) &&
    t.collective.length === 5 &&
    t.collective.every((v) => within(v, -pitchLimit, pitchLimit)) &&
    within(t.mid, 10, 90) &&
    within(t.throttleExpo, 0, 95) &&
    rotationAxes.every((k) => {
      const a = t[k]
      return (
        !!a &&
        within(a.weight, 10, 150) &&
        within(a.stickExpo, -50, 95) &&
        within(a.center, 0, 500) &&
        within(a.max, Math.max(50, a.center), rateLimit) &&
        within(a.expo, 0, 100)
      )
    })
  )
}
export function loadTune(f: Frame, legacy = 100) {
  const t = saved<Tune | null>('tune.' + f.id, null)
  if (t && typeof t === 'object' && !t.collective) t.collective = preset(f).collective
  if (t && validTune(t)) return t
  const initial = preset(f)
  if (Number.isFinite(legacy)) for (const k of rotationAxes) initial[k].weight = clamp(legacy, 30, 150)
  return initial
}
export const storeTune = (f: Frame, t: Tune) => validTune(t) && save('tune.' + f.id, t)

// Radio response comes before the flight controller. Weight changes travel.
// Cubic expo preserves centre and endpoints, including negative expo.
export function travel(x: number, a: RateAxis) {
  const e = a.stickExpo / 100
  return clamp((x * (1 + e * (x * x - 1)) * a.weight) / 100, -1, 1)
}
export function throttleCurve(x: number, t: Tune) {
  const m = t.mid / 100,
    d = x - m,
    span = d < 0 ? m : 1 - m
  return clamp(m + d * (1 + (t.throttleExpo / 100) * ((d / span) ** 2 - 1)))
}
// Match current thrust when a keyboard pilot switches from altitude assist
// to manual throttle. Invert the monotone response only at mode transitions.
export function throttlePosition(output: number, t: Tune) {
  if (!t.throttleExpo || output <= 0 || output >= 1) return clamp(output)
  let low = 0,
    high = 1
  for (let i = 0; i < 22; i++) {
    const x = (low + high) * 0.5
    if (throttleCurve(x, t) < output) low = x
    else high = x
  }
  return (low + high) * 0.5
}
// Betaflight Actual Rates in degrees per second. Centre is the origin slope,
// max is the full-stick setpoint. Expo only shapes the interval in between.
export function actual(x: number, a: RateAxis) {
  const v = clamp(x, -1, 1),
    e = a.expo / 100
  return v * (a.center + (a.max - a.center) * Math.abs(v) * (1 - e + e * v ** 4))
}
export function tuneSticks(s: Sticks, f: Frame, t: Tune): Sticks {
  const roll = travel(s.roll, t.roll),
    pitch = travel(s.pitch, t.pitch),
    yaw = travel(s.yaw, t.yaw)
  const angle = s.assist
  const out: Sticks = {
    ...s,
    roll,
    pitch,
    yaw,
    throttle: angle && f.kind !== 'wing' ? s.throttle : throttleCurve(s.throttle, t),
  }
  if (f.kind === 'heli') {
    // The stick is collective on a governed heli, not an ESC command.
    out.throttle = s.throttle
    if (!s.assist) out.collective = collectiveAngle(s.throttle, t.collective) / pitchLimit
  }
  if (f.kind === 'wing' && f.tiltrotor) out.throttle = s.throttle
  if (f.kind !== 'wing') {
    out.rates = [actual(roll, t.roll), actual(pitch, t.pitch), actual(yaw, t.yaw)]
  }
  return out
}
