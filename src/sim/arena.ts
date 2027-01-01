import type { Weather } from '../world/weather'

/** Simulation boundary used by the arena server and prediction in the browser.
 * SI units, x right, y up, forward is quaternion * (0,0,-1).
 * All functions are synchronous. Implemented by the flight simulation. */
export type Vec = [number, number, number]
export type Quat = [number, number, number, number]
export type Sticks = {
  throttle: number
  yaw: number
  pitch: number
  roll: number
  assist: boolean
  horizon?: boolean
  /** Pilot setpoints in degrees/s (roll, pitch, yaw). Never a change of attitude or pose. */
  rates?: Vec
  flaps?: boolean
  brake?: boolean
  gearUp?: boolean
  /** Normalized collective command for a governed helicopter, -1 to +1. */
  collective?: number
  /** Tiltrotor pilot request, never a servo position. */
  cruise?: boolean
}
export type Pose = {
  p: Vec
  q: Quat
  v: Vec
  w: Vec
  rpm: number
  energy: number
  // Authoritative visual and instrument state. A rigid-body-only provider
  // may omit these extended signals.
  motors?: number[]
  surfaces?: Vec
  flap?: number
  gear?: number
  collective?: number
  nacelle?: number
  cruise?: boolean
  load?: number
  power?: number
  egt?: number
  fuelFlow?: number
  separation?: number
  vario?: number
  crashed: boolean
}
export type CourseGate = { p: Vec; forward: Vec; radius: number }
export type Ship = {
  pose: () => Pose
  step: (controls: Sticks, seconds: number, elapsed?: number) => void
  resetAirData?: () => void
}
export type Arena = {
  gates: CourseGate[]
  neutral: Sticks
  hitRadius: number
  indoor?: boolean
  applyWeather?: (weather: Weather) => Weather
  // slot is zero based. For race, next is the index of the next gate.
  spawn: (slot: number, next: number, mode: 'race' | 'battle', elapsed?: number) => Ship
  // Returns true if terrain/obstacles obstruct a straight shot
  obstructed: (from: Vec, to: Vec) => boolean
}
export type ArenaFactory = (map: string, airframe: string) => Arena | undefined
