import { clamp, smooth } from '../sim/math'
import type { Site } from '../world/site'

// Static lighting in terrain coordinates. The horizon is derived from the
// collision surface, while the camera-facing tessellation changes in flight.
// Each texel is evaluated once on entry to a mountain site.
export function mountainLight(site: Pick<Site, 'height' | 'place'>, n: number) {
  const scale = 5120 / n
  const h = new Float32Array(n * n)
  const texels = new Uint8Array(n * n)
  const [x, y, z] = site.place.angle
  const len = Math.max(0.01, Math.hypot(x, z))
  const offsets: number[] = [],
    dx: number[] = [],
    dy: number[] = []
  for (let d = 1; d < n * 0.4; d = Math.ceil(d * 1.51)) {
    offsets.push(d)
    dx.push(Math.round((x / len) * d))
    dy.push(Math.round((z / len) * d))
  }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) h[j * n + i] = site.height((i + 0.5 - 0.5 * n) * scale, (j + 0.5 - 0.5 * n) * scale)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i
      const center = h[k]
      let shade = 0,
        cavity = 0
      for (let m = 0; m < offsets.length; m++) {
        const d = offsets[m]
        const a = i + dx[m],
          b = j + dy[m]
        const u = d * scale
        if (a >= 0 && b >= 0 && a < n && b < n) {
          const slope = (h[b * n + a] - center - 1.65) / u
          shade = Math.max(shade, smooth(-0.095, 0.19, slope - y / len))
        }
        // The second difference is zero on a constant slope. Deep creases
        // receive less sky light without making south-facing planes black.
        if (m % 2 === 0 && i >= d && i + d < n && j >= d && j + d < n) {
          const delta = h[k - d] + h[k + d] + h[k - d * n] + h[k + d * n] - 4 * center
          cavity += clamp(delta / u, 0, 1.3) * 0.093
        }
      }
      texels[k] = Math.round(255 * (1 - 0.58 * shade) * (1 - clamp(cavity, 0, 0.45)))
    }
  return texels
}

// A local canopy / boulder footprint follows the real surface on steep slopes.
// It supplements the moving high-resolution light frustum at longer range.
export function groundCover(site: Pick<Site, 'props'>, n: number) {
  const data = new Uint8Array(n * n).fill(255)
  const scale = n / 5120
  for (const p of site.props) {
    const tree = p.kind === 'tree'
    if (!tree && p.kind !== 'boulder' && p.kind !== 'cactus') continue
    const x = (p.x + 2560) * scale - 0.5,
      y = (p.z + 2560) * scale - 0.5
    const r = Math.max(1, (tree ? p.w * 1.16 : p.w * 0.98) * scale)
    const intensity = tree ? 0.37 : 0.55
    const endX = Math.min(n - 1, Math.floor(x + r)),
      endY = Math.min(n - 1, Math.floor(y + r))
    for (let j = Math.max(0, Math.ceil(y - r)); j <= endY; j++)
      for (let i = Math.max(0, Math.ceil(x - r)); i <= endX; i++) {
        const s = 1 - ((i - x) ** 2 + (j - y) ** 2) / (r * r)
        if (s <= 0) continue
        const k = j * n + i
        data[k] = Math.max(81, Math.round(data[k] * (1 - intensity * s * s)))
      }
  }
  return data
}
