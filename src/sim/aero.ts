import { tiltrotor } from './tiltrotor'
import { Quaternion, Vector3 } from 'three'
import { clamp, DEG, mix, smooth, track } from './math'
import { idleRotor, retractable, motorArms, wingspeed, type Frame, type Heli, type Quad, type Wing } from './fleet'
import type { Sticks } from './arena'

export const G = 9.80665
export const SEA_LEVEL = 1.225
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

// Static coefficients blended into a separated-flow flat plate. Evaluate both
// positive and negative stalls, with a symmetric response for deep post-stall.
export function polar(f: Wing, alpha: number, flap = 0) {
  const separation = smooth((f.stall - 2) * DEG, (f.stall + 6) * DEG, Math.abs(alpha))
  const cl = mix(f.cl0 + alpha * f.slope + flap * 0.37, 0.88 * Math.sin(2 * alpha), separation)
  const induced = cl * cl * (f.induced ?? f.area / (Math.PI * f.efficiency * f.span * f.span))
  const cd = f.cd0 + induced + 1.32 * Math.sin(alpha) ** 2 * separation + 0.048 * flap
  return { cl, cd, separation }
}

export class Dynamics {
  readonly force = new Vector3()
  readonly torque = new Vector3()
  readonly bodyAir = new Vector3()
  readonly omega = new Vector3()
  readonly motors = [0, 0, 0, 0]
  readonly surfaces = new Vector3()
  // Energy remaining and rotor speeds are normalized, power is in watts.
  energy = 1
  power = 0
  thrust = 0
  rotor = 0
  alpha = 0
  beta = 0
  separation = 0
  flap = 0
  gear = 1
  pitch = 0
  roll = 0
  vertical = 0
  rho = SEA_LEVEL
  running = false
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
    this.parasitic()
    const assisted = this.rotorCommands(s)
    const speed = Math.hypot(this.bodyAir.x, this.bodyAir.z)
    const etl = 1 + 0.15 * smooth(1, 10, speed)
    const ground = 1 + 0.16 * Math.exp(-this.clearance / (0.46 * f.span))
    const descent = smooth(1.8, 5.3, -this.vertical) * (1 - smooth(4, 11, speed))
    const limit = f.thrust * (this.rho / SEA_LEVEL) * ground * etl * (1 - 0.23 * descent)
    const target = s.assist
      ? clamp(assisted / limit)
      : clamp(s.collective ?? (f.aerobatic ? (s.throttle * 2 - 1) * 0.9 : s.throttle * 1.55 - 0.55), -1, 1)
    this.collective = track(this.collective, this.running ? target : 0, dt, f.aerobatic ? 0.029 : 0.054)
    // Head-speed governor and collective share finite power. Loss of power
    // leaves a coasting rotor and residual authority; no full autorotation model.
    const rpm = this.running ? 1 - 0.067 * Math.max(0, Math.abs(this.collective) - 0.48) : 0
    this.rotor = track(this.rotor, rpm, dt, this.running ? f.spool : f.spool * 1.85)
    this.thrust = limit * this.rotor ** 2 * this.collective
    const authority = this.rotor ** 2
    const height = f.length * 0.18
    const hub = limit * height * 0.68
    const cyclicLimit = f.aerobatic ? 0.36 : 0.23
    const pitch = clamp(this.torque.x / hub, -cyclicLimit, cyclicLimit)
    const roll = clamp(-this.torque.z / hub, -cyclicLimit, cyclicLimit)
    this.surfaces.x = track(this.surfaces.x, pitch, dt, f.cyclic)
    this.surfaces.z = track(this.surfaces.z, roll, dt, f.cyclic)
    const reaction = authority * f.mass * (0.24 + 0.53 * Math.abs(this.collective))
    this.tail = track(this.tail, clamp(this.torque.y + reaction, -f.mass * 1.4, f.mass * 2.6), dt, 0.042)
    this.torque.set(
      hub * this.surfaces.x * authority,
      this.tail * authority - reaction,
      -hub * this.surfaces.z * authority,
    )
    this.force.x += this.thrust * this.surfaces.z
    this.force.y += this.thrust * (1 - 0.5 * (this.surfaces.z ** 2 + this.surfaces.x ** 2))
    this.force.z += this.thrust * this.surfaces.x
    this.power = f.power * this.rotor ** 3 * (0.14 + 0.86 * Math.abs(this.collective) ** 1.52)
  }

  fixed(f: Wing, s: Sticks, dt: number) {
    const v = this.bodyAir,
      om = this.omega,
      speed = v.length()
    const jet = f.engine === 'jet',
      prop = f.engine === 'prop'
    const idle = jet ? 0.29 : 0
    const target = this.running ? idle + (1 - idle) * s.throttle : 0
    this.rotor = track(this.rotor, target, dt, f.spool * (target < this.rotor ? 0.74 : 1))
    const advance = clamp(1 - Math.max(0, -v.z) / (f.cruise * (prop ? 1.95 : jet ? 9 : 3.3)), 0.06, 1)
    this.thrust = (f.thrust * this.rotor ** 2 * advance * (jet ? 1 : 0.9 + 0.1 * this.energy) * this.rho) / SEA_LEVEL
    this.power = f.power * (jet ? 0.21 * this.rotor + 0.79 * this.rotor ** 2 : this.rotor ** 3)
    this.alpha = speed < 0.1 ? 0 : Math.atan2(-v.y, -v.z)
    this.beta = speed < 0.1 ? 0 : Math.asin(clamp(v.x / speed, -1, 1))
    const { cl, cd, separation } = polar(f, this.alpha, this.flap)
    this.separation = separation
    const qs = 0.5 * this.rho * (v.y * v.y + v.z * v.z) * f.area
    const lift = qs * cl,
      drag = qs * (cd + (retractable(f) ? 0.017 * this.gear : 0))
    const a = this.alpha
    // Lift is perpendicular to the *air-relative* velocity, even at high AoA.
    this.force.set(
      -0.5 * this.rho * f.area * v.x * (Math.abs(v.x) * 0.55 + 0.48 * speed),
      lift * Math.cos(a) + drag * Math.sin(a),
      -lift * Math.sin(a) + drag * Math.cos(a) - this.thrust,
    )
    const chord = f.area / f.span
    const speedRef = Math.max(4, speed)
    const dyn = qs + (prop ? this.thrust * 0.52 : 0)
    const rollRate = (-om.z * f.span) / (2 * speedRef),
      pitchRate = (om.x * chord) / (2 * speedRef),
      yawRate = (-om.y * f.span) / (2 * speedRef)
    const trim = ((f.mass * G) / Math.max(qs, 1) - f.cl0 - 0.37 * this.flap) / f.slope
    const tr = clamp(trim, -0.055, 0.152)
    const liftOff = wingspeed(f)
    const low = this.onGround && speed < liftOff * 0.88
    const rotate =
      0.16 * smooth(0.69, 0.9, s.throttle) * (1 - smooth(3, 14, this.clearance)) * (1 - Math.abs(s.pitch))
    const demand = s.pitch * DEG * 30 + tr + rotate + (this.onGround ? 0.04 : 0)
    const elevator = s.assist
      ? clamp(
          (demand - this.pitch) * 2.86 - 0.34 * om.x - 0.115 * this.vertical + ((tr - 0.03) * f.stability) / 0.39,
          -1,
          1,
        )
      : s.pitch
    const aileron = s.assist ? clamp((s.roll * 0.98 - this.roll) * 1.8 + 0.23 * om.z, -1, 1) : s.roll
    const coordinated = this.onGround ? 0 : (Math.sin(this.roll) * G) / speedRef
    const rudder = s.yaw + (s.assist ? 0.34 * (om.y + coordinated) + 0.93 * this.beta : 0)
    this.surfaces.x = track(this.surfaces.x, low ? 0 : elevator, dt, 0.062)
    this.surfaces.y = track(this.surfaces.y, clamp(rudder, -1, 1), dt, 0.077)
    this.surfaces.z = track(this.surfaces.z, aileron, dt, 0.052)
    const ctrl = 1 - separation * 0.67
    const aerobatic = f.id === 'pattern'
    const cm = f.stability * (0.03 - Math.sin(a)) - (aerobatic ? 6 : 9.4) * pitchRate
    const cr = -f.dihedral * this.beta - 0.53 * rollRate + 0.081 * yawRate
    const cn = 0.135 * this.beta - 0.23 * yawRate - 0.012 * this.surfaces.z
    this.torque.set(
      chord * (qs * cm + dyn * (aerobatic ? 0.52 : 0.39) * this.surfaces.x * ctrl),
      -f.span * (qs * cn + dyn * 0.091 * this.surfaces.y * ctrl),
      -f.span * (qs * cr + dyn * (aerobatic ? 0.195 : 0.132) * this.surfaces.z * ctrl),
    )
    if (prop) this.torque.z += this.thrust * 0.004
    // Avoid integrating very stiff angular damping explicitly at high q.
    const [ix, iy, iz] = f.inertia
    this.torque.x /= 1 + (dt * qs * chord * chord * 4.7) / (ix * speedRef)
    this.torque.y /= 1 + (dt * qs * f.span * f.span * 0.115) / (iy * speedRef)
    this.torque.z /= 1 + (dt * qs * f.span * f.span * 0.265) / (iz * speedRef)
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
    this.load = this.force.y / (G * f.mass)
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
