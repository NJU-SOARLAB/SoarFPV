import { turbojet } from './turbojet'
import { flyWing } from './wing-flight'
import { G, SEA_LEVEL, type WingLoads } from './wing-model'
import { helicopter } from './autorotation'
import { tiltrotor } from './tiltrotor'
import { Quaternion, Vector3 } from 'three'
import { clamp, DEG, mix, smooth, track } from './math'
import { idleRotor, motorArms, type Frame, type Heli, type Quad, type Wing } from './fleet'
import type { Sticks } from './arena'

export { G, SEA_LEVEL, wingPolar as polar } from './wing-model'
export const neutral = (f: Frame): Sticks => ({
  throttle: f.kind === 'wing' && !f.tiltrotor ? (f.engine === 'jet' ? 0.53 : f.engine === 'edf' ? 0.63 : 0.59) : 0.5,
  pitch: 0,
  roll: 0,
  yaw: 0,
  assist: true,
})
export const cold = () => ({ roll: 0, pitch: 0, yaw: 0, throttle: 0, assist: true })

export function attitude(q: Quaternion) {
  const { x, y, z, w } = q
  const pitch = Math.asin(clamp(2 * (w * x - y * z), -1, 1))
  const roll = -Math.atan2(2 * (w * z + x * y), 1 - 2 * (x * x + z * z))
  const heading = Math.atan2(-2 * (w * y + x * z), 1 - 2 * (x * x + y * y))
  return { pitch, roll, heading }
}

export class Dynamics {
  readonly force = new Vector3()
  readonly torque = new Vector3()
  readonly bodyAir = new Vector3()
  // Body coordinates, right minus left wind at +/- 0.35 span.
  readonly wingWind = new Vector3()
  readonly omega = new Vector3()
  readonly motors = [0, 0, 0, 0]
  readonly surfaces = new Vector3()
  // Energy remaining and rotor speeds are normalized, power is in watts.
  energy = 1
  power = 0
  mass: number
  egt = 20
  fuelFlow = 0
  thrust = 0
  rotor = 0
  alpha = 0
  beta = 0
  alphaDot = 0
  betaDot = 0
  airspeed = 0
  downwash = 0
  wingLoads?: WingLoads
  separation = 0
  flap = 0
  gear = 1
  pitch = 0
  roll = 0
  vertical = 0
  rho = SEA_LEVEL
  running = false
  starting = false
  onGround = true
  clearance = 0
  load = 1
  collective = 0
  tail = 0
  groundX = 0
  groundZ = 0
  nacelle = 0
  cruise = false

  private readonly arms: { x: number; z: number } | undefined
  constructor(readonly f: Frame) {
    this.mass = f.mass
    if (f.kind === 'quad') this.arms = motorArms(f)
  }

  // Quadratic drag along three body axes. f.drag is the equivalent CdA.
  parasitic() {
    const v = this.bodyAir
    const d = this.f.drag,
      k = -0.5 * this.rho
    this.force.set(k * d[0] * v.x * Math.abs(v.x), k * d[1] * v.y * Math.abs(v.y), k * d[2] * v.z * Math.abs(v.z))
  }

  rotorCommands(s: Sticks) {
    const f = this.f
    const scale = f.kind === 'heli' ? 26 : f.id === 'whoop3' ? 29 : 42
    const curve = (x: number) => x * (0.69 + 0.31 * x * x)
    // Assisted flight adds velocity damping near neutral. Manual commands
    // are body rates with no horizon reference, including while inverted.
    const damping = (speed: number, stick: number) => clamp(speed * 0.045, -0.2, 0.2) * (1 - Math.abs(stick))
    const blend = s.assist
      ? 0
      : s.horizon && f.kind === 'quad'
        ? smooth(0.16, 0.78, Math.max(Math.abs(s.pitch), Math.abs(s.roll)))
        : 1
    // A stabilized camera drone flies a ground-speed command. Closing the
    // loop on horizontal ground velocity brakes drift in a crosswind.
    const gps = f.kind === 'quad' && f.cameraRig === 'gimbal'
    const setpoint = (stick: number, ground: number, air: number) => {
      const feed = air * (0.21 + 0.022 * Math.abs(air))
      return clamp(Math.atan2(1.55 * (stick * 17 - ground) + feed, G), -0.58, 0.58)
    }
    const pitchTarget = gps
      ? setpoint(s.pitch, this.groundZ, this.bodyAir.z)
      : s.pitch * scale * DEG - damping(this.bodyAir.z, s.pitch)
    const rollTarget = gps
      ? setpoint(s.roll, this.groundX, this.bodyAir.x)
      : s.roll * scale * DEG - damping(this.bodyAir.x, s.roll)
    const dp = mix(
      clamp((pitchTarget - this.pitch) * 5.9, -4.5, 4.5),
      (s.rates?.[1] ?? curve(s.pitch) * f.rates[0]) * DEG,
      blend,
    )
    const dr = mix(
      clamp((rollTarget - this.roll) * 5.9, -4.5, 4.5),
      (s.rates?.[0] ?? curve(s.roll) * f.rates[2]) * DEG,
      blend,
    )
    const dy = -(s.rates?.[2] ?? curve(s.yaw) * f.rates[1] * (s.assist ? 0.48 : 1)) * DEG
    const ti = f.kind === 'heli' ? (f.aerobatic ? 0.087 : 0.165) : f.spool * 2.1
    const [ix, iy, iz] = f.inertia
    this.torque.set(
      ((dp - this.omega.x) * ix) / ti,
      ((dy - this.omega.y) * iy) / (ti * 1.25),
      ((-dr - this.omega.z) * iz) / ti,
    )
    const climb = (s.throttle - 0.5) * (f.id === 'whoop3' ? 8 : 16)
    const maxAccel = this.onGround && s.throttle <= 0.5 ? 0 : 2.3
    return (
      clamp(
        (1 + clamp((climb - this.vertical) * 0.38, -1, maxAccel)) /
          Math.max(0.56, Math.cos(this.pitch) * Math.cos(this.roll)),
        0,
        3.3,
      ) *
      G *
      f.mass
    )
  }

