import type { TerrainPins } from './terrain-pins'
import * as T from 'three/webgpu'
import { Fn, attribute, normalLocal, positionLocal, storage, uint, vec3, vertexIndex } from 'three/tsl'
import type { Site } from '../world/site'

export type Patch = { x: number; z: number; size: number }

export function quadtree(
  p: T.Vector3,
  visibility: number,
  visit: (x: number, z: number, size: number) => void,
  extended = false,
) {
  const far = visibility * visibility * 1.19
  function split(x: number, z: number, size: number) {
    const dx = Math.max(0, Math.abs(p.x - x - size * 0.5) - size * 0.5)
    const dz = Math.max(0, Math.abs(p.z - z - size * 0.5) - size * 0.5)
    const distance = dx * dx + dz * dz
    if (distance > far) return
    const apron = extended
      ? x <= 86 && x + size >= -11 && z < 240 && z + size > -240
      : x <= 26 && x + size >= -26 && z <= 169 && z + size >= -169
    if (size > 40 && (distance < size * size * 0.86 || (apron && size > 80))) {
      const h = size * 0.5
      split(x, z, h)
      split(x + h, z, h)
      split(x, z + h, h)
      split(x + h, z + h, h)
    } else visit(x, z, size)
  }
  // Keep a complete visibility radius outside the 8.192 km soaring box.
  const half = extended ? 10240 : 2560
  split(-half, -half, 2 * half)
}

type Resident = Patch & { slot: number; bounds: T.Box3 }
type Visit = Patch & { key: number }

// Each vertex stores height and a shared normal. Skirts only need a duplicate
// row of indices into the perimeter. Grid topology is identical for every tile.
function topology(n: number) {
  const side = n + 1
  const edge: number[] = [],
    triangles: number[] = [],
    vertices: number[] = []
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) vertices.push(i / n, 0, j / n)
  // Short strips retain both rows in the post-transform cache on wide
  // grids. Keep the same vertices, winding, diagonal and perimeter.
  const strip = 8
  for (let first = 0; first < n; first += strip)
    for (let j = 0; j < n; j++)
      for (let i = first; i < Math.min(first + strip, n); i++) {
        const k = j * side + i
        triangles.push(k, k + side, k + 1, k + 1, k + side, k + side + 1)
      }
  for (let i = 0; i < n; i++) edge.push(i)
  for (let i = 0; i < n; i++) edge.push(n + side * i)
  for (let i = n; i > 0; i--) edge.push(n * side + i)
  for (let i = n; i > 0; i--) edge.push(side * i)
  const first = side * side
  for (let i = 0; i < edge.length; i++) {
    const k = edge[i],
      u = first + i,
      v = first + ((i + 1) % edge.length),
      b = edge[(i + 1) % edge.length]
    vertices.push(vertices[k * 3], 0, vertices[k * 3 + 2])
    triangles.push(k, b, u, u, b, v)
  }
  const g = new T.InstancedBufferGeometry()
  const positions = new T.Float32BufferAttribute(vertices, 3)
  g.setAttribute('position', positions)
  g.setAttribute('normal', new T.BufferAttribute(new Float32Array(vertices.length), 3))
  g.setIndex(triangles)
  g.instanceCount = 0
  return { geometry: g, edge, count: positions.count }
}

// Store a complete LOD patch at a fixed offset. The interior stencil sums
// six area-weighted triangle normals using the same diagonal as the grid.
// Borders sample the continuous surface on both sides, even at LOD changes.
export function samplePatch(
  height: Site['height'],
  n: number,
  edge: number[],
  tile: Resident,
  data: Float32Array,
  base: number,
) {
  const { x, z, size } = tile
  const step = size / n
  const side = n + 1
  const d = Math.min(1.5, step)
  let low = Infinity,
    high = -Infinity
  for (let j = 0, k = base; j <= n; j++)
    for (let i = 0; i <= n; i++, k += 4) {
      const y = height(x + i * step, z + j * step)
      data[k] = y
      if (y < low) low = y
      if (y > high) high = y
    }
  for (let j = 0, k = base; j <= n; j++)
    for (let i = 0; i <= n; i++, k += 4) {
      let nx, ny, nz
      if (i === 0 || i === n || j === 0 || j === n) {
        const px = x + i * step,
          pz = z + j * step
        nx = height(px - d, pz) - height(px + d, pz)
        ny = 2 * d
        nz = height(px, pz - d) - height(px, pz + d)
      } else {
        const l = data[k - 4],
          r = data[k + 4],
          u = data[k - 4 * side],
          b = data[k + 4 * side]
        const bl = data[k + 4 * n],
          ur = data[k - 4 * n]
        nx = 2 * (l - r) + (bl - b) + (u - ur)
        ny = 6 * step
        nz = 2 * (u - b) + (l - bl) + (ur - r)
      }
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz)
      data[k + 1] = nx * inv
      data[k + 2] = ny * inv
      data[k + 3] = nz * inv
    }
  for (let i = 0, k = base + 4 * side * side; i < edge.length; i++, k += 4) {
    const from = base + edge[i] * 4
    data[k] = data[from] - 2.7 * step
    data[k + 1] = data[from + 1]
    data[k + 2] = data[from + 2]
    data[k + 3] = data[from + 3]
  }
  tile.bounds.min.set(x, low - 2.7 * step, z)
  tile.bounds.max.set(x + size, high, z + size)
}

