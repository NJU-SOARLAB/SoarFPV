import * as T from 'three/webgpu'
import { positionGeometry, positionWorld, smoothstep, texture } from 'three/tsl'
import { motorArms, retractable, type Frame } from '../sim/fleet'
import type { Flight } from '../sim/flight'
import { smooth } from '../sim/math'
import type { Site } from '../world/site'
import type { Terrain } from './landscape'
import { TilePool } from './terrain-grid'
import { meadowPavement } from '../world/meadow'

// A small number of soft, body-space ellipsoids approximate the solid angle
// subtended by each component. A span vector also permits swept surfaces.
class Part {
  readonly span = new T.Vector3()
  readonly rotation = new T.Quaternion()
  guard = false
  rim = 0
  move?: (ship: Flight) => void
  x = 0
  z = 0
  xx = 0
  xz = 0
  zz = 0
  weight = 0
  constructor(
    readonly center: T.Vector3,
    readonly rx: number,
    readonly ry: number,
    readonly rz: number,
    public opacity: number,
    readonly foot: boolean,
  ) {}
}

function airframe(f: Frame) {
  const parts: Part[] = []
  function part(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    strength: number,
    foot = false,
  ) {
    const piece = new Part(new T.Vector3(x, y, z), rx, ry, rz, strength, foot)
    parts.push(piece)
    return piece
  }
  const l = f.length,
    r = f.span / 2,
    ground = -f.clearance
  if (f.kind === 'quad') {
    // Stations from the Blender decks in workshop.py and camera_drones.py.
    const aura = f.cameraRig === 'gimbal',
      omni = f.cameraRig === 'array'
    const w = aura ? 0.046 : omni ? 0.0425 : f.prop === 3 ? 0.0155 : f.prop === 5 ? 0.021 : 0.023
    const d = aura ? 0.112 : omni ? 0.0465 : f.prop === 3 ? 0.043 : f.prop === 5 ? 0.068 : 0.085
    const y = omni ? -0.024 : aura ? -0.014 : 0.003
    part(0, y, 0, w, 0.015, d, 0.4)
    if (aura) part(0, -0.027, -0.112, 0.025, 0.024, 0.025, 0.29)
    const arm = motorArms(f)
    const foot = aura ? 0.008 : omni ? 0.0063 : f.prop === 3 ? 0.0098 : f.prop === 5 ? 0.01 : 0.0122
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = arm.x * sx,
          z = arm.z * sz
        const ax = (aura ? 0.038 : 0.012) * sx,
          az = (aura ? 0.059 : 0.012) * sz
        part((x + ax) / 2, y, (z + az) / 2, 0.009, 0.005, 0.009, 0.2).span.set((x - ax) / 2, 0, (z - az) / 2)
        part(x + (aura ? sx * 0.007 : 0), ground + 0.003, z + (aura ? sz * 0.006 : 0), foot, 0.003, foot, 0.5, true)
        const blade = f.prop * 0.0127
        const disc = part(x, f.hubY ?? 0.016, z, blade, 0.003, blade, f.guarded ? 0.118 : 0.058)
        disc.guard = !!f.guarded
      }
  } else if (f.kind === 'heli') {
    // Canopy, torque tube, tail casing and skids from models/heli.ts.
    part(0, 0, -0.095 * l, 0.079 * l, 0.097 * l, 0.208 * l, 0.4)
    part(0, 0.019 * l, 0.37 * l, (f.aerobatic ? 0.029 : 0.018) * l, 0.019 * l, 0.3 * l, 0.15)
    part(0, 0.02 * l, 0.64 * l, 0.027 * l, 0.095 * l, 0.054 * l, 0.11)
    for (const s of [-1, 1])
      part(0.09 * s * l, ground + 0.007 * l, -0.017 * l, 0.008 * l, 0.007 * l, 0.146 * l, 0.47, true)
    const disc = part(0, 0.198 * l, 0, r, 0.006, r, 0.032)
    const tilt = new T.Euler()
    disc.move = (ship) => disc.rotation.setFromEuler(tilt.set(ship.dyn.surfaces.x, 0, -ship.dyn.surfaces.z))
  } else {
    // Taper, sweep, dihedral and wheel pivots mirror models/wing.ts.
    const zmo = !!f.tiltrotor,
      trainer = f.id === 'trainer',
      sport = f.id === 'pattern',
      prop = f.engine === 'prop'
    const root = zmo ? -0.05 : (trainer ? -0.188 : sport ? -0.16 : f.engine === 'jet' ? -0.155 : -0.131) * l
    const chord = zmo ? 0.206 : (trainer ? 0.254 : sport ? 0.242 : f.engine === 'jet' ? 0.386 : 0.362) * l
    const sweep = zmo ? 0.041 : (trainer ? 0.017 : sport ? 0.086 : f.engine === 'jet' ? 0.287 : 0.222) * l
    const rise = zmo ? 0.004 : (trainer ? 0.063 : 0.019) * r
    const y = zmo ? 0.022 : trainer ? 0.152 * l : sport ? -0.018 * l : 0
    if (zmo) {
      part(0, 0, -0.019, 0.057, 0.04, 0.202, 0.36)
      part(0, 0.006, 0.35, 0.012, 0.011, 0.157, 0.14)
      part(0, 0.062, 0.363, 0.1016, 0.003, 0.1016, 0.043)
    } else {
      part(0, 0, (prop ? -0.137 : 0.017) * l, (prop ? 0.075 : 0.094) * l, (prop ? 0.09 : 0.074) * l, 0.346 * l, 0.36)
      part(0, 0.012 * l, (prop ? 0.298 : -0.354) * l, 0.041 * l, 0.04 * l, 0.188 * l, 0.21)
    }
    function wheel(x: number, z: number, rad: number) {
      const tyre = part(x, ground + rad, z, rad * 0.32, rad, rad * 0.88, 0.55, true)
      if (!retractable(f)) return
      const pivot = new T.Vector3(x * 0.21, -0.038 * l, z * 0.59)
      const offset = tyre.center.clone().sub(pivot)
      const stowed = new T.Quaternion().setFromUnitVectors(
        offset.clone().normalize(),
        new T.Vector3(-Math.sign(x) * 0.16, -0.016, x === 0 ? -1 : 1).normalize(),
      )
      tyre.move = (ship) => {
        const extended = smooth(0, 1, ship.dyn.gear)
        tyre.opacity = 0.55 * extended
        tyre.rotation.identity().slerp(stowed, 1 - extended)
        tyre.center.copy(offset).applyQuaternion(tyre.rotation).add(pivot)
      }
    }
    for (const s of [-1, 1]) {
      for (const u of [0.25, 0.75]) {
        const c = chord * (1 - (1 - f.tip) * u)
        part(s * u * r, y + rise * u, root + sweep * u + c * 0.5, 0.01, c * 0.048, c * 0.5, 0.19).span.set(
          s * r * 0.28,
          rise * 0.28,
          (sweep + chord * (f.tip - 1) * 0.5) * 0.28,
        )
      }
      if (zmo) {
        part(0.026 * s, -0.055, 0.014, 0.008, 0.006, 0.091, 0.43, true)
        part(0.099 * s, 0.075, 0.514, 0.015, 0.007, 0.047, 0.13).span.set(s * 0.099, 0.068, 0.035)
        const hub = part(s * 0.282, 0.059, -0.133, 0.1016, 0.003, 0.1016, 0.052)
        hub.move = (ship) => {
          const angle = -ship.dyn.nacelle * Math.PI * 0.5
          hub.rotation.set(Math.sin(angle * 0.5), 0, 0, Math.cos(angle * 0.5))
          hub.center.set(s * 0.282, 0.011 + Math.cos(angle) * 0.048, -0.133 + Math.sin(angle) * 0.048)
        }
      } else {
        const span = (prop ? 0.231 : 0.178) * l
        part(
          s * span * 0.5,
          (prop ? 0.059 : 0.0) * l,
          (prop ? 0.39 : 0.414) * l,
          span * 0.54,
          0.008 * l,
          0.057 * l,
          0.12,
        )
        wheel(s * r * (prop ? 0.248 : 0.204), (sport ? -0.178 : 0.066) * l, (prop ? 0.039 : 0.03) * l)
      }
    }
    if (!zmo) wheel(0, (sport ? 0.445 : -0.283) * l, (sport ? 0.018 : 0.029) * l)
  }
  return parts
}

