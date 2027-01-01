import { wingHeight } from '../../sim/planform'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Vec } from '../../sim/arena'
import { clamp, mix } from '../../sim/math'

export type Mat = T.MeshStandardMaterial
export const paint = (color: T.ColorRepresentation, metalness = 0.12, roughness = 0.38) =>
  new T.MeshStandardMaterial({ color, metalness, roughness, side: T.DoubleSide })
export function lamp(color: T.ColorRepresentation) {
  const m = paint(color)
  m.emissive.set(color)
  m.emissiveIntensity = 2.8
  return m
}
export function materials(accent: string) {
  const carbon = paint(0x414653, 0.44, 0.38)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  for (let x = 0; x < 8; x++)
    for (let y = 0; y < 8; y++) {
      const dir = (x + y) % 4 < 2
      const g = ctx.createLinearGradient(x * 8, y * 8, (x + Number(dir)) * 8, (y + Number(!dir)) * 8)
      g.addColorStop(0, '#45454a')
      g.addColorStop(0.6, dir ? '#dedee8' : '#9999a0')
      g.addColorStop(1, '#727279')
      ctx.fillStyle = g
      ctx.fillRect(x * 8, y * 8, 8, 8)
    }
  carbon.map = new T.CanvasTexture(canvas)
  carbon.map.wrapS = carbon.map.wrapT = T.RepeatWrapping
  carbon.map.repeat.set(4, 4)
  carbon.map.anisotropy = 8
  return {
    carbon,
    accent: paint(accent, 0.14, 0.32),
    white: paint(0xf1f5f8, 0.13, 0.29),
    dark: paint(0x141922, 0.31, 0.36),
    steel: paint(0xb0b9c3, 0.8, 0.2),
    gold: paint(0xef9a41, 0.74, 0.29),
    rubber: paint(0x161820, 0.04, 0.81),
    canopy: paint(0x1a3954, 0.62, 0.143),
    red: paint(0xd93117),
    blue: paint(0x0069e2),
    glass: paint(0x074072, 0.64, 0.07),
    led: lamp(0x60fbe4),
    port: lamp(0xff1717),
    starboard: lamp(0x00ff78),
  }
}
export type Palette = ReturnType<typeof materials>

export const group = (parent: T.Object3D, x = 0, y = 0, z = 0) => {
  const g = new T.Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}
export function part(parent: T.Object3D, geometry: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(geometry, m)
  mesh.position.set(x, y, z)
  mesh.castShadow = mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}
export function box(
  g: T.Object3D,
  m: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0,
) {
  return part(g, r ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(w, h, d), m, x, y, z)
}
export function cylinder(
  g: T.Object3D,
  m: T.Material,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  axis: 'x' | 'y' | 'z' = 'y',
  top = r,
  n = 20,
) {
  const obj = part(g, new T.CylinderGeometry(top, r, h, n), m, x, y, z)
  if (axis === 'x') obj.rotation.z = -Math.PI / 2
  if (axis === 'z') obj.rotation.x = Math.PI / 2
  return obj
}
const up = new T.Vector3(0, 1, 0)
export function rod(g: T.Object3D, m: T.Material, start: Vec, end: Vec, r: number, n = 10) {
  const a = new T.Vector3(...start),
    b = new T.Vector3(...end)
  const obj = cylinder(g, m, 0, 0, 0, r, a.distanceTo(b), 'y', r, n)
  obj.position.lerpVectors(a, b, 0.5)
  obj.quaternion.setFromUnitVectors(up, b.sub(a).normalize())
  return obj
}
export function ring(
  g: T.Object3D,
  m: T.Material,
  x: number,
  y: number,
  z: number,
  r: number,
  s: number,
  axis: 'x' | 'y' | 'z' = 'y',
) {
  const obj = part(g, new T.TorusGeometry(r, s, 8, 44), m, x, y, z)
  if (axis === 'x') obj.rotation.y = Math.PI / 2
  if (axis === 'y') obj.rotation.x = Math.PI / 2
  return obj
}
export function cable(g: T.Object3D, m: T.Material, r: number, ...points: Vec[]) {
  const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
  return part(g, new T.TubeGeometry(curve, points.length * 5, r, 7, false), m)
}
export function ball(
  g: T.Object3D,
  m: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const mesh = part(g, new T.SphereGeometry(1, 24, 16), m, x, y, z)
  mesh.scale.set(w, h, d)
  return mesh
}
// Join adjacent parametric rows. Rings have duplicated seams for continuous UVs.
export function skin(
  rows: number,
  columns: number,
  fn: (u: number, v: number) => Vec,
  wrap?: (u: number, v: number, upper: boolean) => [number, number],
) {
  const vtx: number[] = [],
    idx: number[] = [],
    uv: number[] = []
  const stride = columns + 1 + Number(!!wrap)
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j < stride; j++) {
      const k = i * stride + j
      // Split the aft seam into independent top and bottom UV rows. No
      // triangle should interpolate across the unused part of an atlas.
      const top = j <= columns / 2
      const u = i / rows,
        v = (j - Number(!!wrap && !top)) / columns
      vtx.push(...fn(u, v))
      uv.push(...(wrap ? wrap(u, v, top) : [u, v]))
      if (i < rows && j < stride - 1 && !(wrap && j === columns / 2))
        idx.push(k, k + 1, k + stride, k + stride, k + 1, k + stride + 1)
    }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vtx, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

