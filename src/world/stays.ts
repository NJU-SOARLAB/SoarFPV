import type { Vector3 } from 'three'
import type { Vec } from '../sim/arena'
import { clamp } from '../sim/math'
import type { Locale } from './terrain'

export function bridgeZ(place: Locale) {
  return place.id === 'islands' ? -338 : place.id === 'docks' ? 458 : undefined
}

type Stay = { start: Vec; end: Vec; colour: string; dx: number; dy: number; lengthSq: number }
export const stayRadius = 0.16

// One set of endpoints for rendering, aircraft collisions and line of sight.
// Each taut wire is a finite capsule in a vertical plane at fixed z.
export class BridgeStays {
  readonly wires: Stay[] = []
  private readonly z: number | undefined
  constructor(place: Locale) {
    const z = (this.z = bridgeZ(place))
    if (z === undefined) return
    for (const sign of [-1, 1])
      for (const side of [-1, 1])
        for (let i = 1; i <= 8; i++)
          for (const face of [1, -1]) {
            const start: Vec = [168 * sign, 89 - i * 0.65, z + side * 8]
            const dx = face * sign * i * 18.5,
              dy = 33 - start[1]
            const end: Vec = [start[0] + dx, 33, start[2]]
            const colour = face === 1 ? '#d6cbb2' : '#c8c5b4'
            this.wires.push({ start, end, colour, dx, dy, lengthSq: dx * dx + dy * dy })
          }
  }

  touches(a: Vector3, b: Vector3, hull: number) {
    const r = hull + stayRadius,
      z = this.z
    if (
      z === undefined ||
      Math.max(a.y, b.y) < 33 - r ||
      Math.min(a.y, b.y) > 89 + r ||
      Math.min(a.z, b.z) > z + 8 + r ||
      Math.max(a.z, b.z) < z - 8 - r
    )
      return false
    const ux = b.x - a.x,
      uy = b.y - a.y,
      uz = b.z - a.z
    const uu = ux * ux + uy * uy + uz * uz
    for (const wire of this.wires) {
      const { start, dx, dy, lengthSq: vv } = wire
      if (Math.min(a.z, b.z) > start[2] + r || Math.max(a.z, b.z) < start[2] - r) continue
      const x = a.x - start[0],
        y = a.y - start[1],
        w = a.z - start[2]
      // Minimise squared separation over two finite segments. The parallel
      // and stationary cases start at the first point of the swept hull.
      const uv = ux * dx + uy * dy,
        ur = ux * x + uy * y + uz * w,
        vr = dx * x + dy * y
      const det = uu * vv - uv * uv
      let t = det > Number.EPSILON * uu * vv ? clamp((uv * vr - ur * vv) / det) : 0
      let s = (uv * t + vr) / vv
      if (s < 0 || s > 1) {
        s = clamp(s)
        if (uu > 0) t = clamp((s * uv - ur) / uu)
      }
      if ((x + ux * t - dx * s) ** 2 + (y + uy * t - dy * s) ** 2 + (w + uz * t) ** 2 <= r * r) return true
    }
    return false
  }
}