// Composite on a small shared footprint before the draw. A close FPV camera
// can fill half a screen with the patch; individual overlapping translucent
// discs would shade the same pixels for every wheel, arm and propeller.
const resolution = 72
const stripX = [-26.25, -8.75, 8.75, 26.25, Infinity]
const stripZ = [-155, -106, 38, 155, Infinity]
const meadowX = [-11, 11, 48, 86, Infinity]
const meadowZ = [-240, -130, -97, -85, 85, 97, 130, 240, Infinity]

export class LandingShadow extends T.Mesh<T.BufferGeometry, T.MeshBasicNodeMaterial> {
  private readonly mask = new Float32Array(resolution ** 2)
  private readonly parts: Part[]
  private readonly basis = new T.Matrix4()
  private readonly q = new T.Quaternion()
  private readonly body = new T.Quaternion()
  private cos = 1
  private sin = 0
  private empty = true
  private readonly local = new T.Vector3()
  private readonly span = new T.Vector3()
  private readonly data = new T.InterleavedBuffer(new Float32Array(1024 * 5), 5).setUsage(T.DynamicDrawUsage)
  private readonly range = { start: 0, count: 0 }
  private readonly polygon = new Float64Array(10)
  private readonly previous = new T.Quaternion()
  private lastHeight = Infinity
  private lastCast = false
  private gear = 0
  private nacelle = 0
  private cyclic = new T.Vector3()
  private x0 = 0
  private z0 = 0
  private width = 0
  private depth = 0
  private uvScale = 1
  private cursor = 0
  constructor(
    private readonly site: Site,
    private readonly terrain?: Terrain,
  ) {
    const map = new T.DataTexture(new Uint8Array(resolution ** 2), resolution, resolution, T.RedFormat)
    map.magFilter = map.minFilter = T.LinearFilter
    const material = new T.MeshBasicNodeMaterial({
      map,
      color: 0,
      transparent: true,
      depthWrite: false,
      fog: false,
      alphaTest: 1 / 255,
    })
    const contact = texture(map).r.mul(smoothstep(0, 0.028, positionGeometry.y).oneMinus())
    material.opacityNode =
      site.water === undefined
        ? contact
        : contact.mul(smoothstep(site.water + 0.002, site.water + 0.05, positionWorld.y))
    super(new T.BufferGeometry(), material)
    this.parts = airframe(site.frame)
    this.geometry.setAttribute('position', new T.InterleavedBufferAttribute(this.data, 3, 0))
    this.geometry.setAttribute('uv', new T.InterleavedBufferAttribute(this.data, 2, 3))
    this.geometry.setDrawRange(0, 0)
    this.name = 'Landing contact'
    this.renderOrder = -0.5
    this.frustumCulled = false
    this.visible = false
  }

