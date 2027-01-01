import * as T from 'three/webgpu'
import { clamp, random, smooth } from '../sim/math'

export const sheetSize = 1024
export type Tile = readonly [x: number, y: number, width: number, height: number]
export const bayNumbers = Array.from({ length: 6 }, (_, k): Tile => [
  24 + (k % 3) * 336,
  24 + Math.floor(k / 3) * 240,
  288,
  192,
])
export const rubber: Tile = [24, 512, 96, 480]
export const turn: Tile = [176, 512, 352, 352]
export const grate: Tile = [584, 512, 416, 152]
export const plate: Tile = [584, 720, 416, 152]
export const joint: Tile = [176, 944, 824, 32]

// Crop the empty corners of the two tyre arcs before rasterization. Each
// strip includes a filter margin, and the two bands never overlap.
const radii = [230, 321]
export const turnStrips: Tile[] = []
for (const r of radii) {
  for (let y = 0; y < r + 24; y += 16) {
    const left = Math.floor(Math.sqrt(Math.max(0, (r - 24) ** 2 - (y + 16) ** 2)))
    const right = Math.ceil(Math.sqrt((r + 24) ** 2 - y ** 2))
    turnStrips.push([turn[0] + left, turn[1] + y, right - left, 16])
  }
}

// Centre lines for the cut stencils. Bridges keep enclosed pieces of the
// mask connected. Using our own paths also keeps the paint independent of
// font loading and locale.
const digits = [
  [
    [32, 0, 16, 0, 0, 16, 0, 108, 16, 124, 32, 124],
    [48, 0, 64, 0, 80, 16, 80, 108, 64, 124, 48, 124],
  ],
  [
    [6, 29, 46, 0, 46, 124],
    [7, 124, 80, 124],
  ],
  [[0, 30, 0, 16, 16, 0, 64, 0, 80, 16, 80, 44, 0, 108, 0, 124, 90, 124]],
  [[-6, 0, 78, 0, 78, 14, 38, 57, 64, 57, 80, 73, 80, 108, 64, 124, 16, 124, 0, 108, 0, 95]],
  [
    [50, -4, 0, 74, 0, 82, 45, 82],
    [66, 35, 66, 134],
    [66, 82, 90, 82],
  ],
  [[88, 0, 0, 0, 0, 56, 64, 56, 80, 72, 80, 108, 64, 124, 16, 124, 0, 108, 0, 97]],
  [
    [79, 17, 63, 0, 16, 0, 0, 16, 0, 108, 16, 124, 32, 124],
    [48, 124, 64, 124, 80, 108, 80, 73, 64, 57, 0, 57],
  ],
]

