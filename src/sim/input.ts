import { commands, isCommand, keyFor, keyText, loadKeys, type KeyAction, type Action, type Command } from './keys'
import { SwitchBank, sourceLabel, validArm, type Switches } from './switches'
import type { FlightMode } from './rates'
export { commands, buttonLabel, type Action } from './keys'
import { clamp, track } from './math'
import { save, saved } from './mission'
import type { Controls, Phase } from './flight'
import { retractable, type Frame } from './fleet'
import { cold, neutral } from './aero'

export const axes = ['throttle', 'yaw', 'pitch', 'roll'] as const
export type Axis = (typeof axes)[number]
export type Channel = { axis: number; reverse: boolean; low: number; center: number; high: number }
export type Mapping = Switches & {
  dead: number
  expo: number
  channels: Record<Axis, Channel>
  spring: boolean
}
export const axisLabel = { throttle: '油门 / 总距', yaw: '偏航', pitch: '俯仰', roll: '横滚' }
export function defaultMap(buttons = Infinity): Mapping {
  const channel = (axis: number, reverse = false) => ({ axis, reverse, low: -1, center: 0, high: 1 })
  const mapping: Mapping = {
    dead: 0,
    expo: 0,
    aux: {},
    operation: {},
    spring: true,
    channels: { throttle: channel(1, true), yaw: channel(0), pitch: channel(3), roll: channel(2) },
    buttons: {
      arm: 0,
      view: 1,
      assist: 2,
      reset: 3,
      pause: 9,
      fire: 7,
      brake: 6,
      flaps: 4,
      gear: 5,
      power: 8,
      start: -1,
      angle: -1,
      horizon: -1,
      acro: -1,
      disarm: -1,
      recenter: -1,
      help: -1,
      hud: -1,
      airflow: -1,
      fullscreen: -1,
      mute: -1,
      transition: -1,
      sensor: -1,
      gimbalUp: -1,
      gimbalDown: -1,
    },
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
    // Pre-linear profiles used 6% deadband and sometimes 24% expo.
    // Preserve axis limits and switch assignments when migrating them.
    if (!m.spring || (m.dead === 0.06 && (m.expo === 0.24 || m.expo === 0))) m.dead = m.expo = 0
    m.aux ??= {}
    m.operation ??= {}
    for (const key of commands)
      if (m.buttons[key] === undefined || m.buttons[key] >= gp.buttons.length) m.buttons[key] = -1
    if (validate(m, gp.axes.length, gp.buttons.length) === '') return m
  } catch {
    /* Incomplete saved profile. */
  }
  return defaultMap(gp.buttons.length)
}
export function storeProfile(gp: Gamepad, m: Mapping) {
  return !validate(m, gp.axes.length, gp.buttons.length) && save('pad.' + deviceKey(gp), m)
}
const minimumTravel = 0.5
export function validateChannels(m: Mapping, count: number) {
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
    if (!(c.high - c.low > minimumTravel && c.center - c.low > 0.12 && c.high - c.center > 0.12))
      return axisLabel[key] + ' 行程不足，请重新采样'
  }
  return ''
}
export function validate(m: Mapping, count: number, buttons = Infinity) {
  if (!validArm(m, buttons)) return '请重新记录两段开关'
  const error = validateChannels(m, count)
  if (error) return error
  const taken = new Set(axes.map((k) => m.channels[k].axis))
  const used = new Set<number>()
  for (const key of commands) {
    const aux = m.aux[key],
      kind = m.operation[key] ?? 'press'
    if (
      kind !== 'press' &&
      !(kind === 'latch' && (key === 'arm' || key === 'assist' || key === 'transition')) &&
      !(key === 'assist' && kind === 'three' && aux)
    )
      return '请检查开关类型'
    if (aux) {
      if (
        !Number.isInteger(aux.axis) ||
        aux.axis < 0 ||
        aux.axis >= count ||
        typeof aux.reverse !== 'boolean' ||
        m.buttons[key] !== -1
      )
        return '请选择有效的轴'
      if (taken.has(aux.axis)) return '辅助开关不能与摇杆或其他开关共用同一轴'
      taken.add(aux.axis)
    }
    const code = m.buttons[key]
    if (!Number.isInteger(code) || code < -1 || code >= buttons) return '请检查按键分配'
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
    return normalized(gp.axes[c.axis] ?? c.center, c, m.spring ? m.dead : 0, throttle || !m.spring ? 0 : m.expo)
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
  apply(m: Mapping, mode: 'finish' | 'preview' = 'finish') {
    for (const key of axes) {
      const c = m.channels[key]
      const range = this.ranges[c.axis]
      if (key !== 'throttle' || m.spring) {
        Object.assign(c, range)
        continue
      }
      let { low, high } = range
      // A non-centering throttle starts at idle. Until it moves, both
      // observed ends coincide. A midpoint there would display 50%.
      // Borrow the opposite end only for the unsaved preview. Finishing
      // still requires real travel in the current calibration session.
      if (mode === 'preview' && high - low <= minimumTravel) {
        if (c.reverse) low = c.low
        else high = c.high
        if (high - low <= minimumTravel) continue
      }
      c.low = low
      c.high = high
      c.center = (low + high) * 0.5
    }
  }
}

export type Device = 'keyboard' | 'touch' | 'gamepad'
export class Inputs {
  gp: Gamepad | null = null
  device: Device = matchMedia('(pointer:coarse)').matches ? 'touch' : 'keyboard'
  mapping = defaultMap()
  code = ''
  keymap = loadKeys()
  readonly keys = new Set<KeyAction>()
  hint(k: KeyAction) {
    return (this.device === 'gamepad' && isCommand(k) && sourceLabel(this.mapping, k)) || keyText(this.keymap[k])
  }
  get armPosition() {
    return this.device === 'gamepad' &&
      this.gp &&
      this.mapping.operation.arm === 'latch' &&
      (this.mapping.buttons.arm >= 0 || this.mapping.aux.arm)
      ? this.bank.held('arm')
      : undefined
  }
  armThrottle() {
    if (this.device === 'gamepad') return this.gp ? readSticks(this.gp, this.mapping).throttle : 1
    return this.device === 'touch' ? this.touch.throttle : this.stick.throttle
  }
  setMode(mode: FlightMode, air: boolean, manualThrottle: number) {
    const s = this.stick
    if (this.device === 'keyboard' && air && s.assist !== (mode === 'angle')) {
      this.hover = true
      s.throttle = mode === 'angle' ? 0.5 : clamp(manualThrottle)
    }
    s.assist = mode === 'angle'
    s.horizon = mode === 'horizon' || undefined
  }
  readonly stick: Controls = cold()
  readonly touch = cold()
  firing = false
  touchFire = false
  private shotPressed = false
  trigger() {
    this.shotPressed = true
  }
  enabled = false
  private bank = new SwitchBank()
  private send = (key: Action) => {
    if (key === 'fire') this.trigger()
    else this.onCommand(key)
  }
  private hover = false
  private lastId = -1
  onCommand: (a: Action) => void = () => {}
  onDisconnect: () => void = () => {}
  onChange: () => void = () => {}

  constructor() {
    window.addEventListener('keydown', (ev) => {
      if (ev.defaultPrevented || !this.enabled || ev.altKey || ev.metaKey || ev.ctrlKey || !ev.code) return
      if ((ev.target as Element)?.matches?.('input,select,textarea,[contenteditable=true]')) return
      const k = keyFor(this.keymap, ev.code)
      if (!k) return
      ev.preventDefault()
      this.keys.add(k)
      // A tap can start and finish between two RAF callbacks. Apply the
      // discrete command now, including when arming before the next frame.
      if (this.device === 'keyboard' && (k === 'zero' || k === 'half')) {
        this.hover = k === 'half'
        this.stick.throttle = this.hover ? 0.5 : 0
      }
      if (!ev.repeat && isCommand(k)) this.send(k)
    })
    window.addEventListener('keyup', (ev) => {
      const k = keyFor(this.keymap, ev.code)
      if (k) this.keys.delete(k)
    })
    window.addEventListener('blur', () => this.clear())
  }

  choose(gp: Gamepad) {
    if (this.device !== 'gamepad' || gp.index !== this.lastId || deviceKey(gp) !== this.code) this.bank.clear()
    this.gp = gp
    this.lastId = gp.index
    this.code = deviceKey(gp)
    this.mapping = loadProfile(gp)
    this.device = 'gamepad'
    this.clear()
  }
  clear() {
    this.keys.clear()
    this.shotPressed = false
    this.touchFire = false
    this.touch.roll = this.touch.yaw = this.touch.pitch = 0
    this.firing = false
    this.bank.suspend()
  }
  reset(frame: Frame, air: boolean, assist: boolean) {
    this.clear()
    this.bank.clear()
    this.hover = air
    Object.assign(this.stick, air ? neutral(frame) : cold(), {
      assist,
      horizon: undefined,
      flaps: false,
      brake: false,
      gearUp: air && retractable(frame),
      cruise: frame.kind === 'wing' && frame.tiltrotor ? air : undefined,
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
    this.bank.sample(this.gp, this.mapping, this.enabled, this.send)
  }
  setCruise(cruise: boolean) {
    if (this.device === 'keyboard') {
      this.hover = true
      this.stick.throttle = 0.5
    }
    this.stick.cruise = cruise
  }
  read(dt: number, frame: Frame, phase: Phase, onGround: boolean) {
    const s = this.stick,
      gp = this.gp
    const flying = phase === 'live' || (frame.kind === 'heli' && (phase === 'hold' || phase === 'cut') && !onGround)
    const rotor = frame.kind !== 'wing' || (frame.tiltrotor && !s.cruise)
    const k = (code: KeyAction) => Number(this.keys.has(code))
    const btn = (id: Command) => this.device === 'gamepad' && this.bank.held(id)
    s.brake = !!k('brake') || btn('brake')
    this.firing = this.shotPressed || !!k('fire') || btn('fire') || this.touchFire
    this.shotPressed = false
    if (this.device === 'gamepad' && !gp) {
      // Never repeat a last-known full-throttle or full-deflection packet.
      this.firing = false
      return Object.assign(s, flying && !onGround ? neutral(frame) : cold(), {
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
      const gain = k('full') ? 1 : 0.72
      s.yaw = track(s.yaw, gain * (k('rightYaw') - k('leftYaw')), dt, 0.105)
      s.roll = track(s.roll, gain * (k('right') - k('left')), dt, s.assist ? 0.13 : 0.075)
      s.pitch = track(s.pitch, gain * (k('back') - k('forward')), dt, s.assist ? 0.13 : 0.075)
      if (flying && rotor && s.assist) {
        if (k('more')) this.hover = true
        if (onGround && k('less')) this.hover = false
        const strength = k('full') ? 0.46 : 0.226
        const aim = this.hover ? 0.5 + strength * (k('more') - k('less')) : 0
        s.throttle = track(s.throttle, aim, dt, 0.098)
      } else {
        s.throttle = clamp(s.throttle + dt * (k('more') - k('less')) * (rotor ? 0.4 : 0.6))
      }
      if (k('zero')) {
        s.throttle = 0
        this.hover = false
      }
      if (k('half')) {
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
