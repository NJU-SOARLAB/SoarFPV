import { commands, type Action, type Command } from './keys'

export type SwitchKind = 'press' | 'latch' | 'three'
export type Aux = { axis: number; reverse: boolean }
// Radios expose a detent as an AUX value, a held USB button, or one
// button per position. Keep the measured endpoints with the device profile.
export type ArmEnds =
  | { kind: 'axis'; off: number; on: number }
  | { kind: 'single'; inverted: boolean }
  | { kind: 'pair'; offButton: number }
export type Switches = {
  armEnds?: ArmEnds
  buttons: Record<Command, number>
  aux: Partial<Record<Command, Aux>>
  operation: Partial<Record<Command, SwitchKind>>
}
export type Source = Pick<Gamepad, 'axes' | 'buttons'>
export function assignSource(m: Switches, key: Command, button: number, aux?: Aux) {
  if (key === 'arm') delete m.armEnds
  for (const k of commands) {
    if (k === key) continue
    const reserved = k === 'arm' && m.armEnds?.kind === 'pair' && m.armEnds.offButton === button
    if ((button >= 0 && (reserved || m.buttons[k] === button)) || (aux && m.aux[k]?.axis === aux.axis)) {
      if (k === 'arm') delete m.armEnds
      m.buttons[k] = -1
      delete m.aux[k]
      delete m.operation[k]
    }
  }
  m.buttons[key] = button
  if (aux) m.aux[key] = aux
  else delete m.aux[key]
  m.operation[key] =
    (key === 'arm' && (aux || button >= 0)) || (aux && (key === 'assist' || key === 'transition'))
      ? 'latch'
      : 'press'
}
export function sourceLabel(m: Switches, key: Command) {
  const a = m.aux[key]
  if (a) return 'A' + a.axis + (a.reverse ? '↓' : '↑')
  if (m.buttons[key] < 0) return ''
  const name = 'B' + m.buttons[key]
  if (key !== 'arm') return name
  const e = m.armEnds
  if (e?.kind === 'pair') return 'B' + e.offButton + '/' + name
  return name + (e?.kind === 'single' && e.inverted ? '↓' : '')
}
export type Detent = { axes: number[]; pressed: boolean[] }
export function detent(gp: Source): Detent {
  return { axes: Array.from(gp.axes), pressed: gp.buttons.map((b) => b.pressed) }
}
export type ArmBinding = { button: number; aux?: Aux; ends: ArmEnds }
const minTravel = 0.24
export function detectArm(off: Detent, gp: Source, sticks: ReadonlySet<number>): ArmBinding | undefined {
  if (off.axes.length !== gp.axes.length || off.pressed.length !== gp.buttons.length) return
  const moved = gp.axes
    .map((v, i) => (!sticks.has(i) && Math.abs(v - off.axes[i]) >= minTravel ? i : -1))
    .filter((i) => i >= 0)
  const down: number[] = [],
    up: number[] = []
  gp.buttons.forEach((b, i) => {
    if (off.pressed[i] !== b.pressed) (b.pressed ? down : up).push(i)
  })
  if (moved.length === 1 && !down.length && !up.length) {
    const axis = moved[0],
      on = gp.axes[axis],
      start = off.axes[axis]
    if (![on, start].every((v) => Number.isFinite(v) && Math.abs(v) <= 1)) return
    return { button: -1, aux: { axis, reverse: on < start }, ends: { kind: 'axis', off: start, on } }
  }
  if (moved.length) return
  if (down.length === 1 && up.length === 1) return { button: down[0], ends: { kind: 'pair', offButton: up[0] } }
  if (down.length + up.length === 1)
    return { button: down[0] ?? up[0], ends: { kind: 'single', inverted: up.length === 1 } }
}
export function bindArm(m: Switches, binding: ArmBinding) {
  const { button, aux, ends } = binding
  assignSource(m, 'arm', button, aux)
  if (ends.kind === 'pair') {
    for (const k of commands) if (k !== 'arm' && m.buttons[k] === ends.offButton) assignSource(m, k, -1)
  }
  m.armEnds = ends
}
export function reverseArm(m: Switches) {
  const e = m.armEnds
  if (m.aux.arm) {
    m.aux.arm.reverse = !m.aux.arm.reverse
    if (e?.kind === 'axis') m.armEnds = { kind: 'axis', off: e.on, on: e.off }
  } else if (e?.kind === 'pair') {
    const on = m.buttons.arm
    m.buttons.arm = e.offButton
    e.offButton = on
  } else if (m.buttons.arm >= 0) {
    m.armEnds = { kind: 'single', inverted: !(e?.kind === 'single' && e.inverted) }
  }
}
export function validArm(m: Switches, buttons: number) {
  const e = m.armEnds
  if (e === undefined) return true
  if (!e || m.operation.arm !== 'latch') return false
  if (e.kind === 'axis')
    return (
      m.aux.arm?.reverse === e.on < e.off &&
      [e.on, e.off].every((x) => Number.isFinite(x) && Math.abs(x) <= 1) &&
      Math.abs(e.off - e.on) >= minTravel
    )
  if (m.buttons.arm < 0 || m.buttons.arm >= buttons || m.aux.arm) return false
  if (e.kind === 'single') return typeof e.inverted === 'boolean'
  return (
    e.kind === 'pair' &&
    Number.isSafeInteger(e.offButton) &&
    e.offButton >= 0 &&
    e.offButton < buttons &&
    !commands.some((k) => m.buttons[k] === e.offButton)
  )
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
  const e = k === 'arm' ? m.armEnds : undefined
  if (!a) {
    const b = gp.buttons[m.buttons[k]]
    if (typeof b?.pressed !== 'boolean') return -1
    if (e?.kind === 'pair') return b.pressed && gp.buttons[e.offButton]?.pressed === false ? 1 : -1
    return b.pressed !== (e?.kind === 'single' && e.inverted) ? 1 : -1
  }
  if (e?.kind === 'axis') {
    // Hysteresis in measured switch travel also handles 0..1 USB axes.
    // Intermediate positions, stale NaNs and missing channels fail closed.
    const raw = gp.axes[a.axis],
      t = (raw - e.off) / (e.on - e.off)
    if (!Number.isFinite(t) || Math.abs(raw) > 1) return -1
    if (t >= (old === 1 ? 0.62 : 0.77)) return 1
    return t <= 0.38 ? -1 : 0
  }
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
