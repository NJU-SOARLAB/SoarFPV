import { smooth } from '../sim/math'
import type { Site } from '../world/site'

// The obstacles in a level depend on aircraft and gate clearances. Bake their
// footprints from this flight's objects, never from a different aircraft's
// layout. R is contact occlusion and G is the projected, distant shadow.
export function groundCover(
  site: Pick<Site, 'props' | 'place' | 'height'>,
  n: number,
  groundHeights?: Float64Array,
) {
  const data = new Uint8Array(n * n * 2).fill(255)
  const scale = n / 5120
  const [sunX, sunY, sunZ] = site.place.angle
  const horizontal = Math.hypot(sunX, sunZ)
  const dx = -sunX / (horizontal || 1),
    dz = -sunZ / (horizontal || 1)
  const stretch = horizontal / Math.max(sunY, 0.1)
  const coastal = site.place.id === 'islands'
  for (let slot = 0; slot < site.props.length; slot++) {
    const p = site.props[slot]
    const tree = p.kind === 'tree'
    if (!tree && p.kind !== 'boulder' && p.kind !== 'cactus') continue
    const x = (p.x + 2560) * scale - 0.5,
      z = (p.z + 2560) * scale - 0.5
    const r = Math.max(1, (tree ? p.w * 1.16 : p.w * 0.98) * scale)
    const coverage = Math.min(1, p.w * scale * 0.62)
    const intensity = (tree ? 0.33 : 0.47) * coverage
    const endX = Math.min(n - 1, Math.floor(x + r)),
      endZ = Math.min(n - 1, Math.floor(z + r))
    for (let j = Math.max(0, Math.ceil(z - r)); j <= endZ; j++) {
      const v = (j - z) * (j - z)
      for (let i = Math.max(0, Math.ceil(x - r)); i <= endX; i++) {
        const s = 1 - ((i - x) * (i - x) + v) / (r * r)
        if (s <= 0) continue
        const k = 2 * (j * n + i)
        data[k] = Math.max(81, Math.round(data[k] * (1 - intensity * s * s)))
      }
    }
    if (stretch === 0 || p.h * scale < 0.33) continue
    // Project the top against a secant of the height field. An uphill
    // receiver shortens the silhouette. Suppress it where terrain falls
    // away faster than the sun ray, instead of painting the next cliff.
    const ground = groundHeights?.[slot] ?? site.height(p.x, p.z)
    const tip = p.y + p.h * 0.5 - ground
    if (tip <= 0) continue
    const flat = tip * stretch
    const fall = 1 + (site.height(p.x + dx * flat, p.z + dz * flat) - ground) / tip
    if (fall <= 0.15) continue
    const length = (flat * scale) / Math.max(0.45, fall)
    const density = coverage * (tree ? 0.58 : 0.61) * smooth(0.15, 0.61, fall)
    const center = length * (tree ? (coastal ? 0.74 : 0.657) : 0.435)
    const width = Math.max(0.82, p.w * scale * (tree ? 0.46 : 0.53))
    const reach = Math.hypot(width, length * (tree ? (coastal ? 0.25 : 0.35) : 0.565))
    const u = x + dx * center,
      v = z + dz * center
    const rx = Math.abs(dx) * reach + Math.abs(dz) * width
    const rz = Math.abs(dz) * reach + Math.abs(dx) * width
    const minI = Math.max(0, Math.ceil(u - rx)),
      maxI = Math.min(n - 1, Math.floor(u + rx))
    const minJ = Math.max(0, Math.ceil(v - rz)),
      maxJ = Math.min(n - 1, Math.floor(v + rz))
    for (let j = minJ; j <= maxJ; j++) {
      for (let i = minI; i <= maxI; i++) {
        const a = ((i - u) * dx + (j - v) * dz) / reach
        const b = ((i - u) * dz - (j - v) * dx) / width
        const q = a * a + b * b
        if (q >= 1) continue
        const k = 2 * (j * n + i) + 1
        const shade = density * (1 - smooth(0.08, 1, q))
        data[k] = Math.max(89, Math.round(data[k] * (1 - shade)))
      }
    }
  }
  return data
}
