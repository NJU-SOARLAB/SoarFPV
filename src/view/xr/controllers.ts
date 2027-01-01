import { cold, neutral } from '../../sim/aero'
import type { Sticks } from '../../sim/arena'
import type { Frame } from '../../sim/fleet'
import type { Phase } from '../../sim/flight'
import type { Action } from '../../sim/keys'
import { clamp } from '../../sim/math'

export type XRThrottleMode = 'absolute' | 'incremental'
export type XRAction = Action | 'recenter'

export type XRInputContext = {
  frame: Frame
  phase: Phase | 'hold'
  onGround: boolean
  stick: Readonly<Sticks>
  paused?: boolean
}

export type XRControlSample = {
  sticks: Sticks | null
  actions: XRAction[]
  connected: boolean
  /** The selected pair has also passed the airborne neutral-stick check. */
  ready: boolean
  lost: boolean
  armThrottle: number
  firing: boolean
}

// XRSession.inputSources is iterable. XR pads have no reliable id/index and
// may be absent from navigator.getGamepads(). Keep the adapter DOM-independent.
type Pad = Pick<Gamepad, 'axes' | 'buttons' | 'connected' | 'mapping'>
export type XRControlSource = {
  readonly handedness: string
  readonly targetRayMode: string
  readonly hand?: unknown
  readonly gamepad?: Pad | null
  readonly profiles?: readonly string[]
}

// W3C xr-standard reserves axes 0/1 for a touchpad, even when absent.
// https://www.w3.org/TR/webxr-gamepads-module-1/#xr-standard-gamepad-mapping
function usable(source: XRControlSource) {
  const pad = source.gamepad
  if (source.targetRayMode !== 'tracked-pointer' || source.hand || !pad?.connected || pad.mapping !== 'xr-standard')
    return
  if (!(Math.abs(pad.axes[2]) <= 1 && Math.abs(pad.axes[3]) <= 1)) return
  return pad
}

function axis(value: number) {
  const magnitude = Math.abs(value)
  return magnitude <= 0.08 ? 0 : Math.sign(value) * clamp((magnitude - 0.08) / 0.92)
}

// The PICO 4 Ultra profile leaves button 2 empty. 4/5 are X/Y on the
// left, A/B on the right. Menu and system controls belong to the runtime.
// https://github.com/immersive-web/webxr-input-profiles/blob/main/packages/registry/profiles/pico/pico-4u.json
// Snapshot the six reserved slots in one mask per hand.
const trigger = 1 << 0,
  grip = 1 << 1,
  click = 1 << 3,
  primary = 1 << 4,
  secondary = 1 << 5
const rightShift = 6
const rightA = primary << rightShift
const rightB = secondary << rightShift
const bothGrips = grip | (grip << rightShift)
const triggers = trigger | (trigger << rightShift)
function buttons(pad: Pad, previous: number) {
  let bits = 0
  for (const i of [0, 1, 3, 4, 5]) {
    const button = pad.buttons[i]
    if (!button) continue
    const bit = 1 << i
    // Do not treat a touch as a press. Hysteresis also supports runtimes
    // reporting only analog pressure for the trigger or squeeze.
    if (button.pressed || (i < 2 && Number.isFinite(button.value) && button.value >= (previous & bit ? 0.45 : 0.75)))
      bits |= bit
  }
  return bits
}

function secondaryAction(frame: Frame): Action | undefined {
  if (frame.kind === 'wing') {
    if (frame.tiltrotor) return 'transition'
    return frame.engine === 'prop' ? 'flaps' : 'gear'
  }
  if (frame.kind === 'quad' && frame.cameraRig) return 'sensor'
}

/** One instance per XR session. Only an explicit source selection takes the sticks. */
export class XRControllers {
  private active = false
  private mode: XRThrottleMode = 'incremental'
  private left?: Pad
  private right?: Pad
  private previous = 0
  private blocked = 0
  private holdTime = 0
  private heldThrottle?: number
  private waitingForCenter = false

  get enabled() {
    return this.active
  }
  get throttleMode() {
    return this.mode
  }

  setEnabled(enabled: boolean) {
    if (this.active === enabled) return
    this.active = enabled
    this.reset()
  }

  setThrottleMode(mode: XRThrottleMode) {
    if (this.mode === mode) return
    this.mode = mode
    this.heldThrottle = undefined
  }

  reset() {
    this.left = this.right = undefined
    this.previous = this.blocked = this.holdTime = 0
    this.heldThrottle = undefined
    this.waitingForCenter = false
  }

  // Route an actual session 'select' to the caller's UI hit test. Gaze
  // alone does nothing. The tracked trigger is already sampled below.
  select(source: Pick<XRControlSource, 'targetRayMode'>) {
    return source.targetRayMode === 'gaze' || source.targetRayMode === 'transient-pointer'
  }

