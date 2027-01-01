import { Variometer } from './telemetry'
import { wingTrim } from './wing-model'
import { coolJet, primeJet, startJet, JET_IDLE } from './turbojet'
import { Euler, Quaternion, Vector3 } from 'three'
import { attitude, Dynamics, G, SEA_LEVEL } from './aero'
import { idleRotor, retractable, type Frame } from './fleet'
import type { Pose, Ship, Sticks } from './arena'
import { clamp, DEG, track } from './math'

export const STEP = 1 / 120
export type Phase = 'off' | 'check' | 'ready' | 'start' | 'live' | 'hold' | 'cut' | 'crashed'
export type SweepPose = {
  previousQ: Quaternion
  q: Quaternion
  dyn: Pick<Dynamics, 'rotor' | 'gear' | 'nacelle'>
}
export interface Airspace {
  height(x: number, z: number): number
  windAt(pos: Vector3, time: number, out: Vector3): void
  readonly stillAir?: boolean
  collision(a: Vector3, b: Vector3, r: number, pose?: SweepPose): string | null
  water?: number
  elevation: number
  indoor: boolean
}
export function surfaceHeight(world: Airspace, x: number, z: number) {
  return Math.max(world.height(x, z), world.water ?? -Infinity)
}
export type Controls = Sticks
export const level = (yaw = 0, pitch = 0, bank = 0) =>
  new Quaternion().setFromEuler(new Euler(pitch, -yaw, -bank, 'YXZ'))

export class Flight implements Ship {
  readonly pos = new Vector3()
  readonly vel = new Vector3()
  readonly q = new Quaternion()
  readonly previousQ = new Quaternion()
  readonly dyn: Dynamics
  readonly vario = new Variometer()
  readonly wind = new Vector3()
  private readonly old = new Vector3()
  private readonly inv = new Quaternion()
  private readonly force = new Vector3()
  private readonly right = new Vector3()
  private readonly station = new Vector3()
  private readonly leftWind = new Vector3()
  phase: Phase = 'off'
  fault = ''
  time = 0
  elapsed = 0
  airTime = 0
  distance = 0
  touchdown = 0
  spawnElevation = 0
  agl = 0
  throttle = 0
  flown = false
  private automatic = false
  private coldStart = false
  private gearTarget = 1
  get clearance() {
    return this.f.clearance * (0.48 + 0.52 * this.dyn.gear)
  }

  constructor(
    readonly f: Frame,
    readonly world: Airspace,
  ) {
    this.dyn = new Dynamics(f)
    this.place(0, 0, 0)
  }

  place(x: number, z: number, heading: number) {
    this.spawnElevation = surfaceHeight(this.world, x, z)
    this.pos.set(x, this.spawnElevation + this.f.clearance, z)
    this.old.copy(this.pos)
    this.vario.reset()
    this.q.copy(level(heading))
    return this
  }

  launch(height: number, speed: number, glide = false, at = this.time) {
    this.time = at
    const d = this.dyn,
      f = this.f
    this.enter('live')
    d.onGround = false
    this.flown = true
    this.pos.y = height
    this.gearTarget = d.gear = retractable(f) ? 0 : 1
    this.agl = height - surfaceHeight(this.world, this.pos.x, this.pos.z) - this.clearance
    this.vel.set(0, 0, -speed).applyQuaternion(this.q)
    // Wing launches specify an airspeed. A tailwind must not turn a
    // trimmed airborne start into an immediate stall.
    this.world.windAt(this.pos, this.time, this.wind)
    if (f.kind === 'wing') this.vel.add(this.wind)
    const density = Math.exp(-Math.max(0, this.world.elevation + height) / 9000)
    if (f.kind === 'quad') {
      d.rotor = Math.sqrt((f.mass * G) / (f.thrust * density))
      d.motors.fill(d.rotor)
    } else if (f.kind === 'heli') {
      d.rotor = 1
      d.collective = (f.mass * G) / (f.thrust * density)
    } else {
      const trim = f.sailplane ? wingTrim(f, speed, { rho: density * SEA_LEVEL }) : undefined
      const angle = trim?.valid
        ? trim.alpha
        : ((2 * f.mass * G) / (density * SEA_LEVEL * f.area * Math.max(0.1, speed) ** 2) - f.cl0) / f.slope
      // At release, start on the power-off glide path. The air-relative
      // flight path is lower than the fuselage by the trimmed incidence.
      if (trim?.valid) {
        d.surfaces.x = trim.elevator
        if (glide) {
          this.q.multiply(level(0, -Math.atan2(trim.drag, trim.lift)))
          this.vel.set(0, 0, -speed).applyQuaternion(this.q).add(this.wind)
        }
      }
      this.q.multiply(level(0, angle))
      if (f.engine === 'jet') {
        d.rho = SEA_LEVEL * density
        d.bodyAir.copy(this.vel).sub(this.wind).applyQuaternion(this.inv.copy(this.q).invert())
        primeJet(d, f, 0.53)
      } else d.rotor = glide && f.sailplane ? 0 : 0.59
      if (f.tiltrotor) {
        d.cruise = true
        d.nacelle = 1
        d.motors[0] = d.motors[1] = d.rotor = 0.5
        d.motors[2] = d.motors[3] = 0
      }
    }
    return this
  }

