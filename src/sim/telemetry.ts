import type { Frame } from './fleet'
import { clamp, track } from './math'
import { G } from './aero'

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

// Total energy height rejects apparent lift from converting speed into
// altitude. It measures the whole sailplane, including drag and motor work,
// not the local vertical air velocity. Filter on the fixed physics clock.
export class Variometer {
  private previous = NaN
  rate = 0
  reset() {
    this.previous = NaN
    this.rate = 0
  }
  sample(height: number, airspeedSquared: number, dt: number) {
    const energyHeight = height + airspeedSquared / (2 * G)
    if (Number.isFinite(this.previous) && dt > 0) {
      const raw = (energyHeight - this.previous) / dt
      this.rate = track(this.rate, clamp(raw, -20, 20), dt, 0.72)
    }
    this.previous = energyHeight
    return this.rate
  }
}

export function varioCue(rate: number) {
  if (rate > 0.18) {
    const v = Math.min(5, rate)
    const gap = 0.69 / (1 + v * 0.63)
    return { frequency: 615 + 101 * v, duration: 0.56 * gap, period: gap }
  }
  if (rate < -1.45) return { frequency: Math.max(195, 392 + 27 * rate), duration: 0.395, period: 0.435 }
}
