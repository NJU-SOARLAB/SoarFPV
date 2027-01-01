import * as T from 'three'
import { modelGeometries, modelLevel, modelPixelScale, type ModelIndices } from './model-lod'
import type { Occlusion } from './occlusion'

export type Placement = {
  pin: number
  tilt?: T.Quaternion
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  yaw: number
  shade: number
  distance: number
  radius: number
  range: number
  span: number
  eyeLevel: number
  sunLevel: number
}
export type ModelPart = { source: T.Mesh; normalize: T.Matrix4 }
type DrawPart = { geometries: T.BufferGeometry[]; material: T.Material | T.Material[]; normalize: T.Matrix4 }
type Shifts = Pick<T.BufferAttribute, 'array'>
type Transform = { matrix: T.InstancedBufferAttribute; normalize: T.Matrix4 }

const axis = new T.Vector3(0, 1, 0),
  quat = new T.Quaternion()
const position = new T.Vector3(),
  size = new T.Vector3()
const local = new T.Matrix4(),
  world = new T.Matrix4()
const bounds = new T.Sphere()

// Several focus calls can precede a render. Keep the union of dirty rows
// until Three consumes the update range, even if the list shrinks.
function upload(attribute: T.InstancedBufferAttribute, first: number, end: number) {
  const start = first * attribute.itemSize
  const stop = end * attribute.itemSize
  const pending = attribute.updateRanges[0]
  if (pending) {
    const high = Math.max(stop, pending.start + pending.count)
    pending.start = Math.min(start, pending.start)
    pending.count = high - pending.start
  } else attribute.addUpdateRange(start, stop - start)
  attribute.needsUpdate = true
}

// One compact instance list per pass and active index level. All material
// primitives under one glTF node use the same matrix buffer.
class DrawList {
  private readonly meshes: T.InstancedMesh[] = []
  private readonly transforms: Transform[] = []
  private readonly colors?: T.InstancedBufferAttribute
  private readonly prior: Placement[]
  private readonly pending: Placement[]
  private triangles = 0
  private promoted = false
  private readonly heights: Float64Array
  private count = 0
  private first = Infinity
  private end = 0
  private colorChanged = false
  private warm: boolean

  constructor(parent: T.Group, parts: DrawPart[], level: number, capacity: number, shadow: boolean) {
    this.prior = new Array(capacity)
    this.pending = new Array(capacity)
    this.heights = new Float64Array(capacity)
    if (!shadow) this.colors = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    this.warm = level === 0
    for (const { geometries, material, normalize } of parts) {
      let transform = this.transforms.find((t) => t.normalize.equals(normalize))
      if (!transform) {
        transform = { normalize, matrix: new T.InstancedBufferAttribute(new Float32Array(capacity * 16), 16) }
        this.transforms.push(transform)
      }
      const geometry = geometries[level]
      this.triangles += (geometry.index?.count ?? geometry.attributes.position.count) / 3
      const mesh = new T.InstancedMesh(geometry, material, 0)
      mesh.instanceMatrix = transform.matrix
      mesh.instanceColor = this.colors ?? null
      mesh.frustumCulled = false
      mesh.receiveShadow = !shadow
      mesh.castShadow = shadow
      if (shadow) mesh.layers.set(1)
      this.meshes.push(mesh)
      parent.add(mesh)
    }
  }

  append(spot: Placement) {
    this.pending[this.count++] = spot
  }

  // Only promote to a finer level that is already being drawn. This
  // trades a small number of extra triangles for fewer material draws.
  static finish(lists: DrawList[], shifts?: Shifts) {
    for (let i = lists.length - 1; i > 0; i--) {
      const list = lists[i]
      if (!list.count) continue
      let j = i - 1
      while (j >= 0 && !lists[j].count) j--
      if (j < 0) continue
      const finer = lists[j]
      const extra = (finer.triangles - list.triangles) * list.count
      list.promoted = extra <= (list.promoted ? 4096 : 3072) * list.meshes.length
      if (!list.promoted) continue
      for (let k = 0; k < list.count; k++) finer.append(list.pending[k])
      list.count = 0
    }
    for (const list of lists) list.commit(shifts)
  }

