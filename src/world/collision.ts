import type { Vector3 } from 'three'
import { clamp } from '../sim/math'
import { collisionData } from './collision-data'

type Box = { x: number; y: number; z: number; w: number; h: number; d: number }
type Branch = Box & { left?: Branch; right?: Branch }
export type CollisionModel = keyof typeof collisionData
export type Solid = Box &
  (
    | { shape?: undefined }
    | { shape: 'model'; root: Branch; width: number; depth: number; c: number; s: number }
    | { shape: 'tree'; stem: number; stemHeight: number; crown: number }
    | { shape: 'round'; bottom: number; top: number; axisZ?: boolean; sides?: 5 | 12 }
    | { shape: 'rod'; vx: number; vy: number; vz: number; radius: number }
  )

const shapes = new Map<string, Branch>()
const decode = new Uint8Array(128)
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
for (let i = 0; i < 64; i++) decode[alphabet.charCodeAt(i)] = i

// Each model has one shared BVH, independent of how many times it is
// placed, its scale and yaw, and which visual LOD is currently resident.
function modelBounds(name: CollisionModel) {
  const cached = shapes.get(name)
  if (cached) return cached
  const data = collisionData[name]
  const component = (i: number) => ((decode[data.charCodeAt(i)] << 6) + decode[data.charCodeAt(i + 1)]) / 4095
  function build(first: number, count: number): Branch {
    if (count === 1) {
      const i = first * 12
      const x = component(i),
        y = component(i + 2),
        z = component(i + 4)
      const w = component(i + 6) - x,
        h = component(i + 8) - y,
        d = component(i + 10) - z
      return { x: x + w / 2 - 0.5, y: y + h / 2 - 0.5, z: z + d / 2 - 0.5, w, h, d }
    }
    const mid = count >> 1
    const a = build(first, mid),
      b = build(first + mid, count - mid)
    const x0 = Math.min(a.x - a.w / 2, b.x - b.w / 2),
      x1 = Math.max(a.x + a.w / 2, b.x + b.w / 2)
    const y0 = Math.min(a.y - a.h / 2, b.y - b.h / 2),
      y1 = Math.max(a.y + a.h / 2, b.y + b.h / 2)
    const z0 = Math.min(a.z - a.d / 2, b.z - b.d / 2),
      z1 = Math.max(a.z + a.d / 2, b.z + b.d / 2)
    return {
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      z: (z0 + z1) / 2,
      w: x1 - x0,
      h: y1 - y0,
      d: z1 - z0,
      left: a,
      right: b,
    }
  }
  const root = build(0, data.length / 12)
  shapes.set(name, root)
  return root
}

export function modelSolid(
  name: CollisionModel,
  x: number,
  base: number,
  z: number,
  width: number,
  h: number,
  depth: number,
  yaw = 0,
): Solid {
  const c = Math.cos(yaw),
    s = Math.sin(yaw)
  return {
    shape: 'model',
    root: modelBounds(name),
    x,
    y: base + h / 2,
    z,
    w: Math.abs(width * c) + Math.abs(depth * s),
    h,
    d: Math.abs(width * s) + Math.abs(depth * c),
    width,
    depth,
    c,
    s,
  }
}

// Distance from a point to a closed interval, retaining the sign.
function gap(x: number, h: number) {
  return x > h ? x - h : x < -h ? x + h : 0
}

// The distance squared to a box is a piecewise quadratic along a segment.
// Split at the six face planes and minimize each quadratic analytically.
// Slab expansion alone reports false hits a full radius beyond corners.
const splits = new Float64Array(8)
function cut(t: number, n: number) {
  if (t <= 0 || t >= 1) return n
  let k = n
  while (k > 0 && splits[k - 1] > t) {
    splits[k] = splits[k - 1]
    k--
  }
  splits[k] = t
  return n + 1
}

