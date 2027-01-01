import { ArrayCamera, Frustum, Matrix4, Vector3, Vector4, type PerspectiveCamera, type Sphere } from 'three'
import type { Site } from '../world/site'

export const occlusionCapacity = 8
const inset = 0.08
const bias = 0.025
type Block = { x: number; y: number; z: number; w: number; h: number; d: number }

class Eye {
  readonly origin = new Vector3()
  near = 0
  private readonly projection = new Matrix4()
  private readonly frustum = new Frustum()
  update(camera: PerspectiveCamera) {
    camera.updateWorldMatrix(true, false)
    this.near = camera.near
    this.origin.setFromMatrixPosition(camera.matrixWorld)
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
  }
  accepts(b: Block) {
    // The complete shell must survive near/far clipping. Side planes
    // may crop it, since they also crop everything behind it on that ray.
    const planes = this.frustum.planes
    for (let i = 5; i >= 0; i--) {
      const { normal: n, constant } = planes[i]
      const extent = Math.abs(n.x) * b.w + Math.abs(n.y) * b.h + Math.abs(n.z) * b.d
      if (!(n.x * b.x + n.y * b.y + n.z * b.z + constant >= (i >= 4 ? extent + inset : -extent))) return false
    }
    return true
  }
}

// Each occluder contains an inscribed rectangle. A ray reaching a sphere
// beyond that rectangle and inside all four edge planes must cross the
// opaque shell first. No depth reuse, coverage samples or collision grid.
export class Occlusion {
  private readonly blocks: Block[] = []
  private readonly selected = new Array<Block>(occlusionCapacity)
  private readonly scores = new Float64Array(occlusionCapacity)
  private readonly left = new Eye()
  private readonly right = new Eye()
  private readonly center = new Vector3()
  private readonly normal = new Vector3()
  private readonly across = new Vector3()
  private readonly up = new Vector3()
  private readonly a = new Vector3()
  private readonly b = new Vector3()

  // Stable references for a TSL uniformArray. Test a group of five world
  // planes with dot(plane.xyz, center) + plane.w > radius on every plane.
  readonly planes = Array.from({ length: 5 * occlusionCapacity }, () => new Vector4(0, 0, 0, -1))
  count = 0
  get active() {
    return this.count > 0
  }
  get candidates() {
    return this.blocks.length
  }

  constructor(site: Pick<Site, 'place' | 'props'>, enableHarbour = false) {
    const id = site.place.id
    if (id !== 'metro' && !(enableHarbour && id === 'docks')) return
    for (const { kind, x, y, z, w, h, d } of site.props) {
      // facades() draws a closed opaque BoxGeometry. Window scenery is
      // colour-only. Scenery.addProp draws the other cores as solid boxes.
      if (kind !== 'office' && !(id === 'docks' && (kind === 'factory' || kind === 'container'))) continue
      if (Math.min(w, h, d) <= 2 * inset) continue
      this.blocks.push({ x, y, z, w: w * 0.5, h: h * 0.5, d: d * 0.5 })
    }
  }

  update(camera: PerspectiveCamera, rightEye?: PerspectiveCamera) {
    const previous = this.count
    this.count = 0
    if (!this.candidates) return
    const views = camera instanceof ArrayCamera ? camera.cameras : undefined
    if (views && !rightEye && views.length === 2) {
      camera = views[0]
      rightEye = views[1]
    }
    if (
      !(camera instanceof ArrayCamera || rightEye instanceof ArrayCamera) &&
      camera.layers.isEnabled(0) &&
      (!rightEye || rightEye.layers.isEnabled(0))
    ) {
      this.left.update(camera)
      if (rightEye) this.right.update(rightEye)
      const eye = this.left.origin
      const other = rightEye ? this.right.origin : eye
      // Cap tower height in the ranking so street-level blockers win
      // against very tall, distant ones. Prefer walls over roofs.
      const height = Math.max(12, eye.y)
      let used = 0
      for (const box of this.blocks) {
        // Rank by approximate angular cover. Scores only select work and
        // cannot prove occlusion. Avoid sorting or allocating per frame.
        const dx = Math.max(0, Math.abs(box.x - eye.x) - box.w)
        const dy = Math.max(0, Math.abs(box.y - eye.y) - box.h)
        const dz = Math.max(0, Math.abs(box.z - eye.z) - box.d)
        const distance2 = dx * dx + dy * dy + dz * dz
        if (distance2 <= inset * inset) continue
        const distance = Math.sqrt(distance2)
        const area = (dx * box.d + dz * box.w) * Math.min(box.h, height) + 0.25 * dy * box.w * box.d
        const score = (area * Math.min(1, box.h / (0.5 + dy))) / (distance2 * distance)
        if (score < 0.00015 || (used === occlusionCapacity && score <= this.scores[used - 1])) continue
        if (!this.left.accepts(box) || (rightEye && !this.right.accepts(box))) continue
        let index = Math.min(used, occlusionCapacity - 1)
        for (; index && this.scores[index - 1] < score; index--) {
          this.scores[index] = this.scores[index - 1]
          this.selected[index] = this.selected[index - 1]
        }
        this.scores[index] = score
        this.selected[index] = box
        if (used < occlusionCapacity) used++
      }
      const near = rightEye ? Math.min(this.left.near, this.right.near) : this.left.near
      for (let i = 0; i < used; i++) this.add(this.selected[i], eye, other, near)
    }
    for (let i = 5 * this.count; i < 5 * previous; i++) this.planes[i].set(0, 0, 0, -1)
  }