  private write(i: number, spot: Placement, y: number) {
    if (this.prior[i] === spot) {
      if (this.heights[i] === y) return
    } else {
      this.prior[i] = spot
      if (this.colors) {
        this.colors.setXYZ(i, spot.shade, spot.shade, spot.shade)
        this.colorChanged = true
      }
    }
    this.heights[i] = y
    this.first = Math.min(this.first, i)
    this.end = i + 1
    quat.setFromAxisAngle(axis, spot.yaw)
    if (spot.tilt) quat.premultiply(spot.tilt)
    local.compose(position.set(spot.x, y, spot.z), quat, size.set(spot.w, spot.h, spot.d))
    for (const { matrix, normalize } of this.transforms)
      world.multiplyMatrices(local, normalize).toArray(matrix.array, i * 16)
  }

  private commit(shifts?: Shifts) {
    for (let i = 0; i < this.count; i++) {
      const spot = this.pending[i]
      this.write(i, spot, spot.y + (spot.pin && shifts ? shifts.array[spot.pin] : 0))
    }
    for (const mesh of this.meshes) {
      // Precompile the full material set on launch, then avoid submitting
      // empty bins. All index variants use the same vertex layout.
      mesh.visible = this.warm || this.count > 0
      mesh.count = this.count
    }
    this.warm = false
    this.count = 0
    if (!this.end) return
    for (const { matrix } of this.transforms) upload(matrix, this.first, this.end)
    if (this.colors && this.colorChanged) upload(this.colors, this.first, this.end)
    this.colorChanged = false
    this.first = Infinity
    this.end = 0
  }
}

export class ModelDraws {
  private readonly view: DrawList[] = []
  private readonly shadow: DrawList[] = []
  private readonly errors = [0, 0]
  constructor(parent: T.Group, parts: ModelPart[], levels: ModelIndices, capacity: number, cast: boolean) {
    let reduced = false
    const draws = parts.map(({ source, normalize }) => {
      const pair = levels.get(source.geometry)
      if (pair) {
        reduced = true
        // A rigid model changes levels together, taking the largest error
        // over all its textured and constant-colour primitives.
        for (let i = 0; i < 2; i++) this.errors[i] = Math.max(this.errors[i], pair[i].error)
      }
      return { geometries: modelGeometries(source.geometry, levels), material: source.material, normalize }
    })
    for (let i = 0; i < (reduced ? 3 : 1); i++) {
      this.view.push(new DrawList(parent, draws, i, capacity, false))
      if (cast) this.shadow.push(new DrawList(parent, draws, i, capacity, true))
    }
  }

  submit(
    spots: Placement[],
    view: T.Frustum,
    sun: T.Frustum | undefined,
    camera: T.PerspectiveCamera | undefined,
    pixelHeight: number,
    shadowScale: number,
    shifts?: Shifts,
    occlusion?: Occlusion,
  ) {
    const [medium, far] = this.errors
    for (const spot of spots) {
      const y = spot.y + (spot.pin && shifts ? shifts.array[spot.pin] : 0)
      bounds.center.set(spot.x, y + spot.h * 0.5, spot.z)
      bounds.radius = spot.radius
      if (view.intersectsSphere(bounds) && !occlusion?.hidden(bounds)) {
        if (this.view.length > 1)
          spot.eyeLevel = modelLevel(
            spot.span * modelPixelScale(camera, pixelHeight, bounds),
            medium,
            far,
            spot.eyeLevel,
          )
        this.view[spot.eyeLevel].append(spot)
      }
      // Shadow casters have their own membership, LOD history and pixel
      // density, including objects outside or occluded in the camera view.
      if (this.shadow.length && sun?.intersectsSphere(bounds)) {
        if (this.shadow.length > 1) spot.sunLevel = modelLevel(spot.span * shadowScale, medium, far, spot.sunLevel)
        this.shadow[spot.sunLevel].append(spot)
      }
    }
    DrawList.finish(this.view, shifts)
    DrawList.finish(this.shadow, shifts)
  }
}
