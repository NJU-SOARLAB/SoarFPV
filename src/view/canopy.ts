import * as T from 'three/webgpu'
import {
  cameraPosition,
  normalLocal,
  positionGeometry,
  positionLocal,
  positionWorld,
  smoothstep,
  texture,
  varying,
  vec3,
  vec4,
  wgslFn,
} from 'three/tsl'
import type { Prop } from '../world/objects'
import type { Locale } from '../world/terrain'
import { clamp, random, smooth } from '../sim/math'
import type { ModelPart } from './model-lod-draw'
import type { Visibility } from './visibility'

// Visible foliage ranges measured in the four vertically oriented cutouts.
// Crop out the photographed stem. Its offset from the axis would otherwise
// create four more trunks, especially visible at grazing angles.
const species = {
  fir: { bottom: 0.406, top: 0.997, width: 1.21, skirt: 0.36, threshold: 0.155 },
  pine: { bottom: 0.264, top: 0.997, width: 1.12, skirt: 0.245, threshold: 0.225 },
  island_tree_01: { bottom: 0.189, top: 0.983, width: 1.15, skirt: 0.18, threshold: 0.232 },
  island_tree_02: { bottom: 0.358, top: 0.914, width: 1.075, skirt: 0.269, threshold: 0.216 },
}
export type Species = keyof typeof species

export function canopyShape(p: Prop, place: Locale) {
  const id = Math.floor(p.seed * 1000)
  const coast = place.id === 'islands'
  const young = !coast && p.h < 8
  const image: Species = coast ? (id % 2 ? 'island_tree_01' : 'island_tree_02') : !young && id % 2 ? 'fir' : 'pine'
  const profile = species[image]
  const foot = (young ? 0.164 : profile.skirt) + 0.077 * (p.seed - 0.5)
  const treeWidth = p.w * profile.width
  const crownHeight = p.h * (1 - foot)
  const stemHeight = p.h * foot + crownHeight * 0.36
  const stemWidth = p.w * (coast ? 0.097 : young ? 0.066 : 0.081)
  const palette = place.night
    ? ['#8ea5bf', '#a29681', '#7a92b6', '#828ba4', '#8ba2b9']
    : place.id === 'sierra'
      ? ['#d9e7de', '#d0e5db', '#ecebcf', '#cbdedc', '#f1f4de']
      : ['#e9edc8', '#ebf2e8', '#d2e8d6', '#fff0cc', '#e2efcf']
  return {
    image,
    treeWidth,
    crownHeight,
    stemHeight,
    stemWidth,
    tint: palette[id % palette.length],
    bark: coast ? '#827a64' : ['#705d4c', '#5f554a', '#746454'][id % 3],
    yaw: p.seed * 6.28,
  }
}

