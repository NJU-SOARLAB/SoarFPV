import { type Occlusion, occlusionCapacity } from './occlusion'
import * as T from 'three/webgpu'
import { Fn, If, atomicAdd, atomicStore, instanceIndex, storage, uint, uniform, uniformArray } from 'three/tsl'

type Band = { min: number; max: number }
type Instance = { transform: T.Matrix4; color: T.Color; pin: number }
const makePlanes = () => Array.from({ length: 6 }, () => new T.Vector4())
function setPlanes(planes: T.Vector4[], frustum: T.Frustum) {
  for (let j = 0; j < 6; j++) {
    const { normal: n, constant } = frustum.planes[j]
    planes[j].set(n.x, n.y, n.z, constant)
  }
}

function culler(
  geometry: T.BufferGeometry,
  material: T.Material,
  items: Instance[],
  cast: boolean,
  receive: boolean,
  eye: T.Vector4[],
  light: T.Vector4[],
  origin: T.Vector3,
  shifts?: T.StorageBufferAttribute,
  band?: Band,
  occlusion?: Occlusion,
) {
  const count = items.length
  const indices = geometry.index?.count ?? geometry.attributes.position.count
  // Indexed draws consume five uints and regular draws consume four. Use a
  // five-word record for both. Keep firstInstance zero for core WebGPU.
  const args = new T.IndirectStorageBufferAttribute(new Uint32Array([indices, 0, 0, 0, 0, indices, 0, 0, 0, 0]), 1)
  const matrices = new T.StorageBufferAttribute(count, 16)
  const colors = new T.StorageBufferAttribute(count, 4)
  const bounds = new T.StorageBufferAttribute(count, 4)
  geometry.computeBoundingSphere()
  const sphere = new T.Sphere()
  for (let i = 0; i < count; i++) {
    const { transform, color } = items[i]
    transform.toArray(matrices.array, i * 16)
    colors.setXYZW(i, color.r, color.g, color.b, items[i].pin)
    sphere.copy(geometry.boundingSphere!).applyMatrix4(transform)
    bounds.setXYZW(i, sphere.center.x, sphere.center.y, sphere.center.z, sphere.radius)
  }
  const observer = uniform(origin)
  const models = storage(matrices, 'mat4').toReadOnly()
  const paint = storage(colors, 'vec4').toReadOnly()
  const spheres = storage(bounds, 'vec4').toReadOnly()
  // W in the read-only colour buffer is a shared one-based terrain slot.
  // The eight storage bindings fit the core WebGPU per-stage limit.
  const offsets = shifts ? storage(shifts, 'float').toReadOnly() : undefined
  const counts = storage(args, 'uint').toAtomic()
  const view = new T.InstancedMesh(geometry.clone().setIndirect(args, 0), material, count)
  view.frustumCulled = false
  view.receiveShadow = receive
  view.instanceMatrix = new T.StorageInstancedBufferAttribute(count, 16)
  view.instanceColor = new T.StorageInstancedBufferAttribute(count, 3)
  const cameraMatrices = storage(view.instanceMatrix, 'mat4')
  const cameraColors = storage(view.instanceColor, 'vec3')
  const caster = cast ? new T.InstancedMesh(geometry.clone().setIndirect(args, 20), material, count) : undefined
  if (caster) {
    caster.castShadow = true
    caster.frustumCulled = false
    caster.layers.set(1)
    caster.instanceMatrix = new T.StorageInstancedBufferAttribute(count, 16)
  }
  const shadowMatrices = caster ? storage(caster.instanceMatrix, 'mat4') : undefined
  const viewPlanes = uniformArray(eye, 'vec4' as const)
  const lightPlanes = uniformArray(light, 'vec4' as const)
  // The eight storage bindings already occupy the core compute limit.
  // The small set of wall planes is a uniform buffer, shared in world space.
  const barriers = occlusion ? uniformArray(occlusion.planes, 'vec4' as const) : undefined
  const reset = Fn(() => {
    atomicStore(counts.element(1), uint(0))
    atomicStore(counts.element(6), uint(0))
  })()
    .compute(1)
    .setName('Reset indirect draws')
  const compact = Fn(() => {
    const bound = spheres.element(instanceIndex).toVar()
    const shift = offsets?.element(uint(paint.element(instanceIndex).w)).toVar()
    if (shift) bound.y.addAssign(shift)
    const model = () => {
      if (!shift) return models.element(instanceIndex)
      const m = models.element(instanceIndex).toVar()
      // TSL exposes matrix columns by index through its node proxy.
      const translation = (m as typeof m & { 3: T.Node<'vec4'> })[3]
      translation.y.addAssign(shift)
      return m
    }
    const distance = band ? bound.xyz.sub(observer).length().toVar() : undefined
    const inside = (planes: typeof viewPlanes) => {
      const planeTest = (i: number) => {
        const plane = planes.element(i)
        return plane.xyz.dot(bound.xyz).add(plane.w).greaterThanEqual(bound.w.negate())
      }
      let accepted = planeTest(0)
      for (let i = 1; i < 6; i++) accepted = accepted.and(planeTest(i))
      if (distance && band)
        accepted = accepted.and(distance.greaterThanEqual(band.min)).and(distance.lessThan(band.max))
      return accepted
    }
    const visible = inside(viewPlanes)
    const allowed = visible.toVar()
    if (barriers) {
      If(visible, () => {
        for (let i = 0; i < occlusionCapacity; i++) {
          const covered = (j: number) => {
            const plane = barriers.element(i * 5 + j)
            return plane.xyz.dot(bound.xyz).add(plane.w).greaterThan(bound.w)
          }
          // Near face first. Inactive entries have an impossible near plane.
          const behind = covered(0)
          If(behind.and(allowed), () => {
            const full = covered(1).and(covered(2)).and(covered(3)).and(covered(4))
            allowed.assign(full.not())
          })
        }
      })
    }
    If(allowed, () => {
      const i = atomicAdd(counts.element(1), uint(1)).toVar()
      cameraMatrices.element(i).assign(model())
      cameraColors.element(i).assign(paint.element(instanceIndex).xyz)
    })
    if (shadowMatrices)
      If(inside(lightPlanes), () => {
        const i = atomicAdd(counts.element(6), uint(1)).toVar()
        shadowMatrices.element(i).assign(model())
      })
  })()
    .compute(count, [128])
    .setName('Compact visible instances')
  const dispose = () => {
    for (const item of [reset, compact, matrices, colors, bounds, args]) item.dispose()
  }
  return { view, caster, args, bounds, matrices, colors, shifts, band, reset, compact, dispose, occlusion }
}