  private add(box: Block, eye: Vector3, other: Vector3, near: number) {
    const n = this.normal,
      u = this.across,
      v = this.up,
      p = this.center
    const { x, y, z, w, h, d } = box
    const dx = x - eye.x,
      dy = y - eye.y,
      dz = z - eye.z
    const gapX = Math.max(0, Math.abs(dx) - w)
    const gapZ = Math.max(0, Math.abs(dz) - d)
    const gapY = Math.max(0, Math.abs(dy) - h)
    p.set(x, y, z)
    let width: number, height: number
    if (gapY * w * d > (gapX * d + gapZ * w) * h) {
      n.set(0, Math.sign(dy), 0)
      p.y -= n.y * (h - inset)
      u.set(1, 0, 0)
      v.set(0, 0, 1)
      width = w - inset
      height = d - inset
    } else {
      if (gapX && gapZ) {
        // The diagonal between silhouette corners covers both visible
        // walls. Its endpoints stay strictly inside the real box.
        u.set(Math.sign(dz) * (w - inset), 0, -Math.sign(dx) * (d - inset))
        width = u.length()
        u.multiplyScalar(1 / width)
        n.set(-u.z, 0, u.x)
      } else if (gapX) {
        n.set(Math.sign(dx), 0, 0)
        p.x -= n.x * (w - inset)
        u.set(0, 0, 1)
        width = d - inset
      } else {
        n.set(0, 0, Math.sign(dz))
        p.z -= n.z * (d - inset)
        u.set(1, 0, 0)
        width = w - inset
      }
      v.set(0, 1, 0)
      height = h - inset
    }
    this.a.subVectors(p, eye)
    this.b.subVectors(p, other)
    const left = this.a.dot(n),
      right = this.b.dot(n)
    if (!(left > inset && right > inset && width > 0 && height > 0)) return
    // Leave at least four depth24 steps between the rectangle and a
    // rejected sphere. For plane distance D, depth Z and gap t the depth
    // separation is >= near*t / ((D+t)*Z). Bound Z by the farthest corner.
    const farthest = Math.max(this.a.length(), this.b.length()) + Math.sqrt(width * width + height * height)
    const precision = near * 2 ** 22 - farthest
    if (!(precision > 0)) return
    const depthBias = bias + (Math.max(left, right) * farthest) / precision
    const start = 5 * this.count++
    this.planes[start].set(n.x, n.y, n.z, -n.dot(p) - depthBias)
    this.edge(start + 1, u, width, left, right)
    this.edge(start + 2, u.negate(), width, left, right)
    this.edge(start + 3, v, height, left, right)
    this.edge(start + 4, v.negate(), height, left, right)
  }

  private edge(index: number, axis: Vector3, half: number, left: number, right: number) {
    // At depth t >= 0 beyond the rectangle, the inward half-space is
    // axis·(point - center) + half > slope * t. The steeper of the two
    // eye slopes is sufficient for both eyes, including off-axis views.
    const slope = Math.max((axis.dot(this.a) - half) / left, (axis.dot(this.b) - half) / right)
    const n = this.normal,
      p = this.center
    const x = axis.x - n.x * slope,
      y = axis.y - n.y * slope,
      z = axis.z - n.z * slope
    const scale = 1 / Math.sqrt(1 + slope * slope)
    this.planes[index].set(x * scale, y * scale, z * scale, (half - x * p.x - y * p.y - z * p.z) * scale - bias)
  }

  hidden(s: Sphere) {
    return this.hiddenXYZ(s.center.x, s.center.y, s.center.z, s.radius)
  }
  hiddenXYZ(x: number, y: number, z: number, radius: number) {
    if (!(radius >= 0)) return false
    for (let i = 0; i < 5 * this.count; i += 5) {
      let j = i
      for (; j < i + 5; j++) {
        const p = this.planes[j]
        if (!(p.x * x + p.y * y + p.z * z + p.w > radius)) break
      }
      if (j === i + 5) return true
    }
    return false
  }
}