// One indexed, instanced WebGPU draw per grid resolution. The vertex shader
// fetches heights and normals from a persistent storage buffer. LOD updates
// upload only new tile ranges. A camera turn only changes the visible indices.
export class TilePool extends T.Mesh<T.InstancedBufferGeometry, T.MeshLambertNodeMaterial> {
  private readonly data: T.StorageBufferAttribute
  private readonly visiblePatches: T.InstancedBufferAttribute
  private readonly available: number[] = []
  private readonly used = new Map<number, Resident>()
  private readonly spare = new Map<number, Resident>()
  private readonly edge: number[]
  private readonly stride: number
  private readonly visits: Visit[] = []
  private readonly next = new Set<number>()
  private readonly previous: Resident[] = []
  private readonly ordered: Resident[] = []
  private dirty = false
  constructor(
    private readonly site: Pick<Site, 'height'>,
    mat: T.MeshLambertNodeMaterial,
    readonly n: number,
    capacity: number,
  ) {
    const { geometry, edge, count } = topology(n)
    super(geometry, mat)
    this.edge = edge
    this.stride = count
    this.data = new T.StorageBufferAttribute(count * capacity, 4)
    this.visiblePatches = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    this.geometry.setAttribute('patchInfo', this.visiblePatches)
    const grid = storage(this.data, 'vec4').toReadOnly()
    const patch = attribute('patchInfo', 'vec4')
    mat.positionNode = Fn(() => {
      const point = grid.element(uint(patch.w).add(vertexIndex)).toVar()
      normalLocal.assign(point.yzw)
      return vec3(positionLocal.x.mul(patch.z).add(patch.x), point.x, positionLocal.z.mul(patch.z).add(patch.y))
    })()
    for (let i = capacity; i > 0; i--) this.available.push(i - 1)
    this.frustumCulled = false
    // Let opaque props occlude the multi-layer surface shader. Keep both
    // terrain pools ahead of water, atmospheric sky and transparent decals.
    this.renderOrder = 0.5
    this.receiveShadow = true
    this.name = 'Terrain ' + n
    this.geometry.addEventListener('dispose', () => this.data.dispose())
  }
  request(x: number, z: number, size: number) {
    // Origins occupy a 512 × 512 grid of 40 m leaves at maximum extent.
    const key = ((x / 40 + 256) * 512 + (z / 40 + 256)) * 16 + Math.log2(size / 40)
    this.next.add(key)
    if (!this.used.has(key)) this.visits.push({ x, z, size, key })
  }
  resolve(pins: TerrainPins, eye: T.Vector3) {
    for (const [key, patch] of this.used)
      if (!this.next.has(key)) {
        this.used.delete(key)
        this.spare.set(key, patch)
      }
    for (const { key, x, z, size } of this.visits) {
      let patch = this.spare.get(key)
      if (patch) this.spare.delete(key)
      else {
        let slot = this.available.pop()
        if (slot === undefined) {
          const evicted = this.spare.keys().next().value
          if (evicted === undefined) throw Error('Terrain patch capacity exceeded')
          slot = this.spare.get(evicted)!.slot
          this.spare.delete(evicted)
        }
        patch = { x, z, size, slot, bounds: new T.Box3() }
        const base = 4 * slot * this.stride
        samplePatch(this.site.height, this.n, this.edge, patch, this.data.array as Float32Array, base)
        this.data.addUpdateRange(base, 4 * this.stride)
        this.dirty = true
      }
      pins.apply(patch, this.n, this.data.array as Float32Array, 4 * patch.slot * this.stride)
      this.used.set(key, patch)
    }
    if (this.dirty) this.data.needsUpdate = true
    this.visits.length = 0
    this.next.clear()
    this.ordered.length = 0
    for (const patch of this.used.values()) this.ordered.push(patch)
    // The resident set is rebuilt only after 13 m. Put nearby opaque
    // terrain first to reject distant overlapping fragments early.
    this.ordered.sort((a, b) => a.bounds.distanceToPoint(eye) - b.bounds.distanceToPoint(eye))
  }
  cull(frustum: T.Frustum) {
    let count = 0,
      changed = this.dirty
    for (const patch of this.ordered) {
      if (!frustum.intersectsBox(patch.bounds)) continue
      if (this.dirty || patch !== this.previous[count]) {
        this.visiblePatches.setXYZW(count, patch.x, patch.z, patch.size, patch.slot * this.stride)
        this.previous[count] = patch
        changed = true
      }
      count++
    }
    this.geometry.instanceCount = count
    if (changed && count) this.visiblePatches.needsUpdate = true
    this.dirty = false
  }
}