// Large static populations stay in VRAM. One compute submission builds
// independent compacted buffers and indirect counts for the main and sun
// cameras. The simulation uses the unabridged collision grid throughout.
export class Visibility {
  constructor(
    readonly shifts?: T.StorageBufferAttribute,
    private readonly occlusion?: Occlusion,
  ) {}
  private readonly eye = makePlanes()
  private readonly light = makePlanes()
  private readonly origin = new T.Vector3()
  readonly batches: ReturnType<typeof culler>[] = []
  private readonly commands: T.ComputeNode[] = []
  add(
    group: T.Group,
    geometry: T.BufferGeometry,
    material: T.Material,
    items: Instance[],
    cast: boolean,
    receive: boolean,
    band?: Band,
  ) {
    const batch = culler(
      geometry,
      material,
      items,
      cast,
      receive,
      this.eye,
      this.light,
      this.origin,
      items.some((it) => it.pin) ? this.shifts : undefined,
      band,
      this.occlusion?.candidates ? this.occlusion : undefined,
    )
    this.commands.push(batch.reset, batch.compact)
    this.batches.push(batch)
    group.add(batch.view)
    if (batch.caster) group.add(batch.caster)
  }
  run(renderer: T.Renderer, frustum: T.Frustum, position: T.Vector3, sun?: T.Frustum) {
    if (!this.commands.length) return
    this.origin.copy(position)
    setPlanes(this.eye, frustum)
    if (sun) setPlanes(this.light, sun)
    renderer.compute(this.commands)
  }
  dispose() {
    for (const b of this.batches) b.dispose()
  }
}