// Stations: longitudinal position, lateral radius, vertical radius, vertical centre.
type Station = [number, number, number, number]
export function hull(g: T.Object3D, m: T.Material, sections: Station[], squareness = 0.82) {
  const shape = (v: number) => Math.sign(v) * Math.abs(v) ** squareness
  const curves = [1, 2, 3].map((i) => new T.CatmullRomCurve3(sections.map((p) => new T.Vector3(p[0], p[i], 0))))
  return part(
    g,
    skin(sections.length * 4, 32, (u, v) => {
      const width = curves[0].getPoint(u),
        height = curves[1].getPoint(u).y,
        mid = curves[2].getPoint(u).y
      return [width.y * shape(Math.cos(v * 2 * Math.PI)), mid + height * shape(Math.sin(v * 2 * Math.PI)), width.x]
    }),
    m,
  )
}

export type WingPlan = {
  wrap?: boolean
  hinge?: number
  root: number
  span: number
  chord: number
  tip: number
  sweep: number
  rise: number
  thickness: number
  camber?: number
  bend?: { station: number; rise: number }
}
export function foilUV(side: number, start: number, end: number, leading: number, trailing: number) {
  return (u: number, v: number, upper: boolean): [number, number] => {
    const chord = mix(leading, trailing, (1 - Math.cos(v * 2 * Math.PI)) * 0.5)
    return [0.5 + 0.5 * side * mix(start, end, u), upper ? 1 - 0.5 * chord : 0.5 * chord]
  }
}
// Modified NACA four-digit thickness along swept, tapered panels.
export function sectionThickness(t: number, thickness: number) {
  return 5 * thickness * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4)
}
export function foil(g: T.Object3D, m: T.Material, p: WingPlan, side: number, u0 = 0, u1 = 1, inflate = 0) {
  return part(
    g,
    skin(
      Math.ceil((u1 - u0) * 18) + 2,
      44,
      (raw, v) => {
        const u = mix(u0, u1, raw),
          t = (1 - Math.cos(v * 2 * Math.PI)) * 0.5 * (p.hinge ?? 1)
        const chord = p.chord * mix(1, p.tip, u)
        const thick = sectionThickness(t, p.thickness)
        const cap = 0.02 + 0.98 * Math.sqrt(clamp((1 - u) * 30))
        const cut = p.hinge ? clamp((p.hinge - t) * 90) : 1
        const h =
          (v < 0.5 ? 1 : -1) * (Math.max(0, thick) * chord * cap + inflate) * cut +
          4 * (p.camber ?? 0) * t * (1 - t) * chord
        return [side * p.span * u, wingHeight(p, u) + h, p.root + p.sweep * u + t * chord]
      },
      p.wrap ? foilUV(side, u0, u1, 0, p.hinge ?? 1) : undefined,
    ),
    m,
  )
}
export function blade(
  g: T.Object3D,
  m: T.Material,
  r: number,
  chord: number,
  start = 0.12,
  end = 1,
  twist = 0.47,
  hubRadius = 0,
) {
  return part(
    g,
    skin(16, 12, (u, v) => {
      const s = mix(start, end, u)
      const sweep = chord * s ** 3 * 0.46
      const width = chord * (0.73 + 0.27 * Math.sin(Math.PI * s)) * Math.min(1, Math.sqrt((1 - s) * 9))
      // A quad blade grows out of the moulded boss. Narrow and flatten
      // the root until it clears the bell, especially on the 9.4" prop.
      const blend = hubRadius ? clamp((s * r - hubRadius) / (r * 0.21)) : 1
      const c = mix(hubRadius * 1.02, width, blend)
      const t = Math.cos(2 * Math.PI * v) * c * 0.5
      const angle = twist * (1.19 - s * 0.68) * mix(0.18, 1, blend)
      const section = hubRadius ? mix(hubRadius * 2, chord, blend) : chord
      return [s * r, Math.sin(angle) * t + Math.sin(v * 2 * Math.PI) * section * 0.048, Math.cos(angle) * t + sweep]
    }),
    m,
  )
}
export type Spin = {
  pitchGrips?: T.Group[]
  folding?: T.Group[]
  hub: T.Group
  blades: T.Group
  disc: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  sign: number
  ratio: number
}
export function rotor(
  g: T.Group,
  m: Mat,
  r: number,
  n: number,
  chord: number,
  sign: number,
  ratio = 1,
  twist = 0.47,
  hubRadius = 0,
): Spin {
  const hub = group(g),
    blades = group(hub)
  hub.rotation.y = 0.67 * sign
  const pitchGrips: T.Group[] | undefined = twist === 0 ? [] : undefined
  for (let i = 0; i < n; i++) {
    const radial = group(blades)
    radial.rotation.y = (i * 2 * Math.PI) / n
    const bearing = pitchGrips ? group(radial) : radial
    pitchGrips?.push(bearing)
    const start = hubRadius ? (0.65 * hubRadius) / r : n === 2 ? 0.063 : 0.098
    blade(bearing, m, r, chord, start, 1, twist * sign, hubRadius)
  }
  // Shutter integration leaves high-RPM blades visible as a translucent
  // swept area. Tip and root taper keep the disc from looking solid.
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const sweep = ctx.createConicGradient(0, 128, 128)
  for (let i = 0; i < n; i++) {
    for (const [t, a] of [
      [0, 0.16],
      [0.11, 0.97],
      [0.37, 0.63],
      [0.74, 0.25],
      [1, 0.16],
    ]) {
      sweep.addColorStop((i + t) / n, 'rgba(255,255,255,' + a + ')')
    }
  }
  ctx.fillStyle = sweep
  ctx.fillRect(0, 0, 256, 256)
  ctx.globalCompositeOperation = 'destination-in'
  const mask = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
  for (const [r, a] of [
    [0, 0],
    [0.07, 0.18],
    [0.21, 0.96],
    [0.49, 0.74],
    [0.86, 0.38],
    [0.97, 0.53],
    [1, 0],
  ]) {
    mask.addColorStop(r, 'rgba(255,255,255,' + a + ')')
  }
  ctx.fillStyle = mask
  ctx.fillRect(0, 0, 256, 256)
  const mat = new T.MeshBasicMaterial({
    color: m.color,
    map: new T.CanvasTexture(canvas),
    transparent: true,
    opacity: 0.53,
    side: T.DoubleSide,
    depthWrite: false,
  })
  const disc = new T.Mesh(new T.RingGeometry(hubRadius || 0.075 * r, r, 72), mat)
  disc.rotation.x = Math.PI / 2
  disc.visible = false
  g.add(disc)
  return { hub, blades, disc, sign, ratio, pitchGrips }
}

// Merge rigid parts per material. Rotors and control surfaces are separate nodes.
export function batch(root: T.Group) {
  root.updateWorldMatrix(true, true)
  const inv = root.matrixWorld.clone().invert()
  const sets = new Map<T.Material, T.BufferGeometry[]>()
  root.traverse((child) => {
    if (!(child instanceof T.Mesh)) return
    const geo = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone()
    geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, child.matrixWorld))
    if (!sets.has(child.material)) sets.set(child.material, [])
    sets.get(child.material)!.push(geo)
    child.geometry.dispose()
  })
  root.clear()
  for (const [m, geos] of sets) {
    const g = mergeGeometries(geos)
    part(root, g, m)
    for (const geo of geos) geo.dispose()
  }
}
