import { Vector3, type Quaternion } from 'three'
import { motorArms, type Frame, type Wing } from '../sim/fleet'
import type { SweepPose } from '../sim/flight'
import { planform, wingHeight } from '../sim/planform'
import { mix } from '../sim/math'

type Part = 'fixed' | 'wheel' | 'folding' | 'nacelle'
type Contact = { point: Vector3; radius: number; part: Part }
type Check = (a: Vector3, b: Vector3, r: number) => string | null

// Only used when the enclosing sphere reached a possible obstacle. Individual
// spheres follow the rigid body from its old pose to its new one. The probes
// are in metres, so a long span does not add a metre of vertical clearance.
export class AircraftHull {
  private contacts: Contact[] = []
  private readonly left = new Vector3()
  private readonly right = new Vector3()
  private readonly local = new Vector3()
  radius = 0
  constructor(private frame: Frame) {
    const f = frame,
      l = f.length
    if (f.kind === 'quad') {
      const arm = motorArms(f)
      const radius = 0.0127 * f.prop
      const half = Math.min(l * 0.42, arm.z + radius * 0.56)
      const width = Math.min(0.052, Math.max(0.026, 0.155 * f.span))
      this.spine(-half, half, width, 0.005)
      this.add(0, Math.min(0.045, l * 0.1), -0.004, width)
      const y = f.hubY ?? 0.016
      for (const side of [-1, 1])
        for (const fore of [-1, 1]) {
          this.add(side * arm.x * 0.56, 0.001, fore * arm.z * 0.56, 0.017)
          this.add(side * arm.x, y - 0.01, fore * arm.z, 0.016)
          this.disk(side * arm.x, y, fore * arm.z, radius + (f.guarded ? 0.004 : 0), 'y')
        }
    } else if (f.kind === 'heli') {
      this.spine(-l * 0.29, l * 0.12, l * 0.082, 0.022 * l)
      this.spine(l * 0.11, l * 0.67, 0.018 * l, 0.024 * l)
      this.disk(0, 0.198 * l, 0, f.span * 0.5, 'y')
      this.disk(0.021 * l, 0.024 * l, 0.662 * l, 0.089 * l, 'x')
      for (const s of [-1, 1])
        for (const z of [-0.16, 0, 0.126]) this.add(0.094 * l * s, 0.016 * l - f.clearance, z * l, 0.02 * l)
    } else this.wing(f)
  }
  private add(x: number, y: number, z: number, radius: number, part: Part = 'fixed') {
    const point = new Vector3(x, y, z)
    this.contacts.push({ point, radius, part })
    this.radius = Math.max(this.radius, point.length() + radius)
  }
  private spine(z1: number, z2: number, r: number, y: number) {
    const n = Math.max(1, Math.ceil((z2 - z1) / (r * 1.33)))
    for (let i = 0; i <= n; i++) this.add(0, y, mix(z1, z2, i / n), r)
  }
  private disk(x: number, y: number, z: number, r: number, axis: 'x' | 'y' | 'z', part: Part = 'fixed') {
    const rings = r > 0.25 ? 4 : 2
    const radius = r / (1 + rings * 1.25)
    this.add(x, y, z, radius, part)
    for (let i = 1; i <= rings; i++) {
      const dist = ((r - radius) * i) / rings
      const n = Math.ceil((2 * Math.PI * dist) / (1.34 * radius))
      for (let j = 0; j < n; j++) {
        const u = dist * Math.cos((2 * Math.PI * j) / n),
          v = dist * Math.sin((2 * Math.PI * j) / n)
        this.add(
          x + (axis === 'x' ? 0 : u),
          y + (axis === 'y' ? 0 : axis === 'x' ? u : v),
          z + (axis === 'z' ? 0 : v),
          radius,
          part,
        )
      }
    }
  }
  private wing(f: Wing) {
    const p = planform(f),
      l = f.length
    const sections = f.sailplane ? 26 : 14
    const r = p.span / (sections * 1.33)
    for (const s of [-1, 1]) {
      for (let i = 1; i <= sections; i++) {
        const u = (i / sections) * (1 - r / p.span)
        const chord = p.chord * mix(1, p.tip, u)
        const count = Math.max(1, Math.ceil((chord - 2 * r) / (r * 1.32)))
        for (let j = 0; j <= count; j++) {
          const t = mix(Math.min(0.5, r / chord), Math.max(0.5, 1 - r / chord), j / count)
          const y = p.height + wingHeight(p, u) + 4 * p.camber * t * (1 - t) * chord
          this.add(s * u * p.span, y, p.root + u * p.sweep + chord * t, r)
        }
      }
    }
    if (f.sailplane) {
      this.spine(-0.39, 0.26, 0.043, 0.015)
      this.spine(0.25, 0.755, 0.013, 0.014)
      this.disk(0, 0.036, -0.404, 0.114, 'z', 'folding')
      for (let j = 0; j < 7; j++) this.add(0, 0.031 + j * 0.029, 0.716 + 0.011 * j, 0.027)
      for (let n = -7; n <= 7; n++) this.add(n * 0.036, 0.216, 0.765 + 0.004 * Math.abs(n), 0.028)
      this.add(0, -0.053, 0.009, 0.033)
      return
    }
    if (f.tiltrotor) {
      this.spine(-0.183, 0.194, 0.051, 0.004)
      this.spine(0.18, 0.52, 0.015, 0.007)
      this.disk(0, 0.062, 0.363, 0.1016, 'y')
      for (const s of [-1, 1]) {
        this.disk(s * 0.282, 0.059, -0.133, 0.1016, 'y', 'nacelle')
        for (let j = 1; j <= 6; j++) this.add(s * 0.03 * j, 0.006 + 0.021 * j, 0.461 + 0.012 * j, 0.032)
      }
      this.radius = Math.max(this.radius, 0.49)
      return
    }
    const prop = f.engine === 'prop'
    this.spine(-l * 0.373, l * 0.37, l * 0.073, l * 0.01)
    this.spine(-l * 0.488, -l * 0.39, l * 0.044, 0)
    this.add(0, 0.084 * l, -0.118 * l, 0.062 * l)
    if (prop) this.disk(0, 0.005 * l, -0.479 * l, (f.id === 'pattern' ? 0.153 : 0.14) * l, 'z')
    for (const s of [-1, 1]) {
      for (let i = 1; i <= 5; i++)
        this.add(s * l * (prop ? 0.04 : 0.03) * i, l * (prop ? 0.058 : -0.005), l * (0.385 + 0.009 * i), l * 0.038)
      for (let i = 1; i <= 4; i++)
        this.add(
          f.engine === 'jet' ? s * 0.099 * l : 0,
          (prop ? 0.053 : 0) * l + 0.045 * l * i,
          l * (0.342 + 0.021 * i),
          l * 0.042,
        )
      const wheel = (prop ? 0.039 : 0.03) * l
      this.add(
        s * p.span * (prop ? 0.248 : 0.204),
        wheel - f.clearance,
        l * (f.id === 'pattern' ? -0.178 : 0.066),
        wheel,
        'wheel',
      )
    }
    this.add(0, l * 0.029 - f.clearance, l * (f.id === 'pattern' ? 0.445 : -0.283), l * 0.029, 'wheel')
  }
  private transform(out: Vector3, offset: Vector3, q: Quaternion, pos: Vector3) {
    return out.copy(offset).applyQuaternion(q).add(pos)
  }
  sweep(a: Vector3, b: Vector3, pose: SweepPose, check: Check) {
    // Bound the small circular arc missed by linear endpoint interpolation.
    // cos(half angle) is the absolute quaternion dot product.
    const arc = 1 - Math.min(1, Math.abs(pose.previousQ.dot(pose.q)))
    const d = pose.dyn
    for (const { point, radius, part } of this.contacts) {
      const off = this.local.copy(point)
      if (part === 'wheel') {
        if (d.gear < 0.025) continue
        off.y *= d.gear
      }
      if (part === 'folding' && d.rotor * this.frame.maxRPM < 600) continue
      if (part === 'nacelle') {
        const angle = -Math.PI * 0.5 * d.nacelle
        const y = off.y - 0.011,
          z = off.z + 0.133
        off.y = 0.011 + Math.cos(angle) * y - Math.sin(angle) * z
        off.z = -0.133 + Math.sin(angle) * y + Math.cos(angle) * z
      }
      this.transform(this.left, off, pose.previousQ, a)
      this.transform(this.right, off, pose.q, b)
      const hit = check(this.left, this.right, radius + off.length() * arc)
      if (hit) return hit
    }
    return null
  }
}