  private project(ship: Flight, height: number, cast: boolean) {
    const dyn = ship.dyn
    // Keep the texels under the wheels as the aircraft turns on the ground.
    // Factor out the world-Y twist. Only pitch and bank change the mask.
    const size = Math.sqrt(ship.q.w ** 2 + ship.q.y ** 2)
    const y = size > 1e-7 ? ship.q.y / size : 0
    const w = size > 1e-7 ? ship.q.w / size : 1
    this.body.set(0, -y, 0, w).multiply(ship.q)
    this.cos = w * w - y * y
    this.sin = 2 * w * y
    if (
      height === this.lastHeight &&
      cast === this.lastCast &&
      Math.abs(this.previous.dot(this.body)) > 1 - 1e-12 &&
      this.gear === dyn.gear &&
      this.nacelle === dyn.nacelle &&
      (ship.f.kind !== 'heli' || this.cyclic.equals(dyn.surfaces))
    )
      return
    this.lastHeight = height
    this.lastCast = cast
    this.previous.copy(this.body)
    this.gear = dyn.gear
    this.nacelle = dyn.nacelle
    this.cyclic.copy(dyn.surfaces)
    // A 3-inch motor is smaller than a single outdoor shadow texel. Keep
    // its contact term even when the aircraft also casts a directional shadow.
    const near = 1 - smooth(0.06, 0.62, height - ship.clearance)
    const pcf = cast ? 0.71 + near * (ship.f.kind === 'quad' ? 0.29 : 0.17) : 1
    const fade = (1 - smooth(3.1, 4.5, height - ship.clearance)) * pcf
    // Sunlit paint reaches the shoulder of the tone curve. Let the
    // contact extend beyond the silhouette without hardening its edge.
    const daylight = this.site.indoor || this.site.place.night ? 0 : near
    let minX = Infinity,
      minZ = Infinity,
      maxX = -Infinity,
      maxZ = -Infinity
    for (let i = 0; i < this.parts.length; i++) {
      const part = this.parts[i]
      part.move?.(ship)
      const p = this.local.copy(part.center).applyQuaternion(this.body)
      const a = this.span.copy(part.span).applyQuaternion(this.body)
      const b = this.basis.makeRotationFromQuaternion(this.q.multiplyQuaternions(this.body, part.rotation)).elements
      // Project the covariance of the rotated ellipsoid onto the XZ plane.
      // The same transform gives the lowest point above the receiver.
      const u = part.rx ** 2,
        v = part.ry ** 2,
        w = part.rz ** 2
      const xx = u * b[0] ** 2 + v * b[4] ** 2 + w * b[8] ** 2 + a.x ** 2
      const yy = u * b[1] ** 2 + v * b[5] ** 2 + w * b[9] ** 2 + a.y ** 2
      const zz = u * b[2] ** 2 + v * b[6] ** 2 + w * b[10] ** 2 + a.z ** 2
      const xz = u * b[0] * b[2] + v * b[4] * b[6] + w * b[8] * b[10] + a.x * a.z
      const h = Math.max(0, height + p.y - Math.sqrt(yy))
      const size = Math.sqrt(Math.sqrt(Math.max(0, xx * zz - xz * xz)))
      const spread =
        0.009 + h * 0.151 + (part.guard ? 0 : Math.min(0.047, 0.89 * size)) + (part.foot ? 0.009 * daylight : 0)
      const falloff = 0.02 + 1.72 * size
      const strength = falloff / (falloff + h)
      const contact = part.foot
      part.weight =
        part.opacity *
        fade *
        strength *
        (contact ? strength : 1) *
        (1 + near * (contact ? 0.5 : 0.36) + 0.16 * daylight)
      part.rim = part.guard ? 0.27 * fade * (1 - smooth(0, 0.15, h)) : 0
      part.x = p.x
      part.z = p.z
      part.xx = 2.1 * xx + spread * spread
      part.zz = 2.1 * zz + spread * spread
      part.xz = 2.1 * xz
      const dx = Math.sqrt(part.xx),
        dz = Math.sqrt(part.zz)
      minX = Math.min(minX, p.x - dx)
      minZ = Math.min(minZ, p.z - dz)
      maxX = Math.max(maxX, p.x + dx)
      maxZ = Math.max(maxZ, p.z + dz)
    }
    // Transparent border for bilinear filtering, even when the surface
    // crosses a grid edge. Project each elliptical row only over its span.
    // At hover height the penumbra is wide. Shrink the active part of the
    // same texture continuously, without switching levels or reallocating.
    this.uvScale = 1 - 0.55 * smooth(0.55, 1.85, height - ship.clearance)
    const active = resolution * this.uvScale
    const dx = (maxX - minX) / (active - 2),
      dz = (maxZ - minZ) / (active - 2)
    this.x0 = minX - dx
    this.z0 = minZ - dz
    this.width = dx * active
    this.depth = dz * active
    const field = this.mask
    field.fill(0)
    for (let i = 0; i < this.parts.length; i++) {
      const p = this.parts[i]
      if (p.weight < 0.0004) continue
      // Integrate narrow skids and tyre patches over a texel. Otherwise a
      // narrow point of contact can disappear between samples during roll.
      p.xx += dx * dx
      p.zz += dz * dz
      const axis = p.xz / p.zz
      const rx2 = (p.xx - axis * p.xz) / (dx * dx)
      const rz = Math.sqrt(p.zz)
      const x = (p.x - this.x0) / dx - 0.5,
        z = (p.z - this.z0) / dz - 0.5
      const end = Math.floor(z + rz / dz)
      for (let j = Math.ceil(z - rz / dz); j <= end; j++) {
        const offset = (j - z) * dz
        const taper = 1 - (offset * offset) / p.zz
        const radius = Math.sqrt(taper * rx2)
        const center = x + (axis * offset) / dx
        const last = Math.floor(center + radius)
        for (let k = Math.ceil(center - radius); k <= last; k++) {
          const f = taper - (k - center) ** 2 / rx2
          const n = j * resolution + k
          let amount = p.weight * f * f * (1 + 1.65 * daylight * (1 - f))
          if (p.rim > 0) {
            const band = 4 * f * (1 - f)
            amount += p.rim * band ** 4
          }
          field[n] += (1 - field[n]) * amount
        }
      }
    }
    const map = this.material.map as T.DataTexture
    const bytes = map.image.data!
    let peak = 0
    for (let i = 0; i < field.length; i++) {
      peak = Math.max(peak, field[i])
      bytes[i] = Math.min(197, field[i] * 255 + 0.5)
    }
    this.empty = peak < 1.5 / 255
    map.needsUpdate = true
  }

