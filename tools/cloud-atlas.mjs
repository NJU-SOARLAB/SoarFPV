// Original normalized cumulus volumes. Precompute single scattering so
// the flight shader can integrate the density and lighting in one fetch.
// Run with node tools/cloud-atlas.mjs from the repository root.
import { gzipSync } from 'node:zlib'
import { writeFile } from 'node:fs/promises'
const W = 96,
  H = 64,
  D = 96,
  N = 8
const atlas = new Uint8Array(W * H * D * N * 2)
let seed = 140017
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
const lut = Float32Array.from({ length: 64 ** 3 }, () => rnd() * 2 - 1)
const hash = (x, y, z) => lut[(x & 63) | ((y & 63) << 6) | ((z & 63) << 12)]
const mix = (a, b, t) => a + (b - a) * t
const soft = (a) => a * a * (3 - 2 * a)
const sat = (x) => Math.max(0, Math.min(1, x))
function noise(x, y, z) {
  const a = Math.floor(x),
    b = Math.floor(y),
    c = Math.floor(z)
  const u = soft(x - a),
    v = soft(y - b)
  return mix(
    mix(mix(hash(a, b, c), hash(a + 1, b, c), u), mix(hash(a, b + 1, c), hash(a + 1, b + 1, c), u), v),
    mix(
      mix(hash(a, b, c + 1), hash(a + 1, b, c + 1), u),
      mix(hash(a, b + 1, c + 1), hash(a + 1, b + 1, c + 1), u),
      v,
    ),
    soft(z - c),
  )
}
const index = (i, j, k) => i + W * (j + H * k)
for (let n = 0; n < N; n++) {
  const field = new Float32Array(W * H * D)
  // Flat bases under irregular families of rising, merging turrets. Sparse
  // broken cells and wider, mature anvils don't share a central silhouette.
  const cells = []
  const heads = 2 + (n % 4)
  for (let j = 0; j < heads; j++) {
    const d = (j / (heads - 1) - 0.5) * 0.51
    const baseX = 0.5 + d,
      baseZ = 0.38 + 0.24 * rnd()
    const height = 0.23 + 0.48 * rnd()
    const dx = (rnd() - 0.5) * 0.15,
      dz = (rnd() - 0.5) * 0.2
    cells.push([baseX, 0.204, baseZ, 0.193, 0.177, 0.18 + rnd() * 0.1])
    for (let i = 0; i < 21; i++) {
      const a = i * 2.4
      const rise = i === 0 ? 1 : rnd()
      const k = 0.062 + (0.14 * (1 - rise) + 0.04) * rnd()
      const r = 0.063 + 0.083 * rnd()
      cells.push([
        baseX + Math.cos(a) * k + dx * rise,
        0.104 + height * rise,
        baseZ + Math.sin(a) * k + dz * rise,
        r,
        0.095 + 0.114 * rnd(),
        r * (0.95 + 0.38 * rnd()),
      ])
    }
  }
  for (let k = 0; k < D; k++)
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const x = (i + 0.5) / W,
          y = (j + 0.5) / H,
          z = (k + 0.5) / D
        const pad = Math.min(x, 1 - x, y, 1 - y, z, 1 - z)
        if (pad < 0.017) continue
        const u = x * 6.1 + 11.6 * n,
          v = y * 5.7,
          w = z * 6.1
        const dx = noise(u, v, w),
          dy = noise(u + 13.2, v + 9.3, w + 3),
          dz = noise(u, v + 7.6, w + 7)
        const xx = x + dx * 0.055,
          yy = y + dy * 0.072,
          zz = z + dz * 0.056
        let envelope = -2
        for (const c of cells) {
          const d2 = ((xx - c[0]) / c[3]) ** 2 + ((yy - c[1]) / c[4]) ** 2 + ((zz - c[2]) / c[5]) ** 2
          if (d2 > 4) continue
          const d = (1 - Math.sqrt(d2)) * c[3]
          const k = Math.max(0, 0.035 - Math.abs(d - envelope))
          envelope = Math.max(envelope, d) + (k * k) / 0.14
        }
        // Round the shoulders before the atlas boundary, even for a
        // wide turret. Preserve a ragged fringe instead of a planar cut.
        const radial = Math.hypot(xx - 0.5, zz - 0.5, 0.45 * (yy - 0.33))
        envelope = Math.min(envelope, 0.44 - radial + 0.012 * dx)
        if (envelope < -0.08) continue
        const curl =
          0.059 * noise(u * 2.1, v * 2.1, w * 2.1) +
          0.034 * noise(u * 4.34, v * 4.34, w * 4.34) +
          0.018 * noise(u * 8.7, v * 8.7, w * 8.7) +
          0.012 * noise(u * 15, v * 15, w * 15)
        const base = sat((y - 0.06 + 0.021 * dx + curl * 0.27) / 0.065)
        const density = soft(sat((envelope + 0.002 + curl) * 11.2)) * base * soft(sat((pad - 0.017) * 10))
        field[index(i, j, k)] = density * sat(0.73 + 0.31 * dy + 0.5 * curl)
      }
  for (let k = 0; k < D; k++)
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const start = index(i, j, k),
          out = 2 * (n * field.length + start)
        const local = field[start]
        let mass = 0
        for (let t = 1; t < 64; t++) {
          if (j + t >= H || i + t >= W) break
          mass += field[index(i + t, j + t, k)]
        }
        const direct = Math.exp(-mass * 0.26)
        const multiple = 0.35 * Math.exp(-mass * 0.063)
        atlas[out] = Math.round(255 * local)
        atlas[out + 1] = local < 0.0001 ? 0 : Math.round(255 * sat(0.73 * direct + multiple))
      }
}
const packed = gzipSync(atlas, { level: 9 })
await writeFile('public/sky/cumulus.gz', packed)
console.log('Cumulus density + scattering, RG8:', atlas.length, 'bytes, gzip:', packed.length)
