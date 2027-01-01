import type { Action, Inputs } from '../../sim/input'
import type { PerspectiveCamera } from 'three'
import type { Flight } from '../../sim/flight'
import { tr } from '../../ui/i18n'
import type { HeadsetOptions } from '../../ui/headset'
import type { FlightRenderer } from '../gpu'
import { createOutput } from './layer'
import { XRStats } from './stats'
import { prepareStereo, Stereo, type StereoPlan } from './stereo'
import { XRControllers, type XRControlSample } from './controllers'
import type { XRMenuAction } from './instruments'

export type XRHooks = {
  draw: (now: number, pose: XRViewerPose) => void
  choose: (action: XRMenuAction) => void
  pause: (reason?: string) => void
  act: (action: Action) => void
  exit: (error?: unknown) => void
}

/** Owns the XR animation clock and input sources for one immersive session. */
export class Headset {
  static readonly prepare = prepareStereo
  readonly stereo: Stereo
  readonly stats = new XRStats()
  private frame = 0
  private disposed = false
  ending = false
  private awaitingPose?: number
  private readonly controls = new XRControllers()
  private menuClick = false
  private inputTick = 0
  private readonly seen = new WeakMap<Gamepad, number>()
  sample?: XRControlSample
  menu = false
  reason?: string
  readonly transport: string
  private constructor(
    readonly session: XRSession,
    private space: XRReferenceSpace,
    renderer: FlightRenderer,
    base: PerspectiveCamera,
    readonly config: HeadsetOptions,
    private hooks: XRHooks,
    prepared?: StereoPlan,
  ) {
    this.controls.setEnabled(config.source === 'hands')
    this.controls.setThrottleMode(config.throttle)
    const output = createOutput(session, renderer.device, base.near, base.far)
    this.transport = output.label
    try {
      this.stereo = new Stereo(renderer, output, prepared)
    } catch (e) {
      output.release()
      throw e
    }
    session.addEventListener('end', this.finish)
    session.addEventListener('visibilitychange', this.visibility)
    session.addEventListener('select', this.select)
    space.addEventListener('reset', this.recenter)
  }
  static async start(
    session: XRSession,
    renderer: FlightRenderer,
    camera: PerspectiveCamera,
    config: HeadsetOptions,
    hooks: XRHooks,
    prepared?: StereoPlan,
  ) {
    const space = await session.requestReferenceSpace('local')
    const headset = new Headset(session, space, renderer, camera, config, hooks, prepared)
    // Request a supported headset refresh rate only. Device policy retains
    // the final say. Never substitute a monitor RAF for an XR display tick.
    const rate = Array.from(session.supportedFrameRates ?? [])
      .filter((x) => x <= 120 && x >= 72)
      .sort((a, b) => b - a)[0]
    if (rate && rate !== session.frameRate && session.updateTargetFrameRate)
      void session.updateTargetFrameRate(rate).catch(() => {})
    return headset
  }
  run() {
    this.frame = this.session.requestAnimationFrame(this.draw)
  }
  get sticks() {
    return this.controls.enabled
  }
  get translation() {
    return this.config.travel === 'full' ? 0.35 : this.config.travel === 'seated' ? 0.08 : 0
  }
  recenter = () => {
    this.stereo.rig.recenter()
    this.stereo.invalidate()
  }
  setMenu(show: boolean, reason?: string) {
    this.menu = show
    this.reason = reason
    this.stereo.invalidate()
    this.menuClick = true
    if (show) this.stats.measure(0, false, true)
  }
  poll(dt: number, a: Flight, c: Inputs) {
    const sample = (this.sample = this.controls.sample(this.session.inputSources, dt, {
      frame: a.f,
      phase: a.phase,
      onGround: a.dyn.onGround,
      stick: c.stick,
      paused: this.menu,
    }))
    if (sample.lost && !this.menu) this.hooks.pause(tr('VR 手柄已断开'))
    for (const action of sample.actions) {
      if (action === 'recenter') this.recenter()
      else this.hooks.act(action)
    }
    // Some headset browsers do not dispatch select for a gamepad. Check
    // the xr-standard trigger as well, with a release across menu entry.
    const tick = ++this.inputTick
    let down = false,
      heldOnConnect = false
    for (let i = 0; i < this.session.inputSources.length; i++) {
      const source = this.session.inputSources[i]
      const pad = source.gamepad
      if (
        !source.hand &&
        source.targetRayMode === 'tracked-pointer' &&
        pad?.connected &&
        pad.mapping === 'xr-standard'
      ) {
        const trigger = pad.buttons[0]
        if (trigger?.pressed || trigger?.value > (this.menuClick ? 0.45 : 0.8)) {
          down = true
          if (this.seen.get(pad) !== tick - 1) heldOnConnect = true
        }
        this.seen.set(pad, tick)
      }
    }
    if (this.menu && down && !this.menuClick && !heldOnConnect && this.stereo.hover)
      this.hooks.choose(this.stereo.hover)
    this.menuClick = down
    return sample
  }
  private select = (event: XRInputSourceEvent) => {
    if (this.awaitingPose !== undefined || this.session.visibilityState !== 'visible') return
    if (this.controls.select(event.inputSource)) {
      if (this.menu) {
        if (this.stereo.hover) this.hooks.choose(this.stereo.hover)
      } else this.hooks.pause()
    }
  }
  private visibility = () => {
    if (this.session.visibilityState !== 'visible' && !this.menu) this.hooks.pause()
    if (this.session.visibilityState === 'visible') {
      this.awaitingPose = undefined
      this.inputTick++
      this.stereo.invalidate()
    }
  }
  private draw = (now: number, frame: XRFrame) => {
    if (this.disposed || this.ending) return
    try {
      this.run()
      if (this.session.visibilityState === 'hidden') return
      const pose = frame.getViewerPose(this.space)
      if (!pose || !this.stereo.acquire(pose)) {
        this.awaitingPose ??= now
        this.inputTick++
        if (now - this.awaitingPose >= 250 && !this.menu) this.hooks.pause(tr('等待头显追踪'))
        if (now - this.awaitingPose >= 5000) this.end(new Error(tr('头显未返回双眼位姿')))
        return
      }
      this.awaitingPose = undefined
      try {
        this.hooks.draw(now, pose)
      } finally {
        this.stereo.discardFrame()
      }
    } catch (e) {
      this.end(e)
    }
  }
  private failure?: unknown
  end(error?: unknown) {
    if (this.disposed || this.ending) return
    this.ending = true
    this.failure = error
    this.session.cancelAnimationFrame(this.frame)
    void this.session.end().then(this.finish, this.finish)
  }
  private finish = () => {
    if (this.disposed) return
    this.release()
    this.hooks.exit(this.failure)
  }
  private release() {
    this.disposed = true
    this.session.cancelAnimationFrame(this.frame)
    this.session.removeEventListener('end', this.finish)
    this.session.removeEventListener('visibilitychange', this.visibility)
    this.session.removeEventListener('select', this.select)
    this.space.removeEventListener('reset', this.recenter)
    this.controls.reset()
    this.stereo.dispose()
  }
  dispose() {
    if (this.disposed) return
    this.release()
    if (!this.ending) void this.session.end().catch(() => {})
  }
}