  // Emit a rectangle or the portion on one side of a terrain cell's actual
  // diagonal. Clipping happens in XZ before evaluating the triangular plane.
  private patch(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y: number,
    sx = 0,
    sz = 0,
    diagonal = Infinity,
    sign = 1,
  ) {
    const poly = this.polygon
    let n = 0
    for (let j = 0; j < 4; j++) {
      const xa = j < 2 ? x0 : x1,
        za = j === 0 || j === 3 ? z0 : z1
      const xb = j === 0 || j === 3 ? x0 : x1,
        zb = j < 2 ? z1 : z0
      const a = (diagonal - xa - za) * sign,
        b = (diagonal - xb - zb) * sign
      if (a >= 0) {
        poly[n++] = xa
        poly[n++] = za
      }
      if (a * b < 0) {
        const t = a / (a - b)
        poly[n++] = xa + t * (xb - xa)
        poly[n++] = za + t * (zb - za)
      }
    }
    if (n < 6 || this.cursor + 3 * (n / 2 - 2) > this.data.count) return
    for (let j = 4; j < n; j += 2) {
      for (let k = 0; k < 3; k++) {
        const a = k === 0 ? 0 : j + 2 * k - 4
        const x = poly[a],
          z = poly[a + 1]
        const dx = x - this.position.x,
          dz = z - this.position.z
        const h = y + (x - x0) * sx + (z - z0) * sz
        // This thin offset clears the original paint as well as the
        // transparent finish. Opaque grass and obstacles still occlude it.
        const values = this.data.array,
          offset = this.cursor * 5
        values[offset] = dx
        values[offset + 1] = h + 0.0018 - this.position.y
        values[offset + 2] = dz
        values[offset + 3] = ((this.cos * dx - this.sin * dz - this.x0) * this.uvScale) / this.width
        values[offset + 4] = ((this.sin * dx + this.cos * dz - this.z0) * this.uvScale) / this.depth
        this.cursor++
      }
    }
  }

