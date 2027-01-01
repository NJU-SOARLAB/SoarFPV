import { random } from '../sim/math'
import type { AddProp } from './objects'

// Survey in metres, north is -Z. Leave both sides of the strip free of
// equipment. Only the eastern shoulder connects to the operations apron.
export const meadowBays = [-105, -70, -35, 0, 35, 70]
export const meadowLinks = [-91, 91]
export const meadowThermals = [
  [-490, -285],
  [-760, 485],
  [375, -575],
  [630, 265],
] as const
export function meadowPavement(x: number, z: number) {
  if (Math.abs(x) < 11 && Math.abs(z) < 240) return 0.006
  if (x >= 48 && x < 86 && Math.abs(z) < 130) return 0.004
  if (x >= 11 && x < 48 && Math.abs(Math.abs(z) - 91) < 6) return 0.004
  return 0
}

// The long axis of the eastern escarpment. Westerly winds climb its west
// face. Keep this continuous so the wind model can query the same ridge.
export function meadowCrest(z: number) {
  return 1100 + 106 * Math.sin(z / 481) + 46 * Math.sin(z / 157 - 0.3)
}

export function populateMeadow(add: AddProp, height: (x: number, z: number) => number) {
  for (const z of meadowBays) {
    add('hangar', 76, z, 11, 6.4, 23)
    add('bench', 80.3, z - 7.2, 0.91, 2.1, 2.56)
  }
  add('tower', 77, 111, 7.6, 18, 7.6)
  add('van', 76, 123, 2.02, 2.15, 4.79)
  add('tug', 69, -53, 2, 1.73, 5.23)
  add('utility', 75, 40.5, 1.5, 1.72, 2.75)
  for (const z of [-152, 152]) add('windsock', 53, z, 0.24, 4.6, 0.24)

  // Irregular belts of firs on the lower shoulders of the pass. No random
  // placements on the tracts used for an outlanding or in either approach.
  const rng = random(70031)
  for (const [cx, cz, rx, rz, angle] of [
    [840, -1180, 95, 385, -0.41],
    [762, -600, 59, 264, 0.29],
    [992, 157, 79, 299, 0.21],
    [794, 714, 86, 325, -0.13],
    [918, 1530, 86, 504, -0.35],
    [1330, -1550, 283, 432, 0.62],
    [1375, -405, 182, 480, 0.3],
    [1640, 528, 287, 338, 0.52],
    [-1290, 1054, 111, 350, -0.78],
    [-1036, -812, 104, 361, 0.32],
    [-925, -1378, 83, 418, 0.49],
    [-1547, 151, 90, 339, -0.35],
  ]) {
    for (let i = -rx; i < rx; i += 13)
      for (let j = -rz; j < rz; j += 13) {
        const u = i + 8 * rng(),
          v = j + 8 * rng()
        const spread = (u / rx) ** 2 + (v / rz) ** 2
        if (spread > 0.5 + 0.63 * rng() || rng() < 0.19) continue
        const x = cx + Math.cos(angle) * u + Math.sin(angle) * v
        const z = cz - Math.sin(angle) * u + Math.cos(angle) * v
        const h = height(x, z)
        const slope = Math.hypot(height(x + 2, z) - h, height(x, z + 2) - h) / 2
        if (slope > 1.03 || Math.abs(x) < 665 || h > 430) continue
        const size = (8 + 12 * rng()) * (1.06 - 0.24 * spread)
        add('tree', x, z, size * 0.46, size, size * 0.46, h - 0.4 - slope)
      }
  }
  // Pockets of denser evergreen forest trail off the shoulders onto
  // individual spurs. Leave the main soaring crest mostly exposed.
  for (let j = -174; j <= 174; j++) {
    const along = j * 10.7
    const width = 60 + 47 * Math.sin(along / 156) + 32 * Math.cos(along / 78)
    for (let i = -width; i < width; i += 10.3) {
      const z = along + 8 * rng()
      const x = meadowCrest(z) - 402 + i + 8 * rng() + 47 * Math.sin(z / 113)
      if (x < 665 || rng() < 0.17) continue
      const size = 10 + 10 * rng()
      add('tree', x, z, size * 0.49, size, size * 0.49, height(x, z) - 0.85)
    }
  }
}
