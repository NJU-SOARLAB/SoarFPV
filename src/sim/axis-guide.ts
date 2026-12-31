import { axes, Calibration, type Mapping } from './input'

// A radio may report any physical order and either polarity. Learn each
// channel from a requested positive movement followed by a return to the
// starting position. Raw extrema are still checked by normal calibration.
export class AxisGuide {
  readonly draft: Mapping
  readonly travel: Calibration
  readonly origin: number[]
  private readonly assigned = new Set<number>()
  private candidate = 0
  private observations = 0
  step = 0
  releasing = false
  get done() {
    return this.step === axes.length
  }

  constructor(rest: readonly number[], mapping: Mapping) {
    this.origin = Array.from(rest)
    this.travel = new Calibration(this.origin)
    this.draft = structuredClone(mapping)
  }

  // Return true only when the on-screen instruction needs to change.
  sample(raw: readonly number[]) {
    if (this.done || raw.length !== this.origin.length) return false
    let largest = 0,
      second = 0,
      candidate = 0
    for (let i = 0; i < raw.length; i++) {
      const delta = raw[i] - this.origin[i]
      if (!Number.isFinite(delta)) {
        this.observations = 0
        return false
      }
      const travel = Math.abs(delta)
      if (travel > largest) {
        second = largest
        largest = travel
        candidate = Math.sign(delta) * (i + 1)
      } else second = Math.max(second, travel)
    }
    if (this.releasing) {
      this.observations = largest < 0.14 ? this.observations + 1 : 0
      if (this.observations < 2) return false
      this.observations = 0
      this.releasing = false
      this.step++
      return true
    }
    const axis = Math.abs(candidate) - 1
    if (largest < 0.43 || second > 0.27 || second > largest * 0.4 || this.assigned.has(axis)) {
      this.observations = 0
      return false
    }
    this.observations = candidate === this.candidate ? this.observations + 1 : 1
    this.candidate = candidate
    if (this.observations < 2) return false
    this.travel.sample(raw)
    this.draft.channels[axes[this.step]] = { axis, reverse: candidate < 0, low: -1, center: 0, high: 1 }
    this.assigned.add(axis)
    this.releasing = true
    this.observations = 0
    return true
  }
}
