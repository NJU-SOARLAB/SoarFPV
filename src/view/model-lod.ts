import * as T from 'three'
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js'

type PackedIndex = { accessor: number; error: number }
type Index = { index: T.BufferAttribute; error: number }
type Pair = [Index, Index]
export type ModelIndices = Map<T.BufferGeometry, Pair>

// Extras on each glTF primitive reference ordinary meshopt accessors.
// Ask the same parser to decode them so compression, caching and component
// widths match the full mesh. Missing levels keep the previous triangles.
export async function readModelIndices(root: T.Object3D, parser: Pick<GLTFParser, 'getDependency'>) {
  const levels: ModelIndices = new Map()
  const targets = new Set<T.BufferGeometry>()
  root.traverse((node) => {
    if (node instanceof T.Mesh && node.geometry.userData.soarLod) targets.add(node.geometry)
  })
  await Promise.all(
    Array.from(targets, async (geometry) => {
      const packed: (PackedIndex | null)[] = geometry.userData.soarLod
      if (!geometry.index || !Array.isArray(packed) || packed.length !== 2) throw Error('Invalid model LOD')
      const decoded = await Promise.all(
        packed.map((level) => level && parser.getDependency('accessor', level.accessor)),
      )
      let previous = { index: geometry.index, error: 0 }
      const pair: Pair = [previous, previous]
      for (let i = 0; i < 2; i++) {
        const level = packed[i]
        if (level) {
          const index = decoded[i]
          if (
            !(index instanceof T.BufferAttribute) ||
            index.itemSize !== 1 ||
            index.normalized ||
            !(index.array instanceof Uint16Array || index.array instanceof Uint32Array) ||
            index.count === 0 ||
            index.count % 3 !== 0 ||
            index.count >= previous.index.count ||
            !Number.isFinite(level.error) ||
            level.error < previous.error
          )
            throw Error('Invalid model LOD index')
          previous = { index, error: level.error }
        }
        pair[i] = previous
      }
      levels.set(geometry, pair)
    }),
  )
  return levels
}

// Colour batches concatenate vertices in primitive order. Each reduction
// must apply the very same offsets, including unreduced small primitives.
export function mergeModelIndices(merged: T.BufferGeometry, parts: readonly T.Mesh[], levels: ModelIndices) {
  if (!parts.some((p) => levels.has(p.geometry))) return
  const ArrayType = merged.attributes.position.count < 65536 ? Uint16Array : Uint32Array
  let previous = { index: merged.index!, error: 0 }
  const pair: Pair = [previous, previous]
  for (let i = 0; i < 2; i++) {
    let count = 0,
      error = 0
    for (const { geometry } of parts) {
      const level = levels.get(geometry)?.[i]
      count += (level?.index ?? geometry.index!).count
      error = Math.max(error, level?.error ?? 0)
    }
    if (count < previous.index.count) {
      const array = new ArrayType(count)
      let start = 0,
        offset = 0
      for (const { geometry } of parts) {
        const index = levels.get(geometry)?.[i].index ?? geometry.index!
        for (let j = 0; j < index.count; j++) array[start++] = index.getX(j) + offset
        offset += geometry.attributes.position.count
      }
      previous = { index: new T.BufferAttribute(array, 1), error }
    }
    pair[i] = previous
  }
  levels.set(merged, pair)
}

// Each index buffer owns a geometry, but all reference exactly the same
// vertex attributes, including any generated trunk UVs and paint channels.
export function modelGeometries(base: T.BufferGeometry, levels: ModelIndices) {
  const meshes = [base]
  const pair = levels.get(base)
  if (!pair) return [base, base, base]
  for (const { index } of pair) {
    const previous = meshes[meshes.length - 1]
    if (index === previous.index) {
      meshes.push(previous)
      continue
    }
    const geometry = new T.BufferGeometry().setIndex(index)
    for (const name in base.attributes) geometry.setAttribute(name, base.attributes[name])
    geometry.boundingBox = base.boundingBox
    geometry.boundingSphere = base.boundingSphere
    meshes.push(geometry)
  }
  return meshes
}

// Admit coarser triangles below 0.55 px. Keep an existing level through
// slight head motion, but switch back before the estimate exceeds 0.7 px.
export function modelLevel(spanPixels: number, medium: number, far: number, previous: number) {
  if (spanPixels * far <= (previous === 2 ? 0.7 : 0.55)) return 2
  if (spanPixels * medium <= (previous >= 1 ? 0.7 : 0.55)) return 1
  return 0
}

function eyeScale(eye: T.PerspectiveCamera, pixelHeight: number, bounds: T.Sphere, pixelWidth = 0) {
  const { x, y, z } = bounds.center
  const m = eye.matrixWorldInverse.elements
  const depth = -(m[2] * x + m[6] * y + m[10] * z + m[14]) - bounds.radius
  if (depth <= eye.near) return Infinity
  // Off-axis magnification grows towards the edges of wide FPV lenses.
  const dx = m[0] * x + m[4] * y + m[8] * z + m[12]
  const dy = m[1] * x + m[5] * y + m[9] * z + m[13]
  const slope = (Math.sqrt(dx * dx + dy * dy) + bounds.radius) / depth
  const p = eye.projectionMatrix.elements
  const focal = Math.max(Math.abs(p[5]) * pixelHeight, Math.abs(p[0]) * pixelWidth) * 0.5
  return (focal * Math.sqrt(1 + slope * slope)) / depth
}

export function modelPixelScale(camera: T.PerspectiveCamera | undefined, pixelHeight: number, bounds: T.Sphere) {
  if (!camera || !(pixelHeight > 0)) return Infinity
  if (!(camera instanceof T.ArrayCamera)) return eyeScale(camera, pixelHeight, bounds)
  let scale = 0
  for (const eye of camera.cameras) {
    scale = Math.max(scale, eyeScale(eye, eye.viewport?.w || pixelHeight, bounds, eye.viewport?.z))
  }
  return scale || Infinity
}

// A directional shadow map uses an orthographic projection. Its opposing
// frustum planes directly give the world width and height of the map.
export function shadowPixelScale(sun: T.Frustum, resolution: number) {
  const p = sun.planes
  const extent = Math.min(p[0].constant + p[1].constant, p[2].constant + p[3].constant)
  return extent > 0 ? resolution / extent : Infinity
}