  private ground(x0: number, z0: number, x1: number, z1: number) {
    if (!this.terrain) return
    // Reuse the LOD and origin published to the live terrain draw. Its
    // vertices are sampled at exactly these coordinates in samplePatch.
    for (let k = 0; k < this.terrain.children.length; k++) {
      const pool = this.terrain.children[k]
      if (!(pool instanceof TilePool)) continue
      const patches = pool.geometry.attributes.patchInfo
      for (let t = 0; t < pool.geometry.instanceCount; t++) {
        const x = patches.getX(t),
          z = patches.getY(t),
          size = patches.getZ(t)
        if (x >= x1 || x + size <= x0 || z >= z1 || z + size <= z0) continue
        const d = size / pool.n
        const xEnd = Math.min(pool.n, Math.ceil((x1 - x) / d)),
          zEnd = Math.min(pool.n, Math.ceil((z1 - z) / d))
        const sample = this.site.height
        for (let j = Math.max(0, Math.floor((z0 - z) / d)); j < zEnd; j++) {
          const az = z + j * d,
            za = Math.max(z0, az),
            zb = Math.min(z1, az + d)
          for (let i = Math.max(0, Math.floor((x0 - x) / d)); i < xEnd; i++) {
            const ax = x + i * d,
              xa = Math.max(x0, ax),
              xb = Math.min(x1, ax + d)
            const a = Math.fround(sample(ax, az)),
              b = Math.fround(sample(ax + d, az)),
              c = Math.fround(sample(ax, az + d)),
              e = Math.fround(sample(ax + d, az + d))
            const diagonal = ax + az + d
            if (xa + za < diagonal) {
              const sx = (b - a) / d,
                sz = (c - a) / d
              this.patch(xa, za, xb, zb, a + sx * (xa - ax) + sz * (za - az), sx, sz, diagonal)
            }
            if (xb + zb > diagonal) {
              const sx = (e - c) / d,
                sz = (e - b) / d
              this.patch(xa, za, xb, zb, e + sx * (xa - ax - d) + sz * (za - az - d), sx, sz, diagonal, -1)
            }
          }
        }
      }
    }
  }

