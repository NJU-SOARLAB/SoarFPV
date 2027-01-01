import { clamp, smooth } from '../sim/math'
import type { Prop } from './objects'
import { treeProfile } from './tree-profile'
import type { Locale } from './terrain'

// A short-range, porous windbreak model for training low near hangars
// and trees. The buildings are not CFD meshes. Smooth the leading edge,
// ventilate the flanks and recover downwind over several obstacle heights.
// Keep the broad phase independent of wind bearing so a direction change
// never discards or rebuilds the map.
type Break = {
  x: number
  z: number
  lower: number
  top: number
  hx: number
  hz: number
  height: number
  range: number
  blockage: number
}
const eligible = new Set<Prop['kind']>([
  'tree',
  'tower',
  'office',
  'house',
  'factory',
  'hangar',
  'tank',
  'container',
  'boulder',
  'ship',
])
const tile = 40
export class Windbreaks {
  private cells = new Map<number, Break[]>()
  private highest = -Infinity
  deficit = 0
  up = 0
  side = 0
  constructor(place: Locale, props: readonly Prop[]) {
    for (const p of props) {
      if (p.h < 1.25 || !eligible.has(p.kind)) continue
      const tree = p.kind === 'tree' ? treeProfile(p, place) : undefined
      const hx = (tree ? tree.treeWidth * 0.85 : p.w) * 0.5,
        hz = (tree ? tree.treeWidth * 0.85 : p.d) * 0.5
      const height = tree ? tree.crownHeight : p.h
      const top = p.y + p.h * 0.5,
        lower = top - height
      const range = Math.min(height * 5.3, 112)
      const extent = Math.hypot(hx, hz) * 1.52 + range * 1.18
      const blockage = tree ? 0.31 : p.kind === 'tower' ? 0.47 : p.kind === 'hangar' ? 0.66 : 0.76
      const o = { x: p.x, z: p.z, lower, top, hx, hz, height, range, blockage }
      this.highest = Math.max(this.highest, top + 0.7 * height)
      for (let i = Math.floor((p.x - extent) / tile); i <= Math.floor((p.x + extent) / tile); i++)
        for (let k = Math.floor((p.z - extent) / tile); k <= Math.floor((p.z + extent) / tile); k++) {
          const key = i * 65536 + k
          let arr = this.cells.get(key)
          if (!arr) this.cells.set(key, (arr = []))
          arr.push(o)
        }
    }
  }
  sample(x: number, y: number, z: number, dx: number, dz: number) {
    this.deficit = this.up = this.side = 0
    if (y >= this.highest) return
    const local = this.cells.get(Math.floor(x / tile) * 65536 + Math.floor(z / tile))
    if (!local) return
    let deficit2 = 0,
      up = 0,
      side = 0
    const ex = Math.abs(dx),
      ez = Math.abs(dz)
    for (const o of local) {
      if (y > o.top + 0.7 * o.height || y < o.lower - 0.23 * o.height) continue
      const along = (x - o.x) * dx + (z - o.z) * dz
      const halfLength = ex * o.hx + ez * o.hz
      if (along > halfLength + o.range || along < -halfLength - 0.78 * o.height) continue
      const halfWidth = ez * o.hx + ex * o.hz
      const lateral = (z - o.z) * dx - (x - o.x) * dz
      const aft = Math.max(0, along - halfLength)
      const spread = 0.15 * o.height + 0.146 * aft
      if (Math.abs(lateral) > halfWidth + spread * 1.8) continue
      const u = (along + halfLength) / o.height
      const v = (y - o.lower) / o.height
      const vertical = smooth(-0.23, 0.09, v) * (1 - smooth(0.7, 1.62, v))
      const across = Math.abs(lateral)
      const edge = smooth(halfWidth - 0.8 * spread, halfWidth + spread, across)
      const strength = o.blockage * vertical
      const shelter = strength * (1 - edge) * (1 - smooth(0, 1, aft / o.range)) * smooth(-0.76, 0.42, u)
      // Combine overlapping wakes by deficit energy. Multiplying each
      // tree's loss would almost stop the air inside a sparse grove.
      deficit2 += shelter * shelter
      const curl = strength * (1 - edge) * smooth(-0.78, -0.18, u) * (1 - smooth(-0.18, 0.5, u))
      up += 0.36 * curl - 0.112 * shelter * smooth(0, o.height, along)
      side +=
        0.16 *
        strength *
        (1 - smooth(halfWidth, halfWidth + spread * 1.8, across)) *
        edge *
        clamp(lateral / Math.max(0.01, halfWidth), -1, 1) *
        smooth(-0.72, 0.06, u) *
        (1 - smooth(0, 0.61, aft / o.range))
    }
    this.deficit = Math.min(0.86, Math.sqrt(deficit2))
    this.up = clamp(up, -0.23, 0.29)
    this.side = clamp(side, -0.23, 0.23)
  }
}
