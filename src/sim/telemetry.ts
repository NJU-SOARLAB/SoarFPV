import type { Frame } from './fleet'
import { clamp } from './math'

// A display model, independent of the energy integrator. The OCV curve and
// equivalent series resistance represent a generic simulation pack. They
// must not be used as cell limits or as a meter for real aircraft.
export function packReading(f: Frame, energy: number, power: number, powered = true) {
  if (!f.cells) return null
  const state = clamp(energy)
  const capacityAh = f.capacity / (3.7 * f.cells)
  const open = f.cells * (3.38 + 0.32 * (1 - Math.exp(-state / 0.069)) + 0.28 * state + 0.22 * state ** 6)
  const resistance = (0.0042 * f.cells) / Math.max(0.72, capacityAh)
  const watts = powered && state > 0 ? Math.max(0, power) + 4 : 0
  // Solve P = I · (Voc - I R) on the higher-voltage branch.
  const voltage = (open + Math.sqrt(Math.max(0, open * open - 4 * resistance * watts))) / 2
  return { voltage, current: watts / voltage, usedWh: (1 - state) * f.capacity }
}

// Both keyboard display and telemetry are zeroed around zero rate. Avoid
// showing -0.0 in a steady hover or changing signs with numeric noise.
export function climbText(v: number) {
  if (Math.abs(v) < 0.05) return '0.0 m/s'
  return (v > 0 ? '+' : '') + v.toFixed(1) + ' m/s'
}