  update(ship: Flight, respawn = false, casting = false) {
    this.visible = false
    if (respawn) return
    const { x, y, z } = ship.pos
    const site = this.site,
      p = site.place
    const surface = site.height(x, z)
    if (surface <= (site.water ?? -Infinity) || y < surface - 0.01 || y - surface - ship.clearance >= 4.5) return
    this.position.copy(ship.pos)
    this.project(ship, y - surface, casting)
    if (this.empty) return
    this.cursor = 0
    const u = this.x0 + 0.5 * this.width,
      v = this.z0 + 0.5 * this.depth
    const cx = x + u * this.cos + v * this.sin,
      cz = z - u * this.sin + v * this.cos
    const hx = 0.5 * (Math.abs(this.cos) * this.width + Math.abs(this.sin) * this.depth)
    const hz = 0.5 * (Math.abs(this.sin) * this.width + Math.abs(this.cos) * this.depth)
    const xa = Math.max(p.id === 'docks' ? -64 : -p.half, cx - hx)
    const xb = Math.min(p.id === 'docks' ? 395 : p.half, cx + hx)
    const za = Math.max(p.id === 'docks' ? -366 : -p.depth, cz - hz)
    const zb = Math.min(p.id === 'docks' ? 366 : p.depth, cz + hz)
    if (xa >= xb || za >= zb) return
    if (site.indoor) this.patch(xa, za, xb, zb, 0)
    else {
      const meadow = p.id === 'meadow'
      const xs = meadow ? meadowX : stripX,
        zs = meadow ? meadowZ : stripZ
      let left = xa
      for (let i = 0; i < xs.length && left < xb; i++) {
        const right = Math.min(xb, xs[i])
        if (left >= right) continue
        let top = za
        for (let j = 0; j < zs.length && top < zb; j++) {
          const bottom = Math.min(zb, zs[j])
          if (top >= bottom) continue
          const ax = Math.abs((left + right) * 0.5),
            az = (top + bottom) * 0.5
          if (meadow) {
            if (ax <= 110 && Math.abs(az) < 1700)
              this.patch(left, top, right, bottom, meadowPavement((left + right) * 0.5, az))
            else this.ground(left, top, right, bottom)
          } else if (ax < 8.75 && Math.abs(az) < 155) this.patch(left, top, right, bottom, 0.006)
          else if (ax >= 8.75 && ax < 26.25 && az > -106 && az < 38) this.patch(left, top, right, bottom, 0.004)
          else if (
            p.id === 'metro' ||
            p.id === 'docks' ||
            (left >= -20 && right <= 20 && top >= -162 && bottom <= 162)
          )
            this.patch(left, top, right, bottom, 0)
          else this.ground(left, top, right, bottom)
          top = bottom
        }
        left = right
      }
    }
    if (!this.cursor) return
    this.range.count = this.cursor * 5
    this.data.clearUpdateRanges()
    this.data.updateRanges.push(this.range)
    this.data.needsUpdate = true
    this.geometry.setDrawRange(0, this.cursor)
    this.visible = true
  }
}