  quad(f: Quad, s: Sticks, dt: number) {
    this.parasitic()
    const assisted = this.rotorCommands(s)
    const limit = f.thrust * (this.rho / SEA_LEVEL) * (1 - 0.23 * (1 - this.energy))
    const radius = f.prop * 0.0127
    const arm = this.arms!
    const ground = 1 + 0.105 * Math.exp(-this.clearance / (radius * 1.4))
    const lift = limit * ground
    const idle = idleRotor(f)
    const mean = s.assist ? assisted / lift : (idle + (1 - idle) * s.throttle) ** 2
    const tx = this.torque.x / arm.z,
      ty = this.torque.y / f.yawArm,
      tz = this.torque.z / arm.x
    this.torque.setScalar(0)
    this.rotor = this.thrust = this.power = 0
    for (let i = 0; i < 4; i++) {
      const x = i & 1 ? 1 : -1,
        z = i < 2 ? -1 : 1,
        spin = x * z
      const mixForce = (-z * tx + spin * ty + x * tz) / lift
      const command = this.running ? Math.sqrt(clamp(mean + mixForce, idle * idle, 1)) : 0
      const rpm = (this.motors[i] = track(this.motors[i], command, dt, f.spool))
      const thrust = lift * 0.25 * rpm * rpm
      this.torque.x -= arm.z * z * thrust
      this.torque.y += f.yawArm * spin * thrust
      this.torque.z += arm.x * x * thrust
      this.thrust += thrust
      this.power += f.power * 0.25 * rpm ** 3
      this.rotor += rpm * 0.25
    }
    // In-plane rotor drag proportional to rotor speed in addition to CdA.
    this.force.x -= this.bodyAir.x * this.rotor * f.mass * 0.46
    this.force.z -= this.bodyAir.z * this.rotor * f.mass * 0.46
    this.force.y += this.thrust
    this.torque.addScaledVector(this.omega, -f.mass * 0.003)
  }

  heli(f: Heli, s: Sticks, dt: number) {
    helicopter(this, f, s, dt)
  }

  fixed(f: Wing, s: Sticks, dt: number) {
    if (f.engine === 'jet') return turbojet(this, f, s, dt)
    const v = this.bodyAir
    const prop = f.engine === 'prop'
    const target = this.running && this.energy > 0 ? clamp(s.throttle) : 0
    this.rotor = track(this.rotor, target, dt, f.spool * (target < this.rotor ? 0.74 : 1))
    if (target === 0 && this.rotor < 0.005) this.rotor = 0
    const advance = clamp(1 - Math.max(0, -v.z) / (f.cruise * (prop ? 1.95 : 3.3)), 0.06, 1)
    this.thrust = (f.thrust * this.rotor ** 2 * advance * (0.9 + 0.1 * this.energy) * this.rho) / SEA_LEVEL
    // During coast-down the rotor can still deliver a little thrust
    // from its stored energy, without drawing power from the motor bus.
    this.power = target > 0 ? f.power * this.rotor ** 3 : 0
    flyWing(this, f, s, dt)
  }

  integrateRates(dt: number) {
    const [ix, iy, iz] = this.f.inertia,
      w = this.omega
    const { x, y, z } = w,
      t = this.torque
    // Euler equations for the principal axes of the rigid body.
    w.x += (dt * (t.x + (iy - iz) * y * z)) / ix
    w.y += (dt * (t.y + (iz - ix) * z * x)) / iy
    w.z += (dt * (t.z + (ix - iy) * x * y)) / iz
    w.clampLength(0, 27)
  }

  update(s: Sticks, dt: number) {
    const f = this.f
    if (f.kind === 'quad') this.quad(f, s, dt)
    else if (f.kind === 'heli') this.heli(f, s, dt)
    else if (f.tiltrotor) tiltrotor(this, f, s, dt)
    else this.fixed(f, s, dt)
    this.load = this.force.y / (G * this.mass)
    if (f.kind !== 'wing' || f.engine !== 'jet')
      this.energy = clamp(this.energy - (dt * (this.power + (f.cells ? 4 : 0))) / (3600 * f.capacity))
    this.integrateRates(dt)
  }

  rotate(q: Quaternion, dt: number) {
    const w = this.omega,
      angle = w.length() * dt
    if (angle < 1e-10) return
    const k = (dt * Math.sin(angle * 0.5)) / angle
    q.multiply(delta.set(w.x * k, w.y * k, w.z * k, Math.cos(angle * 0.5))).normalize()
  }
}
const delta = new Quaternion()