  pose(): Pose {
    return {
      p: this.pos.toArray(),
      q: this.q.toArray(),
      v: this.vel.toArray(),
      w: this.dyn.omega.toArray(),
      rpm: this.dyn.rotor,
      energy: this.dyn.energy,
      ...(this.f.kind === 'wing' && this.f.tiltrotor ? { nacelle: this.dyn.nacelle, cruise: this.dyn.cruise } : {}),
      motors:
        this.f.kind === 'quad' || (this.f.kind === 'wing' && this.f.tiltrotor) ? [...this.dyn.motors] : undefined,
      surfaces: this.f.kind !== 'quad' ? this.dyn.surfaces.toArray() : undefined,
      gear: retractable(this.f) ? this.dyn.gear : undefined,
      flap: this.f.kind === 'wing' ? this.dyn.flap : undefined,
      ...(this.f.kind === 'wing' && this.f.sailplane ? { vario: this.vario.rate } : {}),
      separation: this.f.kind === 'wing' ? this.dyn.separation : undefined,
      collective: this.f.kind === 'heli' ? this.dyn.collective : undefined,
      load: this.dyn.load,
      power: this.dyn.power,
      ...(this.f.kind === 'wing' && this.f.engine === 'jet'
        ? { egt: this.dyn.egt, fuelFlow: this.dyn.fuelFlow }
        : {}),
      crashed: this.phase === 'crashed',
    }
  }

  private enter(p: Phase) {
    this.elapsed = 0
    this.phase = p
    this.dyn.running = p === 'live'
    this.dyn.starting = p === 'start'
    if (p === 'off') this.dyn.surfaces.setScalar(0)
  }

  // Power is an explicit request for the full cold-start sequence. An
  // ordinary ARM edge energises the controller on the same simulation tick.
  power(auto = false) {
    if (this.phase === 'crashed') return
    this.automatic = auto
    if (this.phase === 'off') {
      this.coldStart = true
      this.enter('check')
    } else if (!auto) this.enter('off')
  }

  get armPending() {
    return this.automatic && (this.phase === 'check' || this.phase === 'ready')
  }
  disarm() {
    this.automatic = false
    if (this.phase !== 'live' && this.phase !== 'start') return
    this.coldStart = false
    this.enter(this.f.kind === 'heli' ? 'hold' : 'ready')
  }
  // In autorotation the pilot's left stick is collective, not a throttle
  // request. Bailout re-engages the governor at the current head speed.
  get autoRotating() {
    return this.f.kind === 'heli' && (this.phase === 'hold' || this.phase === 'cut') && !this.dyn.onGround
  }
  quickArm(throttle: number) {
    if (
      !Number.isFinite(throttle) ||
      throttle < 0 ||
      throttle > 1 ||
      (throttle > 0.04 && !this.autoRotating) ||
      this.dyn.energy <= 0 ||
      (this.phase !== 'off' && this.phase !== 'hold' && this.phase !== 'ready' && this.phase !== 'check')
    )
      return false
    if (this.phase === 'check' || (this.phase === 'ready' && this.coldStart)) {
      this.arm(throttle)
      return true
    }
    this.automatic = this.coldStart = false
    if (this.f.kind === 'wing' && this.f.engine === 'jet' && this.dyn.rotor <= JET_IDLE) primeJet(this.dyn, this.f)
    this.enter('live')
    return true
  }
  arm(throttle: number) {
    if (this.phase === 'off') {
      this.power(true)
      return
    }
    if (this.phase === 'check') {
      this.automatic = true
      return
    }
    if (this.phase === 'live' || this.phase === 'start') {
      this.disarm()
    } else if (this.phase === 'ready' && throttle <= 0.04 && this.dyn.energy > 0) {
      this.automatic = false
      this.enter('start')
    }
  }

