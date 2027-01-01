import { commands, type Action, type Command } from './keys'

export type SwitchKind = 'press' | 'latch' | 'three'
export type Aux = { axis: number; reverse: boolean }
export type Switches = {
  buttons: Record<Command, number>
  aux: Partial<Record<Command, Aux>>
  operation: Partial<Record<Command, SwitchKind>>
}
export type Source = Pick<Gamepad, 'axes' | 'buttons'>
export function assignSource(m: Switches, key: Command, button: number, aux?: Aux) {
  for (const k of commands) {
    if (k === key) continue
    if (button >= 0 && m.buttons[k] === button) m.buttons[k] = -1
    if (aux && m.aux[k]?.axis === aux.axis) {
      delete m.aux[k]
      delete m.operation[k]
    }
  }
  m.buttons[key] = button
  if (aux) m.aux[key] = aux
  else delete m.aux[key]
  m.operation[key] = aux && (key === 'arm' || key === 'assist' || key === 'transition') ? 'latch' : 'press'
}
export function sourceLabel(m: Switches, key: Command) {
  const a = m.aux[key]
  if (a) return 'A' + a.axis + (a.reverse ? '↓' : '↑')
  return m.buttons[key] >= 0 ? 'B' + m.buttons[key] : ''
}
export class SwitchLearn {
  private readonly start: number[]
  private readonly held: boolean[]
  private last = -1
  private count = 0
  constructor(
    gp: Source,
    readonly key: Command,
    readonly sticks: Set<number>,
  ) {
    this.start = Array.from(gp.axes)
    this.held = gp.buttons.map((b) => b.pressed)
  }
  sample(gp: Source) {
    const btn = gp.buttons.findIndex((b, i) => b.pressed && !this.held[i])
    gp.buttons.forEach((b, i) => {
      if (!b.pressed) this.held[i] = false
    })
    if (btn >= 0) return { button: btn, aux: undefined }
    const moved = gp.axes
      .map((v, i) => (Math.abs(v - this.start[i]) > 0.54 && !this.sticks.has(i) ? i : -1))
      .filter((i) => i >= 0)
    if (moved.length !== 1) {
      this.count = 0
      return
    }
    const idx = moved[0]
    this.count = this.last === idx ? this.count + 1 : 1
    this.last = idx
    if (this.count >= 2) return { button: -1, aux: { axis: idx, reverse: gp.axes[idx] < this.start[idx] } }
  }
}
export function switchLevel(gp: Source, m: Switches, k: Command, old?: number) {
  const a = m.aux[k]
  if (!a) return gp.buttons[m.buttons[k]]?.pressed ? 1 : -1
  const x = gp.axes[a.axis] * (a.reverse ? -1 : 1)
  if (!Number.isFinite(x)) return -1
  if (x > (old === 1 ? 0.35 : 0.56)) return 1
  if (x < (old === -1 ? -0.35 : -0.56)) return -1
  return 0
}

// Every reconnect starts by sampling, never by treating an already high ARM
// input as a new request. Centre and low both cancel a latched ARM.
export class SwitchBank {
  private levels = new Map<Command, number>()
  private active = false
  private pendingDisarm = false
  // Pausing cancels new actions but keeps the previous physical ARM level.
  // If it drops in a menu, the first live poll must honour that release.
  suspend() {
    this.active = false
  }
  clear() {
    this.levels.clear()
    this.pendingDisarm = false
    this.suspend()
  }
  held(k: Command) {
    return this.levels.get(k) === 1
  }
  sample(gp: Source, m: Switches, enabled: boolean, send: (a: Action) => void) {
    const initial = !this.active
    this.active = enabled
    for (const k of commands) {
      const before = this.levels.get(k)
      const value = switchLevel(gp, m, k, before)
      this.levels.set(k, value)
      const kind = m.operation[k] ?? 'press'
      if (k === 'arm' && kind === 'latch' && before === 1 && value !== 1) this.pendingDisarm = true
      if (!enabled) {
        if (before !== undefined && before !== 1 && value === 1 && (k === 'reset' || k === 'pause')) send(k)
        continue
      }
      if (k === 'arm' && this.pendingDisarm) {
        this.pendingDisarm = false
        send('disarm')
      }
      if (!initial && value === before) continue
      if (k === 'assist' && kind !== 'press' && (m.aux[k] || m.buttons[k] >= 0)) {
        send(value === 1 ? 'acro' : value === 0 && kind === 'three' ? 'horizon' : 'angle')
      } else if (k === 'transition' && kind === 'latch' && (m.aux[k] || m.buttons[k] >= 0)) {
        send(value === 1 ? 'wingMode' : 'hoverMode')
      } else if (k === 'arm' && kind === 'latch' && (m.aux[k] || m.buttons[k] >= 0)) {
        if (!initial && value === 1 && before !== 1) send('armOn')
      } else if (!initial && value === 1 && before !== 1) send(k)
      if (!this.active) break // Reset or a menu invalidated this sample.
    }
  }
}
