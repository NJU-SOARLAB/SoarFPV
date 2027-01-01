import {
  flightMode,
  collectivePosition,
  pitchLimit,
  throttlePosition,
  tuneSticks,
  type FlightMode,
  type Tune,
} from '../sim/rates'
import { tuneFor } from '../ui/common'
import { tr } from '../ui/i18n'
import * as T from 'three/webgpu'
import { FlightRenderer } from './gpu'
import type { ArenaClient, ArenaEvent } from '../net/client'
import { Inputs, type Action } from '../sim/input'
import { STEP, surfaceHeight, type Flight } from '../sim/flight'
import { idleRotor, isTiltrotor, retractable } from '../sim/fleet'
import { neutral } from '../sim/aero'
import { Mission, type Solo } from '../sim/mission'
import { FrameQueue } from './frame-queue'
import { clamp } from '../sim/math'
import { Site } from '../world/site'
import { $, notify, prefs, savePrefs, views, fullscreen, type CameraMode } from '../ui/common'
import { colours } from '../ui/lobby'
import { Aircraft } from './models'
import { Stage } from './scene'
import { opticalPass } from './optics'
import { disposeTree } from './studio'
import { Observer } from './camera'
import { Feedback } from './feedback'
import { flightShell, instrumentText, translateFlightShell } from './flight-ui'
import { Instruments, stall } from './hud'
import { EngineSound } from './sound'

export type Menu = 'pause' | 'help' | 'crash' | 'result' | 'timeout' | 'lost' | 'settings' | 'controls'
const navColour = 0x41dffc
export class Game {
  readonly tuning: Tune
  readonly renderer: FlightRenderer
  readonly scene: Stage
  readonly camera: Observer
  readonly aircraft: Aircraft
  private ghost?: Aircraft
  readonly remote = new Map<string, Aircraft>()
  private environment?: T.CubeRenderTarget
  private lens?: ReturnType<typeof opticalPass>
  private readonly timer?: T.GPUTimer
  private readonly feedback = new Feedback()
  private readonly goals = new T.Group()
  readonly audio?: EngineSound
  readonly hud: Instruments
  readonly aiming: boolean
  readonly canvas: HTMLCanvasElement
  private resize: ResizeObserver
  ship!: Flight
  mission?: Mission
  ready = false
  paused = false
  disposed = false
  private last = 0
  private tickAccum = 0
  private tickUi = 0
  private hit = 0
  private damage = 0
  private gateFx = 0
  readonly frames = new FrameQueue()
  private lastHealth = 100
  private touchBrake = false
  private menuOpen = false
  private goal = -1
  private lastView: CameraMode = prefs.camera
  private readonly sightline = new T.Vector3()
  private first = true
  private frameHandle = 0
  onVolume: () => void = () => {}
  onMenu: (menu: Menu) => void = () => {}
  onDeviceLost: () => void = () => {}