  status() {
    const f = this.f,
      t = this.elapsed / f.startTime
    const jet = f.kind === 'wing' && f.engine === 'jet'
    switch (this.phase) {
      case 'off':
        return '电源关闭'
      case 'check':
        return jet ? 'ECU 通电自检' : f.kind === 'wing' ? '舵面自检' : '飞控自检'
      case 'ready':
        return this.throttle > 0.04 ? '请将油门降至最低' : '等待解锁'
      case 'start':
        if (jet) return t < 0.21 ? '起动电机' : t < 0.41 ? '点火确认' : t < 0.73 ? '涡轮加速' : '稳定怠速'
        if (f.kind === 'heli') return t < 0.22 ? '尾陀螺就绪' : '主旋翼缓启'
        return t < 0.5 ? '电调初始化' : '动力解锁'
      case 'hold':
        return this.dyn.onGround ? '电机已停' : '自旋下滑'
      case 'live':
        return f.kind === 'heli' ? '定速运行' : jet ? '涡轮运行' : '已解锁'
      case 'crashed':
        return this.fault
      case 'cut':
        return jet ? '燃油耗尽' : '电池耗尽'
    }
  }

  private startup(dt: number) {
    const f = this.f,
      d = this.dyn
    if (this.phase === 'check' && f.kind === 'wing') {
      // Visual servo sweep, one axis at a time while stationary.
      const i = Math.min(2, Math.floor(this.elapsed / 0.4))
      d.surfaces.setScalar(0).setComponent(i, Math.sin(this.elapsed * Math.PI * 5) * 0.76)
    }
    if (this.phase === 'check' && this.elapsed >= 1.2) {
      d.surfaces.setScalar(0)
      this.enter('ready')
    }
    if (this.automatic && this.throttle > 0.04) this.automatic = false
    if (this.phase === 'ready' && this.automatic && this.throttle <= 0.04) this.arm(this.throttle)
    if (this.phase !== 'start') return
    if (this.throttle > 0.04) {
      d.rotor = 0
      d.motors.fill(0)
      this.enter('ready')
      return
    }
    const t = clamp(this.elapsed / f.startTime)
    if (f.kind === 'heli') d.rotor = t * t * (3 - 2 * t)
    if (f.kind === 'wing' && f.engine === 'jet') {
      if (t < 1) startJet(d, f, t, dt)
      else primeJet(d, f)
    }
    if (f.kind === 'quad') d.motors.fill((d.rotor = t * idleRotor(f)))
    if (t >= 1) {
      this.coldStart = false
      this.enter('live')
    }
  }

  crash(reason: string) {
    this.enter('crashed')
    this.fault = reason
    this.vel.setScalar(0)
    this.dyn.omega.setScalar(0)
    this.dyn.rotor = 0
    this.dyn.motors.fill(0)
  }

  private gear(s: Controls, dt: number) {
    const d = this.dyn,
      f = this.f,
      wing = f.kind === 'wing' && (!f.tiltrotor || d.nacelle > 0.75)
    const a = attitude(this.q)
    const { x, z } = this.pos
    if (this.world.water !== undefined && this.world.height(x, z) <= this.world.water) return this.crash('触水')
    // A fast, shallow pass into a rising cliff has a high surface-normal
    // approach speed even if the vertical-speed indicator is near zero.
    const spacing = Math.max(0.24, f.span * 0.38)
    const dx = (this.world.height(x + spacing, z) - this.world.height(x - spacing, z)) / (2 * spacing)
    const dz = (this.world.height(x, z + spacing) - this.world.height(x, z - spacing)) / (2 * spacing)
    const slopeSq = dx * dx + dz * dz
    if (slopeSq > (wing ? 0.24 : 0.64)) return this.crash('地形过陡')
    if (!d.onGround) {
      if (d.gear < 1) return this.crash('起落架未锁定')
      this.touchdown = (dx * this.vel.x + dz * this.vel.z - this.vel.y) / Math.sqrt(1 + slopeSq)
      if (this.touchdown > (wing ? 3.3 : f.kind === 'heli' ? 2.7 : 4.2)) return this.crash('着陆下沉过快')
      if (Math.abs(a.roll) > (wing ? 14 : 32) * DEG || a.pitch < -(wing ? 11 : 32) * DEG || a.pitch > 33 * DEG)
        return this.crash('接地姿态过大')
      if (!wing && Math.hypot(this.vel.x, this.vel.z) > 7.2) return this.crash('接地速度过高')
    }
    d.onGround = true
    this.pos.y -= this.agl
    this.agl = 0
    this.vel.y = Math.max(0, this.vel.y)
    const groundSpeed = this.vel.length()
    if (wing) {
      const steer = clamp(groundSpeed * 0.36, 0, 1)
      const pitch = clamp(a.pitch, 0, 0.255)
      const heading = a.heading
      this.q.copy(level(heading, pitch))
      this.right.set(Math.cos(heading), 0, Math.sin(heading))
      const side = this.vel.dot(this.right)
      this.vel.addScaledVector(this.right, -side * (1 - Math.exp(-18 * dt)))
      const friction = s.brake ? 5.8 : 0.33
      this.vel.multiplyScalar(Math.max(0, 1 - (dt * friction) / Math.max(0.001, groundSpeed)))
      d.omega.z = 0
      if ((pitch <= 0 && d.omega.x < 0) || (pitch >= 0.255 && d.omega.x > 0)) d.omega.x = 0
      d.omega.y = track(d.omega.y, -s.yaw * steer * 1.18, dt, 0.05)
    } else {
      this.vel.multiplyScalar(Math.max(0, 1 - (dt * 5) / Math.max(0.001, groundSpeed)))
      this.q.copy(level(a.heading))
      d.omega.setScalar(0)
      if (groundSpeed < 0.12) this.vel.setScalar(0)
    }
  }

