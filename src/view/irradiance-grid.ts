import type { IrradianceInput } from './irradiance-bake'
import type { Vec } from '../sim/arena'
import type { ObjectKind } from '../world/objects'
import { mix } from '../sim/math'
import { meadowPavement } from '../world/meadow'

export const sky = 255,
  glass = 254

// Approximate linear diffuse reflectances. Indices are stored in the fine
// occlusion grid. Keep emissive surfaces separate from albedo.
const colors = {
  asphalt: [0.105, 0.11, 0.115],
  concrete: [0.255, 0.242, 0.216],
  water: [0.03, 0.082, 0.11],
  turf: [0.15, 0.25, 0.098],
  beach: [0.4, 0.34, 0.24],
  sand: [0.46, 0.215, 0.106],
  rock: [0.225, 0.204, 0.18],
  crown: [0.11, 0.245, 0.075],
  steel: [0.18, 0.22, 0.25],
  timber: [0.42, 0.23, 0.092],
  red: [0.41, 0.065, 0.028],
  blue: [0.042, 0.177, 0.32],
  ochre: [0.59, 0.24, 0.048],
  teal: [0.058, 0.295, 0.27],
  floor: [0.315, 0.334, 0.34],
  darkFloor: [0.136, 0.155, 0.19],
  wall: [0.34, 0.38, 0.4],
  roof: [0.23, 0.28, 0.32],
  office: [0.102, 0.133, 0.175],
  yellow: [0.69, 0.396, 0.055],
  warm: [0.95, 0.86, 0.62],
  cool: [0.45, 0.73, 1],
  mauve: [0.72, 0.61, 0.99],
  cyan: [0.02, 0.74, 1],
  pink: [1, 0.04, 0.21],
  frosted: [1, 0.96, 0.73],
} satisfies Record<string, Vec>
const ids = Object.fromEntries(Object.keys(colors).map((k, i) => [k, i + 1])) as Record<keyof typeof colors, number>
const emission = new Float32Array(256)
for (const id of [ids.warm, ids.cool, ids.mauve, ids.cyan, ids.pink]) emission[id] = 2.15
emission[ids.frosted] = 0.84
const tint = [ids.red, ids.blue, ids.red, ids.blue, ids.teal, ids.ochre, ids.teal, ids.blue]
const materials: Partial<Record<ObjectKind, number>> = {
  crate: ids.timber,
  house: ids.timber,
  rack: ids.timber,
  fire: ids.red,
  car: ids.blue,
  beam: ids.yellow,
  forklift: ids.yellow,
  office: ids.office,
  boulder: ids.rock,
  bridge: ids.concrete,
  pier: ids.concrete,
  barrier: ids.concrete,
  cactus: ids.crown,
}