function box(
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  w: number,
  h: number,
  d: number,
  r: number,
) {
  let lo = 0,
    hi = 1
  if (dx) {
    const u = (-w - r - x) / dx,
      v = (w + r - x) / dx
    lo = Math.max(lo, Math.min(u, v))
    hi = Math.min(hi, Math.max(u, v))
  } else if (Math.abs(x) > w + r) return false
  if (lo > hi) return false
  if (dy) {
    const u = (-h - r - y) / dy,
      v = (h + r - y) / dy
    lo = Math.max(lo, Math.min(u, v))
    hi = Math.min(hi, Math.max(u, v))
  } else if (Math.abs(y) > h + r) return false
  if (lo > hi) return false
  if (dz) {
    const u = (-d - r - z) / dz,
      v = (d + r - z) / dz
    lo = Math.max(lo, Math.min(u, v))
    hi = Math.min(hi, Math.max(u, v))
  } else if (Math.abs(z) > d + r) return false
  if (lo > hi) return false
  if (!r) return true
  const rr = r * r + 1e-13
  if (gap(x + dx * lo, w) ** 2 + gap(y + dy * lo, h) ** 2 + gap(z + dz * lo, d) ** 2 <= rr) return true
  if (!(dx || dy || dz) || hi === lo) return false
  let n = 1
  if (dx) n = cut((w - x) / dx, cut((-w - x) / dx, n))
  if (dy) n = cut((h - y) / dy, cut((-h - y) / dy, n))
  if (dz) n = cut((d - z) / dz, cut((-d - z) / dz, n))
  splits[n] = 1
  for (let i = 0; i < n; i++) {
    const start = Math.max(lo, splits[i]),
      end = Math.min(hi, splits[i + 1])
    if (start >= end) continue
    const t = (start + end) / 2
    const u = gap(x + t * dx, w),
      v = gap(y + t * dy, h),
      p = gap(z + t * dz, d)
    const norm = (u ? dx * dx : 0) + (v ? dy * dy : 0) + (p ? dz * dz : 0)
    const step = norm ? clamp(-(dx * u + dy * v + dz * p) / norm, start - t, end - t) : 0
    if ((u ? (u + step * dx) ** 2 : 0) + (v ? (v + step * dy) ** 2 : 0) + (p ? (p + step * dz) ** 2 : 0) <= rr)
      return true
  }
  return false
}

function mesh(
  b: Branch,
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  r: number,
  w: number,
  h: number,
  d: number,
): boolean {
  if (!box(x - w * b.x, y - h * b.y, z - d * b.z, dx, dy, dz, (w * b.w) / 2, (h * b.h) / 2, (d * b.d) / 2, r))
    return false
  return !b.left || mesh(b.left, x, y, z, dx, dy, dz, r, w, h, d) || mesh(b.right!, x, y, z, dx, dy, dz, r, w, h, d)
}

function ring(n: number) {
  const angle = Math.PI / n
  const faces = Array.from({ length: n }, (_, i) => ({
    x: Math.sin((2 * i + 1) * angle),
    z: Math.cos((2 * i + 1) * angle),
  }))
  return { faces, normal: Math.cos(angle), tangent: Math.sin(angle) }
}
const rings = { 5: ring(5), 12: ring(12) }

// Circular and polygonal frusta are convex. The derivative of squared
// distance brackets the closest approach even on a grazing sweep.
function frustum(
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  h: number,
  lower: number,
  upper: number,
  r: number,
  sides?: 5 | 12,
) {
  if (Math.max(y, y + dy) < -r || Math.min(y, y + dy) > h + r) return false
  const polygon = sides ? rings[sides] : undefined
  const c = polygon?.normal ?? 1,
    s = polygon?.tangent ?? 0
  const slope = upper - lower,
    den = h * h + slope * slope,
    flat = h * h + slope * slope * c * c,
    rr = r * r + 1e-13
  let lo = 0,
    hi = 1
  for (let i = 0; i < 44; i++) {
    const t = (lo + hi) * 0.5
    const px = x + dx * t,
      py = y + dy * t,
      pz = z + dz * t
    let u = 0,
      v = 0,
      du = 0,
      dv = 0
    if (polygon) {
      // Express the point in the sector facing it. At a fixed height
      // the closest edge is a segment at u=radius*c, |v|<=radius*s.
      let nx = 0,
        nz = 0
      for (const face of polygon.faces) {
        const along = px * face.x + pz * face.z
        if (along > u) {
          u = along
          nx = face.x
          nz = face.z
        }
      }
      const lateral = px * nz - pz * nx
      v = Math.abs(lateral)
      du = nx * dx + nz * dz
      dv = Math.sign(lateral) * (nz * dx - nx * dz)
    } else {
      u = Math.sqrt(px * px + pz * pz)
      if (u) du = (px * dx + pz * dz) / u
    }
    // Project onto a cap, sloping face, or the corner shared by two faces.
    let k = clamp(py / h)
    if (u > (lower + slope * k) * c) {
      k = clamp(((u - lower * c) * slope * c + py * h) / flat)
      if (v > (lower + k * slope) * s) k = clamp(((u * c + v * s - lower) * slope + py * h) / den)
    }
    const rad = lower + slope * k
    const gu = Math.max(0, u - rad * c),
      gv = Math.max(0, v - rad * s),
      gy = py - h * k
    const distance = gu * gu + gv * gv + gy * gy
    if (distance <= rr) return true
    const gradient = gu * du + gv * dv + gy * dy
    // A supporting tangent bounds the distance over the entire interval.
    if (distance - Math.abs(gradient) * (hi - lo) > rr) return false
    if (gradient > 0) hi = t
    else lo = t
  }
  return true
}

