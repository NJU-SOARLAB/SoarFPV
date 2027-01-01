import { StorageBufferAttribute } from 'three/webgpu'
import type { Site } from '../world/site'
import type { Patch } from './terrain-grid'

// Read the exact triangle used by topology(), including the diagonal between
// the two corners at (1,0) and (0,1). A bilinear lookup would cut across it.
export function triangleHeight(data: Float32Array, base: number, n: number, x: number, z: number) {
  const i = Math.min(n - 1, Math.floor(x)),
    j = Math.min(n - 1, Math.floor(z))
  const u = x - i,
    v = z - j
  const stride = 4 * (n + 1)
  const k = base + 4 * (i + j * (n + 1))
  const right = data[k + 4],
    bottom = data[k + stride]
  return u + v <= 1
    ? (1 - u - v) * data[k] + u * right + v * bottom
    : (u + v - 1) * data[k + stride + 4] + (1 - u) * bottom + (1 - v) * right
}

// Slot 0 denotes an unanchored object. An anchored tree shares one slot
// across trunk, foliage and detailed mesh. A rock shares it across all LODs.
// A 40 m bin covers one leaf of the quadtree.
export class TerrainPins {
  readonly shifts: StorageBufferAttribute
  readonly ground: Float64Array
  private cells = new Map<number, number[]>()
  private changed = false
  constructor(private site: Pick<Site, 'props' | 'height'>) {
    this.shifts = new StorageBufferAttribute(site.props.length + 1, 1)
    this.ground = new Float64Array(site.props.length).fill(NaN)
    for (let i = 0; i < site.props.length; i++) {
      const p = site.props[i]
      if (p.kind !== 'tree' && p.kind !== 'cactus' && p.kind !== 'boulder') continue
      const key = Math.floor((p.x + 2560) / 40) + 128 * Math.floor((p.z + 2560) / 40)
      let bin = this.cells.get(key)
      if (!bin) this.cells.set(key, (bin = []))
      bin.push(i)
      this.ground[i] = site.height(p.x, p.z)
    }
  }
  // Only visit objects in newly selected patches. Using the resident vertex
  // data also works on a cache hit when a coarser patch becomes visible again.
  apply(tile: Patch, n: number, data: Float32Array, base: number) {
    // All anchored props lie inside the ground-cover atlas. The distant
    // landscape can extend past it. Never alias its cells into another row.
    const xa = Math.max(0, (tile.x + 2560) / 40)
    const xb = Math.min(128, (tile.x + tile.size + 2560) / 40)
    const za = Math.max(0, (tile.z + 2560) / 40)
    const zb = Math.min(128, (tile.z + tile.size + 2560) / 40)
    if (xa >= xb || za >= zb) return
    const scale = n / tile.size
    for (let j = za; j < zb; j++)
      for (let i = xa; i < xb; i++) {
        const bin = this.cells.get(j * 128 + i)
        if (!bin) continue
        for (const k of bin) {
          const p = this.site.props[k]
          const y = triangleHeight(data, base, n, (p.x - tile.x) * scale, (p.z - tile.z) * scale)
          const dy = Math.fround(y - this.ground[k])
          if (this.shifts.array[k + 1] === dy) continue
          this.shifts.array[k + 1] = dy
          this.changed = true
        }
      }
  }
  flush() {
    if (this.changed) this.shifts.needsUpdate = true
    this.changed = false
  }
}