// Three staggered fans plus one steeply tilted inner fan. Its oblique
// surface fills the overhead view of the tree, which vertical cards lose.
// Each fan is still just two triangles. Radial normals describe the entire
// crown, independent of which side of a card faces the camera.
export function crownGeometry(image: Species) {
  const positions: number[] = [],
    uv: number[] = [],
    normals: number[] = [],
    indices: number[] = []
  const { bottom, top } = species[image]
  for (const [angle, low, high, baseOffset, tipOffset, radius] of [
    [0, -0.5, 0.5, -0.064, 0.04, 0.51],
    [1.04, -0.461, 0.445, 0.084, -0.089, 0.49],
    [2.13, -0.432, 0.471, -0.121, 0.077, 0.49],
    [0.57, -0.196, 0.278, 0.421, -0.395, 0.477],
  ]) {
    const c = Math.cos(angle),
      s = Math.sin(angle)
    const k = positions.length / 3
    for (let j = 0; j < 4; j++) {
      const up = j >= 2,
        right = j === 1 || j === 2
      const u = (right ? 1 : -1) * radius * (up ? 0.945 : 1)
      const v = up ? tipOffset : baseOffset
      const x = u * c - v * s,
        z = u * s + v * c
      positions.push(x, up ? high : low, z)
      normals.push(x, up ? 0.49 : 0.061, z)
      uv.push(right !== (k === 4 || k === 12) ? 0.998 : 0.002, up ? top : bottom)
    }
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  return geometry.setIndex(indices)
}

// One lighting calculation per vertex. Cool skylight reaches the interior,
// sun-facing branches catch warm light and thin needles transmit a broad
// forward lobe when the pilot looks towards the sun.
const foliage = wgslFn<T.Node[]>(`
fn foliageLight(p:vec3f, branch:vec3f, level:f32, eye:vec3f, sun:vec3f, direct:vec3f, sky:vec3f)->vec3f {
  let sight=eye-p;
  let view=sight*inverseSqrt(max(.001,dot(sight,sight)));
  let radial=normalize(branch.xz);
  let flank=dot(radial,sun.xz);
  let back=max(0.,-dot(view,sun));
  let scatter=back*back*back*(.27+.73*level);
  let wrap=clamp(.17+level*(.42+.57*sun.y)+.58*flank,.025,1.35);
  let through=vec3f(.87,1.04,.41)*scatter;
  return sky*(.72+level*.32)+direct*(vec3f(wrap)+through);
}`)

export function canopyMaterial(image: Species, map: T.Texture, place: Locale) {
  const material = new T.MeshBasicNodeMaterial({
    side: T.DoubleSide,
    alphaTest: species[image].threshold,
    alphaToCoverage: true,
    vertexColors: true,
  })
  material.name = 'Foliage ' + image
  const coastal = place.id === 'islands'
  const direct = new T.Color(place.sun).multiplyScalar(place.night ? 0.38 : coastal ? 1.05 : 1.36)
  const sky = place.id === 'sierra' ? vec3(0.62, 0.776, 0.96) : vec3(0.674, 0.787, 0.918)
  const sun = new T.Vector3(...place.angle).normalize()
  const light = varying(
    foliage(
      positionLocal,
      normalLocal,
      positionGeometry.y.add(0.5),
      cameraPosition,
      vec3(sun),
      vec3(direct.r, direct.g, direct.b),
      sky,
    ) as T.Node<'vec3'>,
  )
  const leaf = texture(map)
  const neutral = leaf.rgb.dot(vec3(0.23, 0.65, 0.12))
  const pigment = leaf.rgb.mul(0.77).add(neutral.mul(0.23))
  const gain =
    image === 'pine' ? vec3(1.025, 1.275, 0.98) : image === 'fir' ? vec3(0.83, 0.89, 0.88) : vec3(0.93, 1.09, 0.96)
  // Do not also set material.map. Three multiplies its alpha into that of
  // colorNode for shadow draws, which would thin the crown a second time.
  material.colorNode = vec4(pigment.mul(gain).mul(light), leaf.a)
  // Avoid magnifying an individual texel as a card crosses the lens. Only
  // the cards fade at arm's length. Real stems, twigs and shadows remain.
  const delta = positionWorld.sub(cameraPosition)
  material.opacityNode = smoothstep(0.26 * 0.26, 1.12 * 1.12, delta.dot(delta))
  return material
}

type Spot = { x: number; z: number; pin: number; range: number; distance: number }
type Batch = { nearby: readonly Spot[] }
type Key = string | number
type Row = { matrix: T.BufferAttribute; start: number; saved?: Float32Array; crown: boolean; scale: number }
type Forest = {
  rows: Map<Key, Row[]>
  selected: Set<Key>
  pending: Set<Key>
  materials: Partial<Record<Species, T.Material>>
}
const forests = new WeakMap<Visibility, Forest>()
const models = new Map<string, Species>([
  ['pine', 'pine'],
  ['fir', 'fir'],
  ['sapling', 'pine'],
  ['coastal', 'island_tree_01'],
  ['coastal2', 'island_tree_02'],
])

// The shared pin is stable across terrain refinement. City trees have no
// pin and use their exact scene coordinates before conversion to float32.
function key(x: number, z: number, pin: number) {
  return pin || x + ',' + z
}

export function registerCanopy(
  visibility: Visibility,
  matrix: T.BufferAttribute,
  items: readonly { transform: T.Matrix4; pin: number }[],
  crown?: { image: Species; material: T.Material },
) {
  let forest = forests.get(visibility)
  if (!forest) {
    forest = { rows: new Map(), selected: new Set(), pending: new Set(), materials: {} }
    forests.set(visibility, forest)
  }
  if (crown) forest.materials[crown.image] = crown.material
  for (let i = 0; i < items.length; i++) {
    const e = items[i].transform.elements
    const id = key(e[12], e[14], items[i].pin)
    let rows = forest.rows.get(id)
    if (!rows) forest.rows.set(id, (rows = []))
    rows.push({ matrix, start: 16 * i, scale: 1, crown: !!crown })
  }
}

// Keep the anchor, pins, conservative bounds, indirect counts and colours
// intact. Only upload changed basis vectors, for both eye and sun draws.
// A nonsingular sub-pixel scale keeps inverse-transpose normals finite.
function resize(rows: Row[] | undefined, inner: number) {
  if (!rows) return
  for (const row of rows) {
    const scale = row.crown || inner === 1 ? inner : 0.000001
    if (row.scale === scale) continue
    const { matrix, start } = row
    const a = matrix.array
    const saved = (row.saved ??= new Float32Array(a.subarray(start, start + 12)))
    for (let i = 0; i < 12; i++) a[start + i] = saved[i] * scale
    row.scale = scale
    matrix.addUpdateRange(start, 12)
    matrix.needsUpdate = true
  }
}

/** Library has already limited nearby to the available detailed instances.
 * Distance alone would remove dozens of unselected trees in dense stands. */
export function syncCanopy(visibility: Visibility, batches: ReadonlyMap<string, Batch>) {
  const forest = forests.get(visibility)
  if (!forest) return
  const { selected, pending, rows } = forest
  for (const name of models.keys()) {
    const batch = batches.get(name)
    if (!batch) continue
    for (const spot of batch.nearby) {
      const id = key(spot.x, spot.z, spot.pin)
      pending.add(id)
      // Even the full fir scan's twigs project to only 2.7% of the tree
      // envelope. Retain an inner layer beneath the detailed outer shoots.
      const close = name === 'fir' ? 0.88 : name === 'sapling' ? 0.72 : 0.8
      const outer = smooth(0.42, 1, spot.range / spot.distance)
      resize(rows.get(id), close + (0.987 - close) * outer)
    }
  }
  for (const id of selected) if (!pending.has(id)) resize(rows.get(id), 1)
  selected.clear()
  forest.selected = pending
  forest.pending = selected
}

/** Restore branch volume near the pilot using the scan's own twig locations.
 * One small instanced primitive shared across all of a model's index levels.
 * Its leaves use the exact same sampler, tint and lighting as the far crown. */
export function appendTreeFoliage(id: string, parts: ModelPart[], visibility: Visibility) {
  const image = models.get(id)
  if (!image) return
  const material = forests.get(visibility)?.materials[image]
  if (!material) return
  let tips: ModelPart | undefined
  for (const part of parts) {
    const m = part.source.material
    if (!(m instanceof T.MeshStandardMaterial)) continue
    if (/_(twig|leaves)$/.test(m.name)) {
      tips = part
      m.emissive.setRGB(0.018, 0.031, 0.011)
    } else m.emissive.setRGB(0.013, 0.01, 0.007)
  }
  if (!tips) return
  const g = tips.source.geometry
  if (!g.boundingBox) g.computeBoundingBox()
  const bottom = g.boundingBox!.clone().applyMatrix4(tips.normalize).min.y
  const pos = g.attributes.position
  const point = new T.Vector3()
  const bins = Array.from({ length: 40 }, () => new T.Vector4(0, 0, 0, 0))
  for (let i = 0; i < pos.count; i++) {
    point.fromBufferAttribute(pos, i).applyMatrix4(tips.normalize)
    const { x, y, z } = point
    const angle = (Math.atan2(z, x) + Math.PI) / (2 * Math.PI)
    const layer = clamp(Math.floor((5 * (y - bottom)) / Math.max(0.01, 1 - bottom)), 0, 4)
    const bin = bins[layer * 8 + Math.min(7, Math.floor(8 * angle))]
    const weight = (x * x + z * z) ** 2
    bin.x += x * weight
    bin.y += y * weight
    bin.z += z * weight
    bin.w += weight
  }
  const rng = random(2379)
  const points: number[] = [],
    uv: number[] = [],
    colors: number[] = [],
    normals: number[] = [],
    indices: number[] = []
  const cut = species[image]
  for (const bin of bins) {
    if (!bin.w) continue
    bin.multiplyScalar(1 / bin.w)
    const angle = Math.atan2(bin.z, bin.x) + (rng() - 0.5) * 0.62
    const c = Math.cos(angle),
      s = Math.sin(angle)
    const width = 0.106 + rng() * 0.049,
      height = (0.09 + rng() * 0.062) * (1 - bottom)
    const droop = 0.05 + rng() * 0.058
    const tint = 0.78 + rng() * 0.16
    const k = points.length / 3
    for (let j = 0; j < 4; j++) {
      const up = j >= 2,
        right = j === 1 || j === 2
      const u = (right ? 1 : -1) * width * (up ? 0.84 : 1)
      const v = up ? -droop : droop
      const x = clamp(bin.x + c * v - s * u, -0.5, 0.5),
        z = clamp(bin.z + s * v + c * u, -0.5, 0.5)
      const y = clamp(bin.y + height * (up ? 1 : -1))
      points.push(x, y - 0.5, z)
      normals.push(c, 0.62, s)
      colors.push(tint, tint, tint + 0.022)
      uv.push(right !== (k % 8 === 0) ? 0.995 : 0.005, up ? cut.top : cut.bottom)
    }
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  if (!indices.length) return
  const geometry = new T.BufferGeometry().setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  parts.push({ source: new T.Mesh(geometry, material), normalize: new T.Matrix4().makeTranslation(0, 0.5, 0) })
}
