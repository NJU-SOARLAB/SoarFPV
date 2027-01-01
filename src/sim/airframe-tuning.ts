import type { Frame, StabilityKey } from './fleet'
import { wingDerivatives } from './wing-model'
import { save, saved } from './mission'

// Only scalar, model-specific overrides are persisted. The storage units are also
// the editor units. In particular, this is never a serialized or networked Frame.
export type AirframeField =
  | StabilityKey
  | 'mass'
  | 'thrust'
  | 'power'
  | 'spool'
  | 'dragX'
  | 'dragY'
  | 'dragZ'
  | 'cyclic'
  | 'cl0'
  | 'cd0'
  | 'slope'
  | 'stall'
export type AirframeTune = Partial<Record<AirframeField, number>>
export type AirframeSpec = {
  field: AirframeField
  stock: number
  min: number
  max: number
  step: number
  unit: string
}

const stabilitySettings: readonly [StabilityKey, string, number][] = [
  ['Cmq', 'Cₘ,q', 0.01],
  ['Clp', 'Cₗ,p', 0.001],
  ['Cnr', 'Cₙ,r', 0.001],
  ['Clbeta', 'Cₗ,β', 0.0001],
  ['Cnbeta', 'Cₙ,β', 0.0001],
  ['Cnda', 'Cₙ,δa', 0.0001],
]

export function airframeSpecs(f: Frame): AirframeSpec[] {
  const specs: AirframeSpec[] = []
  const add = (field: AirframeField, unit: string, value: number, step: number, lo: number, hi: number) => {
    const stock = +value.toFixed(6)
    const min = +(Math.ceil(lo / step - 1e-8) * step).toFixed(6)
    const max = +(Math.floor(hi / step + 1e-8) * step).toFixed(6)
    specs.push({ field, stock, min, max, step, unit })
  }
  add('thrust', 'N', f.thrust, 0.1, f.thrust * 0.7, f.thrust * 1.35)
  add('power', 'W', f.power, 1, f.power * 0.7, f.power * 1.4)
  add('spool', 'ms', f.spool * 1000, 1, f.spool * 600, f.spool * 1800)
  add('mass', 'g', f.mass * 1000, 1, f.mass * 800, f.mass * 1250)
  if (f.kind === 'wing') {
    add('cl0', 'Cₗ₀', f.cl0, 0.001, f.cl0 - 0.12, f.cl0 + 0.12)
    add('slope', '/rad', f.slope, 0.01, f.slope * 0.75, f.slope * 1.25)
    add('cd0', 'Cᴅ₀', f.cd0, 0.001, f.cd0 * 0.55, f.cd0 * 1.8)
    add('stall', '°', f.stall, 0.1, f.stall - 4, f.stall + 4)
    const nominal = wingDerivatives(f)
    for (const [name, unit, step] of stabilitySettings) {
      const v = nominal[name],
        span = Math.abs(v) * 0.25
      add(name, unit, v, step, v - span, v + span)
    }
  } else {
    const axes = ['dragX', 'dragY', 'dragZ'] as const
    axes.forEach((key, i) => add(key, 'cm²', f.drag[i] * 10000, 1, f.drag[i] * 5000, f.drag[i] * 18000))
    if (f.kind === 'heli') add('cyclic', 'ms', f.cyclic * 1000, 1, f.cyclic * 600, f.cyclic * 1800)
  }
  return specs
}

const key = (f: Frame) => 'airframe.v1.' + f.id

// Reject the entire record on a bad value, unknown field or wrong kind.
// Ignore stored defaults to let the fleet evolve without pinning stock values.
function decode(f: Frame, raw: unknown): AirframeTune | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const specs = airframeSpecs(f)
  const clean: AirframeTune = {}
  for (const [key, value] of Object.entries(raw)) {
    const spec = specs.find((s) => s.field === key)
    if (!spec || typeof value !== 'number' || !Number.isFinite(value) || value < spec.min || value > spec.max)
      return null
    if (value !== spec.stock) clean[spec.field] = value
  }
  return clean
}

export function airframeTune(f: Frame): AirframeTune {
  return decode(f, saved(key(f), null)) ?? {}
}

export function saveAirframeTune(f: Frame, overrides: AirframeTune): boolean {
  const clean = decode(f, overrides)
  return clean !== null && save(key(f), clean)
}

export function hasAirframeTune(original: Frame): boolean {
  return Object.keys(airframeTune(original)).length > 0
}

export function applyAirframeTune(original: Frame, overrides: AirframeTune): Frame {
  const t = decode(original, overrides)
  if (!t || !Object.keys(t).length) return original
  const f = structuredClone(original)
  if (t.mass !== undefined) {
    // Same geometry and mass distribution, so all principal moments scale together.
    f.mass = t.mass / 1000
    const scale = f.mass / original.mass
    f.inertia = [f.inertia[0] * scale, f.inertia[1] * scale, f.inertia[2] * scale]
  }
  if (t.thrust !== undefined) f.thrust = t.thrust
  if (t.power !== undefined) f.power = t.power
  if (t.spool !== undefined) f.spool = t.spool / 1000
  if (f.kind === 'wing') {
    if (t.cl0 !== undefined) f.cl0 = t.cl0
    if (t.cd0 !== undefined) f.cd0 = t.cd0
    if (t.slope !== undefined) f.slope = t.slope
    if (t.stall !== undefined) f.stall = t.stall
    for (const [field] of stabilitySettings) {
      const value = t[field]
      if (value !== undefined) (f.derivatives ??= {})[field] = value
    }
  } else {
    if (t.dragX !== undefined) f.drag[0] = t.dragX / 10000
    if (t.dragY !== undefined) f.drag[1] = t.dragY / 10000
    if (t.dragZ !== undefined) f.drag[2] = t.dragZ / 10000
    if (f.kind === 'heli' && t.cyclic !== undefined) f.cyclic = t.cyclic / 1000
  }
  return f
}

// Called by the solo launch path. Multiplayer always constructs its own stock frame.
export function configuredFrame(original: Frame): Frame {
  return applyAirframeTune(original, airframeTune(original))
}