function rod(
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  vx: number,
  vy: number,
  vz: number,
  r: number,
) {
  x += vx / 2
  y += vy / 2
  z += vz / 2
  const uu = dx * dx + dy * dy + dz * dz,
    vv = vx * vx + vy * vy + vz * vz
  const uv = dx * vx + dy * vy + dz * vz,
    ur = dx * x + dy * y + dz * z,
    vr = vx * x + vy * y + vz * z
  const det = uu * vv - uv * uv
  let t = det > Number.EPSILON * uu * vv ? clamp((uv * vr - ur * vv) / det) : 0
  let s = (uv * t + vr) / vv
  if (s < 0 || s > 1) {
    s = clamp(s)
    if (uu) t = clamp((uv * s - ur) / uu)
  }
  return (x + dx * t - vx * s) ** 2 + (y + dy * t - vy * s) ** 2 + (z + dz * t - vz * s) ** 2 <= r * r
}

function contact(o: Solid, a: Vector3, dx: number, dy: number, dz: number, r: number) {
  const x = a.x - o.x,
    y = a.y - o.y,
    z = a.z - o.z
  if (!o.shape) return box(x, y, z, dx, dy, dz, o.w / 2, o.h / 2, o.d / 2, r)
  if (o.shape === 'model') {
    // Undo only the yaw. Rescale box bounds instead of converting a world
    // sphere into an incorrect sphere in anisotropic model space.
    const { c, s } = o
    return mesh(
      o.root,
      x * c - z * s,
      y,
      z * c + x * s,
      dx * c - dz * s,
      dy,
      dz * c + dx * s,
      r,
      o.width,
      o.h,
      o.depth,
    )
  }
  if (o.shape === 'rod') return rod(x, y, z, dx, dy, dz, o.vx, o.vy, o.vz, r + o.radius)
  if (o.shape === 'round')
    return o.axisZ
      ? frustum(x, z + o.d / 2, y, dx, dz, dy, o.d, o.bottom, o.top, r)
      : frustum(x, y + o.h / 2, z, dx, dy, dz, o.h, o.bottom, o.top, r, o.sides)
  const base = y + o.h / 2,
    crown = base - o.h + o.crown
  return (
    frustum(x, base, z, dx, dy, dz, o.stemHeight, 0.55 * o.stem, 0.18 * o.stem, r) ||
    frustum(x, crown, z, dx, dy, dz, 0.32 * o.crown, 0.12 * o.w, 0.5 * o.w, r) ||
    frustum(x, crown - 0.32 * o.crown, z, dx, dy, dz, 0.68 * o.crown, 0.5 * o.w, 0.08 * o.w, r)
  )
}

// Broad phase only. Traverse the Z span of each crossed X slab, rather
// than walking a whole bounding rectangle on long diagonal sight lines.
export class Grid {
  private readonly buckets = new Map<number, number[]>()
  private readonly visited: Uint32Array
  private pass = 0
  constructor(
    private readonly solids: Solid[],
    readonly cell: number,
  ) {
    this.visited = new Uint32Array(solids.length)
    for (let i = 0; i < solids.length; i++) {
      const o = solids[i]
      for (let x = Math.floor((o.x - o.w / 2) / cell); x <= Math.floor((o.x + o.w / 2) / cell); x++)
        for (let z = Math.floor((o.z - o.d / 2) / cell); z <= Math.floor((o.z + o.d / 2) / cell); z++) {
          const k = x * 65536 + z
          const list = this.buckets.get(k)
          if (list) list.push(i)
          else this.buckets.set(k, [i])
        }
    }
  }
  test(a: Vector3, b: Vector3, r: number) {
    if (++this.pass > 0xffffffff) {
      this.visited.fill(0)
      this.pass = 1
    }
    const dx = b.x - a.x,
      dy = b.y - a.y,
      dz = b.z - a.z
    const x0 = Math.min(a.x, b.x) - r,
      x1 = Math.max(a.x, b.x) + r
    const y0 = Math.min(a.y, b.y) - r,
      y1 = Math.max(a.y, b.y) + r
    const z0 = Math.min(a.z, b.z) - r,
      z1 = Math.max(a.z, b.z) + r
    const first = Math.floor(x0 / this.cell),
      last = Math.floor(x1 / this.cell)
    for (let x = first; x <= last; x++) {
      let minZ = z0,
        maxZ = z1
      if (first !== last && dx) {
        const u = a.z + dz * clamp((x * this.cell - r - a.x) / dx)
        const v = a.z + dz * clamp(((x + 1) * this.cell + r - a.x) / dx)
        minZ = Math.min(u, v) - r
        maxZ = Math.max(u, v) + r
      }
      for (let z = Math.floor(minZ / this.cell); z <= Math.floor(maxZ / this.cell); z++) {
        const list = this.buckets.get(x * 65536 + z)
        if (!list) continue
        for (let k = 0; k < list.length; k++) {
          const index = list[k]
          if (this.visited[index] === this.pass) continue
          this.visited[index] = this.pass
          const o = this.solids[index]
          if (
            o.x + o.w / 2 < x0 ||
            o.x - o.w / 2 > x1 ||
            o.y + o.h / 2 < y0 ||
            o.y - o.h / 2 > y1 ||
            o.z + o.d / 2 < z0 ||
            o.z - o.d / 2 > z1
          )
            continue
          if (contact(o, a, dx, dy, dz, r)) return true
        }
      }
    }
    return false
  }
}