// Three fine voxels per probe interval. The one-cell border closes the room
// or ends an outdoor ray. The middle voxel coincides with the probe center.
export function voxelize(input: IrradianceInput) {
  const { size, span, min, place, props, heights } = input
  const [nx, ny, nz] = size
  const sx = span[0] / (nx * 3),
    sy = span[1] / (ny * 3),
    sz = span[2] / (nz * 3)
  const w = nx * 3 + 2,
    h = ny * 3 + 2,
    d = nz * 3 + 2
  const plane = w * h
  const cells = new Uint8Array(plane * d)
  const ground = new Int16Array(w * d)
  const peak = new Int16Array(nx * nz)
  const albedo = [[0, 0, 0], ...Object.values(colors)]
  const garage = place.id === 'garage'
  cells.fill(sky, 0, plane)
  cells.fill(sky, plane * (d - 1))
  for (let z = 1; z < d - 1; z++) {
    cells.fill(sky, z * plane, z * plane + w)
    cells.fill(sky, (z + 1) * plane - w, (z + 1) * plane)
    for (let y = 1; y < h - 1; y++) cells[z * plane + y * w] = cells[z * plane + y * w + w - 1] = sky
  }
  // World-oriented terrain heightfield, including water and the concrete apron.
  for (let z = 1; z < d - 1; z++)
    for (let x = 1; x < w - 1; x++) {
      const u = (x - 0.5) / 3,
        v = (z - 0.5) / 3,
        i = Math.floor(u),
        j = Math.floor(v),
        k = i + j * (nx + 1)
      const surface = mix(
        mix(heights[k], heights[k + 1], u - i),
        mix(heights[k + nx + 1], heights[k + nx + 2], u - i),
        v - j,
      )
      const water = place.water ?? -Infinity
      const X = min[0] + (x - 0.5) * sx,
        Z = min[2] + (z - 0.5) * sz
      let cell = ids.turf
      if (place.indoor) cell = garage ? ids.darkFloor : ids.floor
      else if (surface < water) cell = ids.water
      else if (place.id === 'meadow') {
        const pavement = meadowPavement(X, Z)
        cell = pavement === 0.006 ? ids.asphalt : pavement ? ids.concrete : ids.turf
      } else if (Math.abs(X) < 8.75 && Math.abs(Z) < 155) cell = ids.asphalt
      else if ((Math.abs(X) < 26.25 && Math.abs(Z + 34) < 72) || place.id === 'docks') cell = ids.concrete
      else if (place.id === 'metro') cell = ids.darkFloor
      else if (place.id === 'canyon') cell = ids.sand
      else if (place.id === 'islands' && surface < 2) cell = ids.beach
      // The near field in Sierra lies well below the snow line.
      else if (Math.abs(heights[k + 1] - heights[k]) > 2 * sx || Math.abs(heights[k + nx + 1] - heights[k]) > 2 * sz)
        cell = ids.rock
      const top = Math.min(h - 2, Math.round((Math.max(surface, water) - min[1]) / sy))
      ground[z * w + x] = top
      peak[j * nx + i] = Math.max(peak[j * nx + i], top)
      for (let y = 0; y <= top; y++) cells[z * plane + y * w + x] = cell
    }

  function box(x: number, y: number, z: number, a: number, b: number, c: number, code: number) {
    const x0 = Math.max(1, Math.floor((x - a / 2 - min[0]) / sx) + 1),
      x1 = Math.min(w - 2, Math.ceil((x + a / 2 - min[0]) / sx))
    if (x0 > x1) return
    const y0 = Math.max(1, Math.floor((y - b / 2 - min[1]) / sy) + 1),
      y1 = Math.min(h - 2, Math.ceil((y + b / 2 - min[1]) / sy))
    const z0 = Math.max(1, Math.floor((z - c / 2 - min[2]) / sz) + 1),
      z1 = Math.min(d - 2, Math.ceil((z + c / 2 - min[2]) / sz))
    if (y0 > y1 || z0 > z1) return
    for (let k = Math.floor((z0 - 1) / 3); k < z1 / 3; k++)
      for (let i = Math.floor((x0 - 1) / 3); i < x1 / 3; i++) {
        peak[k * nx + i] = Math.max(peak[k * nx + i], y1)
      }
    for (let k = z0; k <= z1; k++)
      for (let j = y0; j <= y1; j++) {
        const index = k * plane + j * w
        cells.fill(code, index + x0, index + x1 + 1)
      }
  }
  for (const p of props) {
    const { kind, x, y, z, w: a, h: b, d: c } = p
    if (kind === 'hangar') {
      // The bays face the runway. Leave the front and interior clear.
      box(x + Math.sign(x) * a * 0.5, y, z, 0.36, b, c, ids.steel)
      for (const sign of [-1, 1]) box(x, y, z + sign * c * 0.5, a, b, 0.36, ids.steel)
      box(x, y + b * 0.5 - 0.5, z, a, 1.1, c, ids.roof)
    } else if (kind === 'crane' || kind === 'gantry') {
      for (const sign of [-1, 1])
        box(
          x + sign * a * (kind === 'crane' ? 0.09 : 0.5),
          y,
          z,
          kind === 'crane' ? 2 : 0.25,
          b,
          Math.min(c, 2),
          ids.yellow,
        )
      if (kind === 'crane') box(x - 14, y + b * 0.5, z, a, 1.5, 2, ids.yellow)
      else box(x, y + b * 0.5, z, a, 0.32, c, ids.yellow)
    } else if (kind === 'turbine') {
      box(x, y, z, a * 0.085, b, a * 0.085, ids.wall)
    } else if (kind === 'tree') {
      box(x, y + b * 0.17, z, a * 0.75, b * 0.66, c * 0.75, ids.crown)
    } else {
      const code = kind === 'container' ? tint[Math.floor(1000 * p.seed) % 8] : (materials[kind] ?? ids.steel)
      box(x, y, z, a, b, c, code)
    }
  }
  if (place.indoor) {
    // Geometry follows the glazed high side strips, end-wall panels and
    // ceiling fixtures in airfield.ts. The steel roof itself is opaque.
    for (let z = 1; z < d - 1; z++) {
      const Z = min[2] + (z - 0.5) * sz
      for (let y = 1; y < h - 1; y++) {
        const Y = min[1] + (y - 0.5) * sy
        const window =
          !garage && Y > 7.15 && Y < 10.45 && Math.abs(Z) < 27.4 && Math.abs(Z - 8.2 * Math.round(Z / 8.2)) < 2.8
        const k = z * plane + y * w
        cells[k] = cells[k + w - 1] = window ? glass : ids.wall
        if (
          garage &&
          Math.abs(Y - 3.84) < sy * 0.55 &&
          Math.abs(Z) < 39 &&
          Math.abs(Z - 16 * Math.round(Z / 16)) < 6.8
        ) {
          cells[k] = ids.cyan
          cells[k + w - 1] = ids.pink
        }
      }
      cells.fill(ids.roof, (z + 1) * plane - w + 1, (z + 1) * plane - 1)
    }
    for (let x = 1; x < w - 1; x++)
      for (let y = 1; y < h - 1; y++) {
        const X = min[0] + (x - 0.5) * sx,
          Y = min[1] + (y - 0.5) * sy
        const window =
          !garage && Math.abs(Y - 10.85) < 0.81 && Math.abs(X) < 18.6 && Math.abs(X - 7.8 * Math.round(X / 7.8)) < 3
        // The end panels glow, but the shadow mask behind them is opaque.
        cells[x + y * w] = cells[x + y * w + (d - 1) * plane] = window ? ids.frosted : ids.wall
      }
    for (let j = -4; j <= 4; j++)
      for (let i = -2; i <= 2; i++) {
        box(
          i * (garage ? 9 : 8),
          place.ceiling - (garage ? 0.78 : 2.56),
          j * place.depth * 0.22,
          0.46,
          0.097,
          3.64,
          garage ? (j % 2 ? ids.cool : ids.mauve) : ids.warm,
        )
      }
  }
  return { w, plane, sx, sy, sz, cells, ground, peak, albedo, emission, ids }
}

/** Highest occupied voxel in an axis-aligned square enclosing every
 * possible ray from each outdoor probe column. Two separable max passes. */
export function localPeaks(peak: Int16Array, [nx, , nz]: Vec, rx: number, rz: number) {
  const rows = new Int16Array(peak.length)
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      let top = 0
      for (let x = Math.max(0, i - rx); x <= Math.min(nx - 1, i + rx); x++) top = Math.max(top, peak[k * nx + x])
      rows[k * nx + i] = top
    }
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      let top = 0
      for (let z = Math.max(0, k - rz); z <= Math.min(nz - 1, k + rz); z++) top = Math.max(top, rows[z * nx + i])
      peak[k * nx + i] = top
    }
}
