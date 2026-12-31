import { clamp, track } from './math'
import { save, saved } from './mission'
import type { Controls, Phase } from './flight'
import { retractable, type Frame } from './fleet'
import { cold, neutral } from './aero'

export const axes = ['throttle', 'yaw', 'pitch', 'roll'] as const
export type Axis = (typeof axes)[number]
export const commands = ['arm', 'view', 'assist', 'reset', 'pause', 'fire', 'brake', 'flaps', 'gear'] as const
export type Action = (typeof commands)[number] | 'power' | 'help' | 'hud' | 'start' | 'fullscreen' | 'mute'
export type Channel = { axis: number; reverse: boolean; low: number; center: number; high: number }
export type Mapping = {
  dead: number
  expo: number
  channels: Record<Axis, Channel>
  buttons: Record<(typeof commands)[number], number>
  spring: boolean
}
export const binding: Record<string, Action> = {
  KeyB: 'power',
  KeyE: 'arm',
  KeyM: 'assist',
  KeyF: 'flaps',
  KeyL: 'gear',
  KeyC: 'view',
  KeyP: 'pause',
  Escape: 'pause',
  KeyR: 'reset',
  KeyH: 'help',
  KeyU: 'hud',
  KeyV: 'mute',
  Enter: 'start',
  KeyX: 'fullscreen',
  Space: 'fire',
  KeyG: 'brake',
}
const reserved = [
  ...Object.keys(binding),
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'Digit0',
  'Digit5',
  'ShiftLeft',
]
export const axisLabel = { throttle: '油门 / 总距', yaw: '偏航', pitch: '俯仰', roll: '横滚' }
export const buttonLabel = {
  arm: '解锁',
  view: '切换视角',
  assist: '自稳 / 手动',
  reset: '复位',
  pause: '暂停',
  fire: '发射',
  brake: '刹车',
  flaps: '襟翼',
  gear: '起落架',
}
export function defaultMap(buttons = Infinity): Mapping {
  const channel = (axis: number, reverse = false) => ({ axis, reverse, low: -1, center: 0, high: 1 })
  const mapping: Mapping = {
    dead: 0.06,
    expo: 0.24,
    spring: true,
    channels: { throttle: channel(1, true), yaw: channel(0), pitch: channel(3), roll: channel(2) },
    buttons: { arm: 0, view: 1, assist: 2, reset: 3, pause: 9, fire: 7, brake: 6, flaps: 4, gear: 5 },
  }
  for (const key of commands) if (mapping.buttons[key] >= buttons) mapping.buttons[key] = -1
  return mapping
}
export function pads(): Gamepad[] {
  try {
    return [...(navigator.getGamepads?.() ?? [])].filter(
      (g): g is Gamepad => !!g && g.connected && g.axes.length >= 4,
    )
  } catch {
    return []
  }
}
export const deviceKey = (gp: Gamepad) => gp.id + '|' + gp.axes.length + '|' + gp.buttons.length
export function loadProfile(gp: Gamepad): Mapping {
  const m = saved<Mapping>('pad.' + deviceKey(gp), defaultMap(gp.buttons.length))
  try {
    // Existing pilot mappings predate retracts. Don't steal an assigned button.
    if (m.buttons.gear === undefined) m.buttons.gear = Object.values(m.buttons).includes(5) ? -1 : 5
    for (const key of commands) if (m.buttons[key] >= gp.buttons.length) m.buttons[key] = -1
    if (validate(m, gp.axes.length) === '') return m
  } catch {
    /* Incomplete saved profile. */
  }
  return defaultMap(gp.buttons.length)
}
export function storeProfile(gp: Gamepad, m: Mapping) {
  return !validate(m, gp.axes.length) && save('pad.' + deviceKey(gp), m)
}
export function validate(m: Mapping, count: number) {
  const channels = axes.map((k) => m.channels[k])
  if (new Set(channels.map((c) => c.axis)).size !== 4) return '四个通道需要分配不同的轴'
  for (const key of axes) {
    const c = m.channels[key]
    if (!Number.isInteger(c.axis) || c.axis < 0 || c.axis >= count) return '请选择有效的轴'
    if (
      typeof c.reverse !== 'boolean' ||
      ![c.low, c.high, c.center].every((v) => Number.isFinite(v) && Math.abs(v) <= 1)
    )
      return '请检查通道标定值'
    if (!(c.high - c.low > 0.5 && c.center - c.low > 0.12 && c.high - c.center > 0.12))
      return axisLabel[key] + ' 行程不足，请重新采样'
  }
  const used = new Set<number>()
  for (const key of commands) {
    const code = m.buttons[key]
    if (!Number.isInteger(code) || code < -1) return '请检查按键分配'
    if (code === -1) continue
    if (used.has(code)) return '同一个按键只能分配给一个操作'
    used.add(code)
  }
  if (
    typeof m.spring !== 'boolean' ||
    !Number.isFinite(m.expo) ||
    !Number.isFinite(m.dead) ||
    !(m.expo >= 0 && m.expo <= 0.9 && m.dead >= 0 && m.dead <= 0.35)
  )
    return '请检查死区和曲线'
  return ''
}
export function normalized(raw: number, c: Channel, dead: number, expo: number) {
  const d = (raw - c.center) / Math.max(0.01, raw < c.center ? c.center - c.low : c.high - c.center)
  const x = clamp((Math.abs(d) - dead) / (1 - dead))
  return (c.reverse ? -1 : 1) * Math.sign(d) * x * (1 - expo + expo * x * x)
}
export function readSticks(gp: Pick<Gamepad, 'axes'>, m: Mapping) {
  const value = (key: Axis) => {
    const c = m.channels[key],
      throttle = key === 'throttle'
    return normalized(gp.axes[c.axis] ?? c.center, c, throttle && !m.spring ? 0 : m.dead, throttle ? 0 : m.expo)
  }
  return { throttle: (1 + value('throttle')) * 0.5, roll: value('roll'), yaw: value('yaw'), pitch: value('pitch') }
}
export class Calibration {
  readonly ranges: { low: number; center: number; high: number }[]
  constructor(center: readonly number[]) {
    this.ranges = center.map((c) => ({ low: c, center: c, high: c }))
  }
  sample(values: readonly number[]) {
    this.ranges.forEach((r, i) => {
      r.low = Math.min(r.low, values[i])
      r.high = Math.max(r.high, values[i])
    })
  }
  apply(m: Mapping) {
    for (const key of axes) {
      const c = m.channels[key]
      Object.assign(c, this.ranges[c.axis])
      if (key === 'throttle' && !m.spring) c.center = 0.5 * (c.low + c.high)
    }
  }
}