  private throttle(ctx: XRInputContext, vertical: number, seconds: number) {
    const { frame, phase, onGround, stick } = ctx
    const rotating = frame.kind === 'heli' && !onGround && (phase === 'hold' || phase === 'cut')
    const absolute = (1 - vertical) / 2
    const powered = phase === 'live' || rotating
    const hover = frame.kind !== 'wing' || (frame.tiltrotor && !stick.cruise)
    if (!powered || (hover && stick.assist) || this.mode === 'absolute') {
      this.heldThrottle = undefined
      return absolute
    }
    // Seed from the previous pilot command on an airborne mode change.
    // On the runway a spring returning to centre must not spin up the motor.
    const initial = onGround ? 0 : stick.throttle
    const old = this.heldThrottle ?? (Number.isFinite(initial) ? clamp(initial) : 0.5)
    this.heldThrottle = clamp(old - vertical * seconds * (hover ? 0.4 : 0.6))
    return this.heldThrottle
  }

  sample(sources: Iterable<XRControlSource>, dt: number, ctx: XRInputContext): XRControlSample {
    let left: Pad | undefined, right: Pad | undefined
    for (const source of sources) {
      const pad = usable(source)
      if (!pad) continue
      if (source.handedness === 'left' && (!left || pad === this.left)) left = pad
      if (source.handedness === 'right' && (!right || pad === this.right)) right = pad
    }
    if (left === right) right = undefined
    const result: XRControlSample = {
      sticks: null,
      actions: [],
      connected: !!left && !!right,
      ready: false,
      lost: false,
      armThrottle: 1,
      firing: false,
    }
    if (!this.active) return result
    const { frame, phase, onGround, stick } = ctx
    const fallback = () => ({
      ...(!onGround ? neutral(frame) : cold()),
      gearUp: stick.gearUp,
      flaps: stick.flaps,
      cruise: stick.cruise,
      brake: false,
    })
    if (!left || !right) {
      result.lost = !!this.left
      this.reset()
      result.sticks = fallback()
      return result
    }
    const fresh = left !== this.left || right !== this.right
    const seconds = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0
    const raw = buttons(left, this.previous) | (buttons(right, this.previous >> rightShift) << rightShift)
    if (fresh) {
      result.lost = !!this.left
      this.left = left
      this.right = right
      this.heldThrottle = undefined
      this.holdTime = 0
      this.waitingForCenter = !onGround
      this.blocked = raw
    }
    // Remember values, not buttons: WebXR mutates the same live Gamepad
    // object. A reconnect, pause or session restart requires release first.
    if (ctx.paused || this.waitingForCenter) this.blocked |= raw & ~click
    this.blocked &= raw
    const down = raw & ~this.blocked
    const edge = down & ~this.previous
    this.previous = raw
    const yaw = axis(left.axes[2]),
      vertical = axis(left.axes[3])
    const roll = axis(right.axes[2]),
      pitch = axis(right.axes[3])
    if (yaw === 0 && vertical === 0 && roll === 0 && pitch === 0) this.waitingForCenter = false
    result.ready = !this.waitingForCenter

    if (edge & click && (!ctx.paused || result.ready)) result.actions.push('pause')
    if (ctx.paused || this.waitingForCenter) {
      this.holdTime = 0
      result.sticks = fallback()
      return result
    }
    const heldReset = down & (click << rightShift)
    const recenter = (down & bothGrips) === bothGrips
    const arm = edge & rightA
    const armed = phase === 'live' || phase === 'start'
    const bailout = phase === 'hold' && frame.kind === 'heli' && !onGround
    result.armThrottle = (1 - vertical) / 2
    // At most one discrete action per frame. A simultaneous menu, reset
    // or mode press must never arm an aircraft.
    if (arm && armed) result.actions = ['disarm']
    else if (!result.actions.length) {
      if (recenter) {
        if (edge & bothGrips) result.actions.push('recenter')
      } else if (heldReset) {
        const elapsed = this.holdTime + seconds
        if (this.holdTime < 1 && elapsed >= 1 - 1e-9) {
          result.actions.push('reset')
          this.holdTime = 1
        } else this.holdTime = elapsed
      } else if (edge & rightB) result.actions.push('assist')
      else if (edge & primary) result.actions.push('view')
      else if (edge & secondary) {
        const action = secondaryAction(frame)
        if (action) result.actions.push(action)
      } else if (
        arm &&
        raw === rightA &&
        phase !== 'cut' &&
        phase !== 'crashed' &&
        (result.armThrottle <= 0.04 || bailout)
      )
        result.actions.push('arm')
    }
    if (!heldReset || recenter) this.holdTime = 0
    const allowTriggers = !recenter && !heldReset && result.actions.length === 0
    if (!allowTriggers) this.blocked |= down & triggers
    result.firing = phase === 'live' && allowTriggers && !!(down & (trigger << rightShift))
    result.sticks = {
      throttle: this.throttle(ctx, vertical, seconds),
      yaw,
      roll,
      pitch,
      assist: stick.assist,
      horizon: stick.horizon,
      cruise: stick.cruise,
      gearUp: stick.gearUp,
      flaps: stick.flaps,
      brake: allowTriggers && !!(down & trigger),
    }
    return result
  }
}