// Red is the linear reflectance multiplier, green is coverage. Store the
// masks directly in RG8 to avoid canvas readback and an RGBA mip chain.
export function finishAtlas(indoor: boolean) {
  const data = new Uint8Array(sheetSize * sheetSize * 2)
  const rng = random(91273)
  function fill([u, v, w, h]: Tile, paint: (x: number, y: number, i: number) => void) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) paint(x, y, 2 * ((v + y) * sheetSize + u + x))
  }
  for (const [n, tile] of bayNumbers.entries()) {
    if (indoor && n >= 3) break
    const [u, v, w, h] = tile
    const stroke = (x: number, y: number, path: number[], r: number) => {
      for (let p = 2; p < path.length; p += 2) {
        const ax = x + path[p - 2],
          ay = y + path[p - 1],
          bx = x + path[p],
          by = y + path[p + 1]
        const dx = bx - ax,
          dy = by - ay,
          len = Math.hypot(dx, dy)
        for (let j = Math.min(ay, by) - r; j <= Math.max(ay, by) + r; j++) {
          for (let i = Math.min(ax, bx) - r; i <= Math.max(ax, bx) + r; i++) {
            const along = (i - ax) * dx + (j - ay) * dy
            if ((p === 2 && along < -2 * len) || along > len * (len + 2)) continue
            const d =
              p > 2 && along < 0
                ? Math.sqrt((i - ax) ** 2 + (j - ay) ** 2)
                : Math.abs((i - ax) * dy - (j - ay) * dx) / len
            const k = 2 * ((v + j) * sheetSize + u + i) + 1
            data[k] = Math.max(data[k], clamp(r + 0.5 - d) * 185)
          }
        }
      }
    }
    for (const path of digits[0]) stroke(46, 34, path, 11)
    for (const path of digits[n + 1]) stroke(163, 34, path, 11)
    for (const sx of [-1, 1])
      for (const sy of [-1, 1]) {
        stroke(144 - 132 * sx, 96 - 84 * sy, [0, 28 * sy, 0, 0, 28 * sx, 0], 4)
      }
    fill(tile, (_x, _y, i) => {
      if (data[i + 1]) {
        data[i] = 185 + rng() * 70
        data[i + 1] *= 0.72 + 0.28 * rng()
      } else data[i] = 215
    })
    // Small paint losses along the path of passing wheels.
    for (let j = 0; j < 1600; j++) {
      const x = 5 + Math.floor(rng() * (w - 10)),
        y = 9 + Math.floor(rng() * (h - 21))
      const size = rng() ** 4 * 3 + 1
      for (let i = 0; i < size; i++) data[2 * ((v + y + i) * sheetSize + x + u) + 1] *= rng() * 0.51
    }
  }

  // The same recessed casting carries either a drain or a maintenance lid.
  fill(indoor ? plate : grate, (x, y, i) => {
    const edge = Math.min(x, 415 - x, y, 151 - y)
    const screw2 = (Math.min(x, 415 - x) - 19) ** 2 + (Math.min(y, 151 - y) - 19) ** 2
    let level = 0.23 + (0.11 * y) / 152
    if (edge < 9) level = edge < 4 ? 0.018 : y < 9 || x < 9 ? 0.7 : 0.12
    else if (screw2 < 49) level = screw2 > 25 ? 0.03 : screw2 > 4 ? 0.63 : 0.09
    else if (indoor) {
      const latch = Math.max(Math.abs(Math.min(x, 415 - x) - 47) - 7, Math.abs(y - 76) - 18)
      if (latch < 3) level = latch < 0 ? 0.02 : 0.7
      if (edge >= 25 && edge < 29) level = edge >= 27 ? 0.53 : 0.06
      if (x > 84 && x < 332 && y > 47 && y < 105) {
        const rib = (x + y) % 24
        if (rib < 6) level = rib < 3 ? 0.54 : 0.16
      }
    } else {
      const slot = Math.max(Math.abs(((x + 2) % 20) - 10) - 5, Math.abs(Math.abs(y - 76) - 26) - 21)
      if (x > 37 && x < 379 && slot < 2) level = slot < 0 ? 0.008 : 0.62
    }
    data[i] = level * (206 + rng() * 49)
    data[i + 1] = edge < 4 ? 153 : 227
  })

  // Localised longitudinal rubber deposits, with grooves and feathered ends.
  if (!indoor)
    fill(rubber, (x, y, i) => {
      const dx = Math.abs(x - 48 + 2 * Math.sin(y * 0.019))
      const rib = Math.abs(((dx + 2) % 22) - 11)
      const strength = smooth(0, 83, y) * smooth(480, 134, y) * smooth(47, 28, dx)
      data[i] = 255
      data[i + 1] = strength * (0.41 + 0.59 * smooth(0, 5, rib)) * (53 + 67 * rng())
    })
  else
    fill(turn, (x, y, i) => {
      const r = Math.sqrt(x * x + y * y)
      const edge = Math.min(Math.abs(r - radii[0]), Math.abs(r - radii[1]))
      const strength = smooth(0, 93, Math.min(x, y)) * smooth(13, 4, edge)
      data[i] = 255
      data[i + 1] = strength * (22 + 63 * rng())
    })

  // A narrow bed of sealant and a chipped lip on just one side of the cut.
  fill(joint, (x, y, i) => {
    const d = y - 16 + 1.2 * Math.sin(0.09 * x) + 1.7 * rng()
    const edge = Math.abs(d)
    data[i] = d > 4 ? 0.39 * 255 : 8
    data[i + 1] = edge < 4 ? 99 + 45 * rng() : smooth(10, 4, edge) * (d > 0 ? 46 : 73) * rng()
  })

  const map = new T.DataTexture(data, sheetSize, sheetSize, T.RGFormat)
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.anisotropy = 8
  map.needsUpdate = true
  return map
}