export type Device = 'keyboard' | 'touch' | 'gamepad'
export class Inputs {
  gp: Gamepad | null = null
  device: Device = matchMedia('(pointer:coarse)').matches ? 'touch' : 'keyboard'
  mapping = defaultMap()
  code = ''
  readonly keys = new Set<string>()
  readonly stick: Controls = cold()
  readonly touch = cold()
  firing = false
  touchFire = false
  private shotPressed = false
  trigger() {
    this.shotPressed = true
  }
  enabled = false
  private down = new Set<number>()
  private spare = new Set<number>()
  private initialized = false
  private hover = false
  private lastId = -1
  onCommand: (a: Action) => void = () => {}
  onDisconnect: () => void = () => {}
  onChange: () => void = () => {}

  constructor() {
    window.addEventListener('keydown', (ev) => {
      if (
        ev.defaultPrevented ||
        !this.enabled ||
        ev.altKey ||
        ev.metaKey ||
        ev.ctrlKey ||
        !reserved.includes(ev.code)
      )
        return
      if ((ev.target as Element)?.matches?.('input,select,textarea,[contenteditable=true]')) return
      ev.preventDefault()
      this.keys.add(ev.code)
      // A tap can start and finish between two RAF callbacks. Apply the
      // discrete command now, including when arming before the next frame.
      if (this.device === 'keyboard' && (ev.code === 'Digit0' || ev.code === 'Digit5')) {
        this.hover = ev.code === 'Digit5'
        this.stick.throttle = this.hover ? 0.5 : 0
      }
      if (!ev.repeat && binding[ev.code]) {
        if (binding[ev.code] === 'fire') this.trigger()
        else this.onCommand(binding[ev.code])
      }
    })
    window.addEventListener('keyup', (ev) => this.keys.delete(ev.code))
    window.addEventListener('blur', () => this.clear())
  }