  constructor(
    device: GPUDevice,
    readonly site: Site,
    readonly controls: Inputs,
    readonly mode: Solo,
    readonly net?: ArenaClient,
    ctx?: AudioContext,
  ) {
    this.tuning = tuneFor(site.frame)
    const type = net?.state?.mode ?? mode
    site.activeCourse = type === 'race' || type === 'trial'
    this.aiming = type === 'battle' || type === 'target'
    $('#app').innerHTML = flightShell()
    this.canvas = $<HTMLCanvasElement>('#view')
    this.renderer = new FlightRenderer(device, this.canvas, prefs.quality)
    if (device.features.has('timestamp-query')) this.timer = new T.GPUTimer(this.renderer)
    this.scene = new Stage(site, prefs.quality, site.activeCourse)
    this.camera = new Observer(site, this.canvas)
    this.hud = new Instruments($<HTMLCanvasElement>('#hud'), site)
    this.aircraft = new Aircraft(site.frame, net?.me ? colours[net.me.slot] : site.frame.paint)
    this.scene.add(this.aircraft, this.feedback, this.goals)
    if (ctx) this.audio = new EngineSound(ctx, site.frame, site.indoor)
    this.resize = new ResizeObserver(() => this.size())
    this.resize.observe(this.canvas)
    this.renderer.onDeviceLost = this.lost
    if (net) net.onEvent = (ev) => this.netEvent(ev)
    this.reset()
    this.size()
  }
  private lost = () => {
    if (this.disposed) return
    this.onDeviceLost()
  }
  private size() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    if (!w || !h) return
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    const dpi = prefs.quality === 'high' ? devicePixelRatio : Math.min(devicePixelRatio, 1.15)
    const limit = prefs.quality === 'high' ? Infinity : prefs.quality === 'low' ? 1100 : 1920
    this.renderer.setPixelRatio(Math.min(dpi, limit / w))
    this.renderer.setSize(w, h, false)
    this.hud.resize(w, h)
  }
  async launch(progress?: (message: string, done?: number, total?: number) => void) {
    this.scene.assets.add(this.aircraft.ready)
    if (this.ghost) this.scene.assets.add(this.ghost.ready)
    for (const model of this.remote.values()) this.scene.assets.add(model.ready)
    // A reflection probe needs just the HDR sky (or the procedural room).
    // Submit it while the remaining texture and model uploads are pending.
    const reflections = Promise.all([this.renderer.prepare(), this.scene.assets.skyReady()]).then(() => {
      if (this.disposed) return
      this.environment = this.scene.probe(this.renderer)
      this.scene.environment = this.environment.texture
    })
    await Promise.all([
      reflections,
      this.scene.assets.ready((done, total) => {
        if (!this.disposed) progress?.(tr('加载模型与材质'), done, total)
      }),
    ])
    if (this.disposed) return
    this.scene.freezeScenery()
    progress?.(tr('编译 WebGPU 着色器'))
    this.camera.follow(this.ship, 0, prefs, this.aiming)
    this.scene.update(this.camera, 0)
    this.scene.cull(this.renderer)
    this.lens = opticalPass(this.renderer, this.scene, this.camera, prefs.upscale, prefs.temporal)
    this.renderer.compilationProgress = ({ loaded, total }) => {
      if (progress && !this.disposed && (loaded === total || loaded % 4 === 0))
        progress(tr('编译 WebGPU 着色器'), loaded, total)
    }
    try {
      await this.lens.compile()
    } finally {
      this.renderer.compilationProgress = undefined
    }
    if (this.disposed) return
    progress?.(tr('准备首帧和飞行仪表'))
    this.lens.render(this.ship)
    await this.renderer.device.queue.onSubmittedWorkDone()
    if (this.disposed) return
    this.ready = true
    this.controls.enabled = !this.paused
    this.frameHandle = requestAnimationFrame(this.loop)
  }
  refreshTouch() {
    const root = $('#virtual')
    root.hidden = this.controls.device !== 'touch'
    if (root.hidden) return
    this.controls.bindTouch(
      root,
      () =>
        (this.ship.f.kind !== 'wing' || (isTiltrotor(this.ship.f) && !this.controls.stick.cruise)) &&
        prefs.assist &&
        this.ship.phase === 'live',
    )
    const trigger = $<HTMLButtonElement>('[data-hold=fire]')
    const brake = $<HTMLButtonElement>('[data-hold=brake]')
    trigger.hidden = !this.aiming
    brake.hidden = this.aiming || this.ship.f.kind !== 'wing'
    for (const b of [trigger, brake]) {
      b.onpointerdown = (e) => {
        b.setPointerCapture(e.pointerId)
        if (b === trigger) {
          this.controls.touchFire = true
          this.controls.trigger()
        } else this.touchBrake = true
      }
      b.onlostpointercapture = () => {
        this.controls.touchFire = false
        this.touchBrake = false
      }
    }
  }
  reset() {
    if (this.net) {
      this.ship = this.site.airborne()
      this.netSync(0)
    } else {
      const air = this.mode === 'target' || (this.mode === 'free' && prefs.air)
      this.ship = this.mode === 'trial' ? this.site.race() : air ? this.site.airborne() : this.site.cold()
      this.mission = new Mission(this.site, this.mode, this.ship)
      if (this.mode === 'trial' && prefs.ghost && this.mission.record?.ghost && !this.ghost) {
        this.ghost = new Aircraft(this.ship.f, '#57faff', true)
        this.scene.add(this.ghost)
      }
    }
    this.controls.reset(this.site.frame, this.ship.flown, prefs.assist)
    this.syncMode(flightMode(prefs, this.ship.f))
    this.refreshTouch()
    this.goal = -1
    this.damage = this.gateFx = this.hit = this.tickAccum = this.tickUi = 0
    this.lastHealth = 100
    this.touchBrake = false
    this.camera.reset()
    this.feedback.update(5)
    this.setTargets()
    this.last = 0
    this.frames.reset()
  }
  private setTargets() {
    if (!this.mission) return
    disposeTree(this.goals)
    this.goals.clear()
    this.goal = this.mission.index
    if (this.mode === 'target')
      for (const t of this.mission.targets) {
        if (t.done) continue
        const sphere = new T.Mesh(
          new T.SphereGeometry(t.r, 32, 22),
          new T.MeshStandardMaterial({ color: 0xff4821, emissive: 0xa62909, roughness: 0.27 }),
        )
        sphere.position.copy(t.p)
        const m = new T.MeshBasicMaterial({ color: 0xffef9b })
        for (let i = 0; i < 3; i++) {
          const ring = new T.Mesh(new T.TorusGeometry(t.r, 0.048 * t.r, 6, 36), m)
          ring.rotation.set(i === 0 ? 1.57 : 0, i === 1 ? 1.57 : 0, 0)
          sphere.add(ring)
        }
        this.goals.add(sphere)
      }
    if (this.mode === 'school' && this.mission.task) {
      const t = this.mission.task,
        r = t.radius
      const ring = new T.Mesh(
        new T.TorusGeometry(r, r * 0.023, 8, 56),
        new T.MeshBasicMaterial({ color: navColour, toneMapped: false }),
      )
      ring.position.copy(t.goal)
      const verticalTarget =
        this.site.frame.kind !== 'wing' || (isTiltrotor(this.site.frame) && t.stage !== 'cruise')
      if (verticalTarget || t.land) ring.rotation.x = Math.PI / 2
      if (t.land) ring.position.y = 0.055
      const glow = new T.Mesh(
        new T.SphereGeometry(r, 24, 12),
        new T.MeshBasicMaterial({ color: navColour, transparent: true, opacity: 0.13, depthWrite: false }),
      )
      glow.position.copy(ring.position)
      this.goals.add(ring, glow)
      if (verticalTarget && !t.land && t.stage !== 'brake') {
        // Intersecting hoops locate the actual training volume. A plumb
        // line and concentric floor mark show the target's footprint.
        const base = surfaceHeight(this.site, t.goal.x, t.goal.z) + 0.009
        const hoopMaterial = new T.MeshBasicMaterial({
          color: navColour,
          transparent: true,
          opacity: 0.6,
          depthWrite: false,
        })
        const makeHoop = (radius: number, height: number, width: number) => {
          const item = new T.Mesh(new T.TorusGeometry(radius, width, 6, 64), hoopMaterial)
          item.position.set(t.goal.x, height, t.goal.z)
          this.goals.add(item)
          return item
        }
        makeHoop(r, t.goal.y, r * 0.009)
        makeHoop(r, t.goal.y, r * 0.009).rotation.y = Math.PI / 2
        makeHoop(r, base, 0.008).rotation.x = Math.PI / 2
        makeHoop(r * 0.32, base, 0.007).rotation.x = Math.PI / 2
        const center = new T.Mesh(new T.SphereGeometry(0.068, 16, 8), ring.material)
        center.position.copy(t.goal)
        this.goals.add(center)
        for (let y = base + 0.07; y < t.goal.y - 0.1; y += 0.3) {
          const stem = new T.Mesh(new T.CylinderGeometry(0.012, 0.012, 0.15, 5), ring.material)
          stem.position.set(t.goal.x, y, t.goal.z)
          this.goals.add(stem)
        }
      }
    }
  }
  translate() {
    translateFlightShell()
    instrumentText(this.ship, this.controls, this.mission, this.net)
  }
  private syncMode(mode: FlightMode) {
    const { f, dyn } = this.ship
    const output =
      f.kind === 'quad' ? (dyn.rotor - idleRotor(f)) / (1 - idleRotor(f)) : (dyn.collective + 0.55) / 1.55
    const manual =
      f.kind === 'heli'
        ? collectivePosition(dyn.collective * pitchLimit, this.tuning.collective, this.controls.stick.throttle)
        : throttlePosition(output, this.tuning)
    this.controls.setMode(mode, f.kind !== 'wing' && !dyn.onGround, manual)
    if (
      mode !== 'angle' &&
      f.kind !== 'wing' &&
      !dyn.onGround &&
      this.controls.device === 'keyboard' &&
      this.ship.time === 0
    )
      this.controls.stick.throttle = clamp(manual)
  }
  resume() {
    // Reconfigure only post processing. Preserve world, craft, bindings,
    // room and lesson state when switching AA or scale from the pause menu.
    const active = this.lens?.resolution
    if (
      active &&
      (active.upscale !== prefs.upscale || active.temporal !== (this.scene.quality !== 'low' && prefs.temporal))
    ) {
      const next = opticalPass(this.renderer, this.scene, this.camera, prefs.upscale, prefs.temporal)
      this.lens?.dispose()
      this.lens = next
    }
    this.paused = this.menuOpen = false
    this.controls.enabled = this.ready
    this.controls.clear()
    this.syncMode(flightMode(prefs, this.ship.f))
    this.last = 0
    this.frames.reset()
    this.refreshTouch()
  }
  pause(menu: Menu) {
    if (this.disposed) return
    this.menuOpen = true
    this.paused = !this.net
    this.controls.clear()
    this.controls.enabled = false
    this.audio?.volume(0)
    this.onMenu(menu)
  }
  act(cmd: Action) {
    const a = this.ship,
      s = this.controls.stick
    if (cmd === 'pause') return this.pause('pause')
    if (cmd === 'help') return this.pause('help')
    if (cmd === 'reset') {
      if (this.net) {
        this.net.reset()
        return
      }
      this.reset()
      return
    }
    if (this.net && ['start', 'power', 'arm', 'disarm', 'armOn'].includes(cmd)) {
      notify(tr('联机由服务器统一解锁'), 1.5)
      return
    }
    switch (cmd) {
      case 'power':
        a.power()
        this.audio?.event('switch')
        break
      case 'disarm':
      case 'armOn':
      case 'start':
      case 'arm': {
        const live = a.phase === 'live' || a.phase === 'start' || a.armPending
        if (cmd === 'disarm' || (cmd === 'arm' && live)) {
          a.disarm()
          this.audio?.event('switch')
          notify(tr('动力已上锁'), 1.2)
        } else if (!live) {
          const throttle = this.controls.armThrottle()
          if (!Number.isFinite(throttle) || throttle > 0.04) {
            if (a.phase === 'off') a.power()
            notify(tr('油门归零后重新解锁'), 1.6)
          } else {
            a.arm(throttle)
            this.audio?.event('switch')
          }
        }
        break
      }
      case 'transition':
      case 'wingMode':
      case 'hoverMode': {
        if (!isTiltrotor(a.f)) return
        const request = cmd === 'transition' ? !s.cruise : cmd === 'wingMode'
        if (request === !!s.cruise) return
        if (request && (a.phase !== 'live' || a.agl < 2.1)) {
          notify(tr('先垂直爬升到 2.1 m 以上，再切换巡航'))
          return
        }
        this.controls.setCruise(request)
        this.audio?.event('switch')
        notify(tr(request ? '正向转换 · 保持净空' : '反向转换 · 留出减速距离'), 1.45)
        break
      }
      case 'sensor':
      case 'gimbalUp':
      case 'gimbalDown': {
        const f = a.f
        if (f.kind !== 'quad' || !f.cameraRig) return
        if (cmd === 'sensor') prefs.rig = (prefs.rig + 1) % (f.cameraRig === 'array' ? 5 : 2)
        else if (f.cameraRig === 'gimbal')
          prefs.tilt = clamp((prefs.tilt ?? f.tilt) + (cmd === 'gimbalUp' ? 5 : -5), -90, 45)
        prefs.camera = 'fpv'
        this.audio?.event('switch')
        break
      }
      case 'view': {
        const modes = Object.keys(views) as CameraMode[]
        prefs.camera = modes[(modes.indexOf(prefs.camera) + 1) % modes.length]
        break
      }
      case 'fullscreen':
        void fullscreen()
        break
      case 'angle':
      case 'horizon':
      case 'acro':
      case 'assist': {
        const request = cmd === 'assist' ? (s.assist ? 'acro' : 'angle') : cmd
        const next = request === 'horizon' && a.f.kind !== 'quad' ? 'angle' : request
        if (next === flightMode(s, a.f)) return
        prefs.assist = next === 'angle'
        prefs.horizon = next === 'horizon'
        this.syncMode(next)
        notify(
          next === 'angle'
            ? tr('自稳辅助')
            : next === 'horizon'
              ? 'HORIZON · ' + tr('半自稳')
              : a.f.kind === 'quad'
                ? 'ACRO · ' + tr('角速度模式')
                : tr('手动操纵'),
          1.3,
        )
        this.audio?.event('switch')
        break
      }
      case 'gear':
        if (retractable(a.f)) {
          if (a.dyn.onGround || !a.flown) {
            notify(tr('地面锁定，起飞后才能收轮'), 1.7)
            break
          }
          s.gearUp = !s.gearUp
          notify(s.gearUp ? tr('正在收起起落架') : tr('正在放下起落架'), 1.5)
        }
        break
      case 'flaps':
        if (a.f.kind === 'wing') {
          s.flaps = !s.flaps
          notify(s.flaps ? tr('襟翼放下') : tr('襟翼收回'), 1.3)
        }
        break
      case 'mute':
        prefs.muted = !prefs.muted
        this.onVolume()
        notify(prefs.muted ? tr('已静音') : tr('已开启声音'), 1.2)
        break
      case 'hud':
        prefs.hud = !prefs.hud
        break
    }
    savePrefs()
    this.tickUi = 0
  }
  private netEvent(ev: ArenaEvent) {
    const self = ev.id === this.net!.id
    if (ev.type === 'shot') {
      const from = new T.Vector3(...ev.from),
        to = new T.Vector3(...ev.to)
      from.lerp(to, Math.min(0.28, 0.73 / Math.max(1, to.distanceTo(from))))
      this.feedback.shot(from, to, !!ev.hit, self ? undefined : '#ff8155')
      if (self) {
        this.audio?.event('shot')
        if (ev.hit) {
          this.hit = 0.24
          this.audio?.event('hit')
        }
      } else if (this.audio) {
        const relative = this.sightline.fromArray(ev.from).applyMatrix4(this.camera.matrixWorldInverse)
        const distance = relative.length()
        this.audio.remoteShot(relative.x / Math.max(0.01, distance), distance)
      }
    }
    if (ev.type === 'down') {
      this.feedback.impact(new T.Vector3(...ev.p), this.ship.f.span * 2)
      if (self) this.audio?.event('impact')
    }
    if (ev.type === 'respawn' && self) {
      this.controls.reset(this.site.frame, true, prefs.assist)
      this.syncMode(flightMode(prefs, this.ship.f))
      this.refreshTouch()
      this.camera.reset()
    }
    if (ev.type === 'gate' && self) {
      this.gateFx = 0.65
      this.audio?.event('gate')
    }
  }
  private netSync(dt: number) {
    const net = this.net,
      room = net?.state
    if (!net || !room) return
    const a = this.ship,
      me = net.me!
    if (me.health < this.lastHealth) {
      this.damage = 0.47
      this.audio?.event('damage')
      this.vibrate(0.56)
    }
    this.lastHealth = me.health
    for (const player of room.players) {
      const pose = net.sample(player.id) ?? player.pose
      if (player.id === net.id) {
        a.pos.fromArray(pose.p)
        a.vel.fromArray(pose.v)
        a.q.fromArray(pose.q)
        a.dyn.rotor = pose.rpm
        if (pose.motors) for (let i = 0; i < 4; i++) a.dyn.motors[i] = pose.motors[i]
        if (pose.surfaces) a.dyn.surfaces.fromArray(pose.surfaces)
        a.dyn.flap = pose.flap ?? 0
        a.dyn.gear = pose.gear ?? 1
        a.dyn.collective = pose.collective ?? 0
        a.dyn.nacelle = pose.nacelle ?? 0
        a.dyn.cruise = pose.cruise ?? false
        a.dyn.separation = pose.separation ?? 0
        a.dyn.load = pose.load ?? 1
        a.dyn.power = pose.power ?? 0
        a.dyn.energy = pose.energy
        a.dyn.omega.fromArray(pose.w)
        a.dyn.bodyAir.copy(a.vel).applyQuaternion(this.aircraft.quaternion.copy(a.q).invert())
        a.dyn.alpha = a.dyn.bodyAir.lengthSq() < 0.01 ? 0 : Math.atan2(-a.dyn.bodyAir.y, -a.dyn.bodyAir.z)
        a.agl = a.pos.y - surfaceHeight(this.site, a.pos.x, a.pos.z) - a.clearance
        a.dyn.onGround = a.agl < 0.015
        a.time = room.elapsed
        continue
      }
      if (!this.remote.has(player.id)) {
        const model = new Aircraft(this.site.frame, colours[player.slot])
        this.scene.add(model)
        this.remote.set(player.id, model)
      }
      const model = this.remote.get(player.id)!
      model.position.fromArray(pose.p)
      model.quaternion.fromArray(pose.q)
      model.visible = !player.respawn
      model.move(
        dt,
        pose.rpm,
        pose.surfaces ? this.sightline.fromArray(pose.surfaces) : undefined,
        pose.motors,
        pose.flap,
        pose.gear,
        0,
        pose.nacelle,
        pose.collective,
      )
    }
    for (const [id, other] of this.remote)
      if (!room.players.some((p) => p.id === id)) {
        this.scene.remove(other)
        disposeTree(other)
        this.remote.delete(id)
      }
  }
  private vibrate(power: number) {
    const motor = this.controls.gp?.vibrationActuator
    if (this.controls.device === 'gamepad' && motor?.playEffect)
      void motor
        .playEffect('dual-rumble', { duration: 120, strongMagnitude: power, weakMagnitude: power * 0.53 })
        .catch(() => {})
  }
  private fly(dt: number) {
    const a = this.ship,
      c = this.controls,
      mission = this.mission
    const stick = c.read(dt, this.site.frame, a.phase, a.dyn.onGround)
    if (isTiltrotor(a.f) && a.dyn.onGround && stick.cruise) stick.cruise = false
    const input = tuneSticks(stick, a.f, this.tuning)
    input.brake = stick.brake || this.touchBrake
    if (this.net) {
      this.net.input(this.menuOpen ? neutral(a.f) : input, !this.menuOpen && c.firing)
      this.netSync(dt)
    } else if (mission) {
      this.tickAccum += dt
      while (this.tickAccum >= STEP) {
        a.step(input)
        mission.step(STEP)
        this.tickAccum -= STEP
        if (a.phase === 'crashed' || mission.timedOut || mission.finished) break
      }
      if (c.firing) {
        const shot = mission.fire()
        if (shot) {
          const from = a.pos.clone().add(new T.Vector3(0, -0.068, -0.37).applyQuaternion(a.q))
          this.feedback.shot(from, shot.point, shot.hit)
          this.audio?.event('shot')
          if (shot.hit) {
            this.hit = 0.21
            this.audio?.event('hit')
            this.vibrate(0.21)
          }
        }
      }
      if (mission.index !== this.goal) {
        this.gateFx = 0.68
        if (!this.aiming) this.audio?.event('gate')
        this.setTargets()
      }
      if (this.ghost) this.ghost.visible = mission.ghost(this.ghost.position, this.ghost.quaternion)
    }
    this.feedback.update(dt)
    this.hit = Math.max(0, this.hit - dt)
    this.damage = Math.max(0, this.damage - dt)
    this.gateFx = Math.max(0, this.gateFx - dt)
    if (this.lastView !== prefs.camera) {
      this.camera.reset()
      this.lastView = prefs.camera
    }
    this.camera.follow(a, dt, prefs, this.aiming)
    this.aircraft.position.copy(a.pos)
    this.aircraft.quaternion.copy(a.q)
    this.aircraft.visible = (prefs.camera !== 'fpv' || a.f.kind !== 'quad') && !this.net?.me?.respawn
    this.aircraft.move(
      dt,
      a.dyn.rotor,
      a.dyn.surfaces,
      a.f.kind === 'quad' || isTiltrotor(a.f) ? a.dyn.motors : undefined,
      a.dyn.flap,
      a.dyn.gear,
      a.dyn.onGround ? a.vel.length() : 0,
      a.dyn.nacelle,
      a.dyn.collective,
    )
    this.scene.update(this.camera, dt, mission?.index ?? this.net?.me?.next ?? 0, a.time)
    if (this.audio) {
      const phase = this.net?.state?.phase
      this.audio.volume(
        prefs.muted || this.menuOpen || phase === 'lobby' || phase === 'result' ? 0 : prefs.volume / 100,
        prefs.engineVolume / 100,
      )
      this.audio.update({
        rotor: a.dyn.rotor,
        motors: a.dyn.motors,
        phase: a.phase,
        airspeed: a.dyn.bodyAir.length(),
        radialSpeed:
          prefs.camera === 'pilot'
            ? a.vel.dot(this.sightline.subVectors(a.pos, this.camera.position).normalize())
            : 0,
        onGround: a.dyn.onGround,
        groundSpeed: a.dyn.onGround ? a.vel.length() : 0,
        touchdown: a.touchdown,
        gear: a.dyn.gear,
        flap: a.dyn.flap,
        collective: a.dyn.collective,
        load: a.dyn.load,
        distance: a.pos.distanceTo(this.camera.position),
        outside: prefs.camera !== 'fpv',
        stall: stall(a),
      })
    }
  }
  private loop = (now: number) => {
    if (this.disposed) return
    this.frameHandle = requestAnimationFrame(this.loop)
    if (this.frames.busy || (this.paused && !this.first)) return
    const dt = this.last ? clamp((now - this.last) / 1000, 0, 0.25) : 0
    this.last = now
    const before = this.ship.time
    this.fly(dt)
    this.scene.cull(this.renderer)
    const f = this.ship.f
    // An interpolated peer or a tracking gimbal moves on the render clock.
    // Only the on-screen diagnostic samples GPU time, at most about 5 Hz.
    // Start after visibility compute so this measures the drawing region.
    const probe = prefs.fps && this.timer && this.frames.beginProbe(now) ? this.timer : null
    probe?.begin()
    const rigid = this.mission && !(f.kind === 'quad' && f.cameraRig === 'gimbal')
    if (this.lens) this.lens.render(this.ship, dt, rigid ? this.ship.time - before : dt)
    else this.renderer.render(this.scene, this.camera)
    if (probe) this.frames.endProbe(probe.end())
    if (prefs.fps && this.lens && (this.tickUi <= dt || !this.frames.internal)) {
      const { width, height, scale, temporal } = this.lens.resolution
      const label =
        scale === 1
          ? temporal
            ? 'TAA'
            : this.scene.quality === 'low'
              ? 'FXAA'
              : 'MSAA 4×'
          : 'FSR ' + Math.round(scale * 100) + '%'
      this.frames.internal = width + '×' + height + '  ' + label
    }
    this.frames.submit(this.renderer.device.queue, now, prefs.fps)
    this.hud.draw({
      ship: this.ship,
      camera: this.camera,
      controls: this.controls,
      mission: this.mission,
      net: this.net,
      timing: this.frames,
      seconds: this.mission?.elapsed ?? this.net?.state?.elapsed ?? this.ship.time,
      damage: this.damage,
      hit: this.hit,
      gateFx: this.gateFx,
      aiming: this.aiming,
    })
    this.tickUi -= dt
    if (this.first || this.tickUi <= 0) {
      instrumentText(this.ship, this.controls, this.mission, this.net)
      this.tickUi = 0.066
    }
    this.first = false
    if (this.ship.phase === 'crashed') {
      this.vibrate(0.86)
      this.menuOpen = false
      this.paused = true
      this.controls.enabled = false
      setTimeout(() => {
        if (!this.disposed && this.ship.phase === 'crashed') this.pause('crash')
      }, 390)
    }
    if (this.mission?.finished) this.pause('result')
    if (this.mission?.timedOut) this.pause('timeout')
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    if (this.net) this.net.onEvent = undefined
    this.resize.disconnect()

    cancelAnimationFrame(this.frameHandle)
    this.controls.clear()
    this.controls.enabled = false
    this.lens?.dispose()
    this.scene.dispose()
    this.environment?.dispose()
    this.renderer.dispose()

    this.audio?.dispose()
  }
}
