import * as T from 'three'
import { clamp, random } from '../sim/math'

// Eight pilots can each fire eight rounds a second. Keep two bounded draws
// through a full volley, even if several snapshots arrive in one frame.
type Particle = {
  life: number
  time: number
  scale: number
  length: number
  position: T.Vector3
  velocity: T.Vector3
  tint: T.Color
}

const up = new T.Vector3(0, 1, 0)
class Pool extends T.InstancedMesh {
  private readonly parts: Particle[] = []
  private used = 0
  private readonly pose = new T.Matrix4()
  private readonly turn = new T.Quaternion()
  private readonly axis = new T.Vector3()
  private readonly extent = new T.Vector3()
  private readonly paint = new T.Color()

  constructor(
    private readonly limit: number,
    private readonly spark: boolean,
  ) {
    super(
      spark ? new T.OctahedronGeometry(1, 0) : new T.CylinderGeometry(1, 1, 1, 7),
      new T.MeshBasicMaterial({
        depthWrite: false,
        transparent: true,
        toneMapped: false,
        blending: T.AdditiveBlending,
      }),
      limit,
    )
    this.frustumCulled = false
    this.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.instanceColor = new T.InstancedBufferAttribute(new Float32Array(limit * 3), 3).setUsage(T.DynamicDrawUsage)
    this.count = 0
  }

  take(seconds: number) {
    if (this.used >= this.limit) return
    // Allocate particle state on demand and reuse it in later bursts.
    const part = (this.parts[this.used] ??= {
      life: 0,
      time: 0,
      scale: 0,
      length: 0,
      position: new T.Vector3(),
      velocity: new T.Vector3(),
      tint: new T.Color(),
    })
    this.used++
    part.time = 0
    part.life = seconds
    return part
  }

  advance(dt: number) {
    for (let i = 0; i < this.used;) {
      const p = this.parts[i]
      p.time += dt
      if (p.time >= p.life) {
        this.parts[i] = this.parts[--this.used]
        this.parts[this.used] = p
        continue
      }
      const energy = 1 - p.time / p.life
      if (this.spark) {
        p.position.addScaledVector(p.velocity, dt)
        p.position.y -= 4.905 * dt * dt
        p.velocity.y -= 9.81 * dt
        p.velocity.multiplyScalar(Math.exp(-dt * 1.4))
      }
      const radius = p.scale * (0.28 + 0.72 * energy)
      this.axis.copy(p.velocity).normalize()
      this.turn.setFromUnitVectors(up, this.axis)
      const length = this.spark ? radius + p.velocity.length() * 0.015 : p.length
      this.extent.set(radius, length, radius)
      this.setMatrixAt(i, this.pose.compose(p.position, this.turn, this.extent))
      this.setColorAt(i, this.paint.copy(p.tint).multiplyScalar(energy * (this.spark ? 3.8 : 2.4)))
      i++
    }
    this.count = this.used
    if (!this.count) return
    for (const attribute of [this.instanceMatrix, this.instanceColor!]) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, this.count * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }
}

export class Feedback extends T.Group {
  private readonly trails = new Pool(32, false)
  private readonly sparks = new Pool(1280, true)
  private readonly rng = random(801274)
  constructor() {
    super()
    this.add(this.trails, this.sparks)
  }
  shot(from: T.Vector3, to: T.Vector3, hit: boolean, colour = '#ecff6c') {
    const d = to.distanceTo(from)
    const p = d > 1e-5 ? this.trails.take(0.092) : undefined
    if (p) {
      p.position.lerpVectors(from, to, 0.5)
      p.velocity.subVectors(to, from)
      p.scale = clamp(d * 0.00048, 0.013, 0.084)
      p.length = d
      p.tint.set(colour)
    }
    if (hit) this.impact(to, 0.57)
  }
  impact(pos: T.Vector3, size: number) {
    for (let i = 0; i < 20; i++) {
      const p = this.sparks.take(0.26 + this.rng() * 0.32)
      if (!p) return
      const y = 2 * this.rng() - 1,
        r = Math.sqrt(1 - y * y),
        phi = this.rng() * 2 * Math.PI
      p.position.copy(pos)
      p.velocity.set(r * Math.cos(phi), y, r * Math.sin(phi)).multiplyScalar(size * (3.7 + this.rng() * 6.6))
      p.tint.set(i % 3 ? '#ff832c' : '#ffdf82')
      p.scale = size * (0.019 + this.rng() * 0.042)
    }
  }
  update(dt: number) {
    this.trails.advance(dt)
    this.sparks.advance(dt)
  }
}