  choose(gp: Gamepad) {
    this.gp = gp
    this.lastId = gp.index
    this.code = deviceKey(gp)
    this.mapping = loadProfile(gp)
    this.device = 'gamepad'
    this.initialized = false
    this.clear()
  }
  clear() {
    this.keys.clear()
    this.shotPressed = false
    this.touchFire = false
    this.touch.roll = this.touch.yaw = this.touch.pitch = 0
    this.firing = false
    this.down.clear()
    this.initialized = false
  }
  reset(frame: Frame, air: boolean, assist: boolean) {
    this.clear()
    this.hover = air
    Object.assign(this.stick, air ? neutral(frame) : cold(), {
      assist,
      flaps: false,
      brake: false,
      gearUp: air && retractable(frame),
    })
    Object.assign(this.touch, this.stick)
  }
  poll() {
    // Don't enumerate controllers on every keyboard or touch frame.
    if (this.device !== 'gamepad' && !this.gp) return
    // Two identical radios can coexist. A sibling must not take over an
    // airborne model when the selected USB/Bluetooth device disappears.
    const selected = pads().find((g) => g.index === this.lastId && this.code === deviceKey(g))
    if (this.device === 'gamepad' && this.gp && !selected) {
      this.gp = null
      this.clear()
      Object.assign(this.stick, cold(), { brake: false, flaps: false })
      this.onDisconnect()
    }
    const changed = this.gp?.index !== selected?.index
    this.gp = selected ?? null
    if (changed) this.onChange()
    if (this.device !== 'gamepad' || !this.gp) return
    const gp = this.gp
    const now = this.spare
    now.clear()
    for (const key of commands) {
      const id = this.mapping.buttons[key]
      if (!gp.buttons[id]?.pressed) continue
      now.add(id)
      if (this.enabled && this.initialized && !this.down.has(id)) {
        if (key === 'fire') this.trigger()
        else this.onCommand(key)
      }
    }
    this.spare = this.down
    this.down = now
    this.initialized = true
  }
  read(dt: number, frame: Frame, phase: Phase, onGround: boolean) {
    const s = this.stick,
      gp = this.gp
    const rotor = frame.kind !== 'wing'
    const k = (code: string) => Number(this.keys.has(code))
    const btn = (id: number) => this.down.has(id) && this.device === 'gamepad'
    s.brake = !!k('KeyG') || btn(this.mapping.buttons.brake)
    this.firing = this.shotPressed || !!k('Space') || btn(this.mapping.buttons.fire) || this.touchFire
    this.shotPressed = false
    if (this.device === 'gamepad' && !gp) {
      // Never repeat a last-known full-throttle or full-deflection packet.
      this.firing = false
      return Object.assign(s, phase === 'live' && !onGround ? neutral(frame) : cold(), {
        brake: false,
        flaps: false,
      })
    }
    if (this.device === 'gamepad' && gp) {
      const input = readSticks(gp, this.mapping)
      // A spring-return controller is centered on the ground. The pilot holds
      // the stick low through arming. Center then commands zero climb in assist.
      Object.assign(s, input)
    } else if (this.device === 'touch') {
      for (const key of axes) s[key] = this.touch[key]
    } else if (this.device === 'keyboard') {
      const gain = k('ShiftLeft') ? 1 : s.assist ? 0.72 : 0.51
      s.yaw = track(s.yaw, gain * (k('KeyD') - k('KeyA')), dt, 0.105)
      s.roll = track(s.roll, gain * (k('ArrowRight') - k('ArrowLeft')), dt, 0.13)
      s.pitch = track(s.pitch, gain * (k('ArrowDown') - k('ArrowUp')), dt, 0.13)
      if (phase === 'live' && rotor && s.assist) {
        if (k('KeyW')) this.hover = true
        if (onGround && k('KeyS')) this.hover = false
        const strength = k('ShiftLeft') ? 0.46 : 0.226
        const aim = this.hover ? 0.5 + strength * (k('KeyW') - k('KeyS')) : 0
        s.throttle = track(s.throttle, aim, dt, 0.098)
      } else {
        s.throttle = clamp(s.throttle + dt * (k('KeyW') - k('KeyS')) * (rotor ? 0.4 : 0.6))
      }
      if (k('Digit0')) {
        s.throttle = 0
        this.hover = false
      }
      if (k('Digit5')) {
        s.throttle = 0.5
        this.hover = true
      }
    }
    return s
  }
  bindTouch(root: HTMLElement, autoCenter: () => boolean) {
    for (const side of ['left', 'right']) {
      const node = root.querySelector<HTMLElement>('[data-stick="' + side + '"]')!
      const nub = node.querySelector<HTMLElement>('i')!
      let active = -1
      const left = side === 'left'
      const set = (x: number, y: number) => {
        if (left) {
          this.touch.yaw = x
          this.touch.throttle = (1 - y) / 2
        } else {
          this.touch.roll = x
          this.touch.pitch = y
        }
        nub.style.transform = 'translate(' + x * 108 + '%, ' + y * 108 + '%)'
      }
      const move = (e: PointerEvent) => {
        if (e.pointerId !== active) return
        const r = node.getBoundingClientRect()
        set(
          clamp((e.clientX - r.x - r.width / 2) / (r.width * 0.39), -1, 1),
          clamp((e.clientY - r.y - r.height / 2) / (r.height * 0.39), -1, 1),
        )
      }
      node.onpointerdown = (e) => {
        active = e.pointerId
        node.setPointerCapture(active)
        move(e)
      }
      node.onpointermove = move
      node.onlostpointercapture = (e) => {
        if (e.pointerId !== active) return
        active = -1
        set(0, left && !autoCenter() ? 1 - 2 * this.touch.throttle : 0)
      }
      set(0, left ? 1 - 2 * this.touch.throttle : 0)
    }
  }
}