  resetAirData() {
    // Changing the reference wind instantly changes the indicated airspeed.
    // Do not integrate the change as energy gained by the aircraft.
    this.vario.reset()
    this.world.windAt(this.pos, this.time, this.wind)
  }

  step(s: Controls, dt = STEP, at = this.time + dt) {
    if (this.phase === 'crashed') return
    this.time = at
    this.elapsed += dt
    this.throttle = s.throttle
    this.startup(dt)
    const d = this.dyn,
      f = this.f,
      world = this.world
    if (retractable(f)) {
      // Weight-on-wheels inhibits retraction. Reversing a command in
      // transit changes direction without resetting the servo position.
      if (s.gearUp !== undefined) this.gearTarget = s.gearUp && !d.onGround ? 0 : 1
      const rate = dt / (f.id === 'turbine' ? 2.1 : 1.42)
      d.gear += clamp(this.gearTarget - d.gear, -rate, rate)
    }
    if (d.energy <= 0 && this.phase !== 'cut') this.enter('cut')
    // The one-way clutch isolates a stopped motor. Keep the head's
    // angular momentum through touchdown, including the final coast.
    const coasting = f.kind === 'heli' && d.rotor > 0.002 && this.phase !== 'start'
    world.windAt(this.pos, this.time, this.wind)
    if (d.onGround && this.phase !== 'live' && !coasting && this.vel.lengthSq() < 0.0001) {
      if (this.phase !== 'start') {
        if (f.kind === 'wing' && f.engine === 'jet') coolJet(d, f, dt)
        else d.rotor = f.kind === 'heli' ? 0 : track(d.rotor, 0, dt, f.spool)
        d.thrust = d.power = 0
        d.motors.fill(d.rotor)
      }
      return
    }
    const a = attitude(this.q)
    d.pitch = a.pitch
    d.roll = a.roll
    d.vertical = this.vel.y
    if ((f.kind === 'wing' && f.tiltrotor) || (f.kind === 'quad' && f.cameraRig === 'gimbal')) {
      const c = Math.cos(a.heading),
        k = Math.sin(a.heading)
      d.groundX = this.vel.x * c + this.vel.z * k
      d.groundZ = -this.vel.x * k + this.vel.z * c
    }
    d.clearance = this.agl + this.clearance
    d.rho = SEA_LEVEL * Math.exp(-Math.max(0, world.elevation + this.pos.y) / 9000)
    d.bodyAir.copy(this.vel).sub(this.wind).applyQuaternion(this.inv.copy(this.q).invert())
    if (f.kind === 'wing') {
      if (f.sailplane) {
        if (d.onGround) this.vario.reset()
        else this.vario.sample(this.pos.y, d.bodyAir.lengthSq(), dt)
      }
      d.flap = track(d.flap, s.flaps ? 1 : 0, dt, 0.54)
      if (world.stillAir) d.wingWind.setScalar(0)
      else {
        // The centre sample already sets the relative velocity. Pass only
        // the differential at the two 70%-semispan stations to the solver.
        this.right.set(0.35 * f.span, 0, 0).applyQuaternion(this.q)
        world.windAt(this.station.copy(this.pos).sub(this.right), this.time, this.leftWind)
        world.windAt(this.station.copy(this.pos).add(this.right), this.time, d.wingWind)
        d.wingWind.sub(this.leftWind).applyQuaternion(this.inv)
      }
    }
    d.update(s, dt)
    this.previousQ.copy(this.q)
    d.rotate(this.q, dt)
    this.force.copy(d.force).applyQuaternion(this.q)
    this.vel.addScaledVector(this.force, dt / d.mass)
    this.vel.y -= G * dt
    this.old.copy(this.pos)
    this.pos.addScaledVector(this.vel, dt)
    this.distance += this.vel.length() * dt
    const radius = f.kind === 'quad' ? f.span * 0.68 : f.span * 0.42
    const hit = world.collision(this.old, this.pos, radius, this)
    if (hit) {
      this.pos.copy(this.old)
      this.q.copy(this.previousQ)
      return this.crash(hit)
    }
    this.agl = this.pos.y - surfaceHeight(world, this.pos.x, this.pos.z) - this.clearance
    if (this.agl <= 0) this.gear(s, dt)
    else {
      d.onGround = false
      if (this.agl > 0.5) this.flown = true
      this.airTime += dt
    }
  }
}
