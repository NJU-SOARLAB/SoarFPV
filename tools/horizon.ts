// Offline, deterministic daylight from the exact collision height function.
// Each ray sweeps the map once. Adjacent rays cover slightly different sun
// positions, so a distant ridge casts a wider penumbra than a nearby ridge.
import { writeFileSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { clamp, mix, smooth } from '../src/sim/math'
import { hasGround, horizonSize, places, terrain } from '../src/world/terrain'
import type { Site } from '../src/world/site'
import { loadDEM } from '../server/topography'

function sweep(h: Float32Array, shade: Float32Array, n: number, x: number, y: number, z: number, step: number) {
  const alongX = Math.abs(x) >= Math.abs(z)
  const major = alongX ? x : z
  const minor = alongX ? z : x
  const direction = major > 0 ? -1 : 1
  const shift = minor > 0 ? 1 : -1
  const weight = Math.abs(minor / major)
  const drop = (y / Math.abs(major)) * step
  let previous = new Float32Array(n),
    next = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const a = direction > 0 ? i : n - 1 - i
    for (let j = 0; j < n; j++) {
      const k = alongX ? j * n + a : a * n + j
      const t = Math.max(0, Math.min(j + shift, n - 1))
      const receiver = h[k]
      const shadow = i === 0 ? receiver : mix(previous[j], previous[t], weight) - drop
      next[j] = Math.max(shadow, receiver)
      // Bias and penumbra are specified in metres, independent of resolution.
      shade[k] += smooth(0.38, 3.25, shadow - receiver)
    }
    const tmp = previous
    previous = next
    next = tmp
  }
}

export function mountainLight(site: Pick<Site, 'height' | 'place'>, n: number) {
  const step = 5120 / n
  const h = new Float32Array(n * n)
  const shade = new Float32Array(n * n)
  const texels = new Uint8Array(n * n)
  const [x, y, z] = site.place.angle
  const horizontal = Math.hypot(x, z)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) h[j * n + i] = site.height((i + 0.5 - n * 0.5) * step, (j + 0.5 - n * 0.5) * step)
  const rays = 9
  if (horizontal > 1e-5) {
    for (let i = 0; i < rays; i++) {
      const a = i * 2.39996323
      const width = 0.023 * Math.sqrt(i / (rays - 1))
      const d = Math.cos(a) * width
      sweep(h, shade, n, x - z * d, y + horizontal * Math.sin(a) * width, z + x * d, step)
    }
  }
  // Compare opposed samples around each point. Planar slopes have zero
  // curvature. Canyons and gullies receive less diffuse skylight.
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i
      const center = h[k]
      let cavity = 0
      const end = Math.min(i, j, n - i - 1, n - j - 1, n * 0.125)
      for (let r = 1; r <= end; r *= 2) {
        const l = k - r * n,
          u = k + r * n
        const direct = h[k - r] + h[k + r] + h[l] + h[u] - 4 * center
        const diagonal = h[l - r] + h[l + r] + h[u - r] + h[u + r] - 4 * center
        const delta = (direct + diagonal * Math.SQRT1_2) * 0.5
        cavity += clamp(delta / (r * step), 0, 1.22) * 0.078
      }
      const light = (1 - (0.6 * shade[k]) / rays) * (1 - clamp(cavity, 0, 0.46))
      texels[k] = Math.round(light * 255)
    }
  }
  return texels
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadDEM('public')
  mkdirSync('public/light', { recursive: true })
  for (const place of places) {
    if (!hasGround(place)) continue
    // Supersample the stored mask to preserve small ridges while keeping
    // the download below the cost of a single large ground texture.
    const n = horizonSize
    const high = mountainLight({ place, height: terrain(place) }, n * 2)
    const pixels = new Uint8Array(n * n)
    for (let z = 0; z < n; z++)
      for (let x = 0; x < n; x++) {
        const i = z * n * 4 + x * 2
        const sum = high[i] + high[i + 1] + high[i + 2 * n] + high[i + 2 * n + 1]
        pixels[z * n + x] = 255 - 4 * Math.round((1020 - sum) / 16)
      }
    const file = 'public/light/' + place.id + '.gz'
    const packed = gzipSync(pixels, { level: 9 })
    writeFileSync(file, packed)
    console.log(file, horizonSize, packed.length)
  }
}
