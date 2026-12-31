import type { Prop } from '../world/objects'
import type { Scenery } from './props'

// Repeated elements get assembled by the same geometry/material batches as
// the rest of the site, including the undersides seen on a racing pass.
export function bridgeDetails(s: Scenery, p: Prop) {
  const { x, y, z, w, h, d, kind } = p
  const base = y - h * 0.5,
    top = base + h
  const b = s.block.bind(s),
    beam = s.beam.bind(s)
  const sea = s.site.water
  const beamPaint = '#465665',
    edge = '#a8b5b7',
    rust = '#986c4b'
  if (kind === 'bridge') {
    for (const side of [-1, 1]) {
      const pz = z + side * d * 0.43
      b(beamPaint, x, base - 0.27, pz, w, 1.15, 0.23)
      b('#77818b', x, base - 0.88, pz, w, 0.15, 0.91)
      b(edge, x, base + 0.24, pz + side * 0.56, w, 0.086, 0.067)
      b(rust, x, base + 0.06, pz + side * 0.56, w, 0.065, 0.067)
      for (let j = 0; j < 14; j++) {
        const a = x + w * ((j + 0.5) / 14 - 0.5)
        b('#60747d', a, base - 0.29, pz + 0.14 * side, 0.097, 0.96, 0.37)
        if (j % 2 === 0) b('#222e3b', a, top + 0.32, pz + side * d * 0.069, 0.71, 0.23, 0.043)
      }
    }
    for (let j = 0; j < 7; j++) {
      const a = x + w * ((j + 0.5) / 7 - 0.5)
      b(beamPaint, a, base - 0.23, z, 0.31, 0.98, d * 0.85)
      for (const side of [-1, 1])
        beam('#869797', [a, base - 0.6, z + side * d * 0.412], [a + w / 7, base - 0.6, z], 0.096)
    }
    b('#45515e', x - w * 0.49, top + 0.017, z, 0.16, 0.035, d * 0.96)
    if (Math.abs(x) === 168) {
      for (const side of [-1, 1]) {
        b('#2a3946', x, top + 5.54, z + side * d * 0.5, 0.33, 11.06, 0.34)
        b('#475867', x, top + 10.8, z + side * 5.88, 0.43, 0.36, 4.18)
        b('#2a4d59', x, top + 9.23, z + side * 4.43, 0.3, 2.87, 6.6)
        s.signs.put(side < 0 ? 25 : 28, x + 0.161, top + 9.23, z + side * 4.43, 6.45, 2.58, Math.PI / 2)
        s.signs.put(side < 0 ? 28 : 25, x - 0.161, top + 9.23, z + side * 4.43, 6.45, 2.58, -Math.PI / 2)
      }
    }
    return
  }
  if (sea === undefined) return
  if (h > 60) {
    // Painted caps, stay anchor plates and railings on the cross beams.
    for (const side of [-1, 1]) {
      b('#6e726e', x + side * (w * 0.5 + 0.02), top - 3.52, z, 0.36, 7.15, 1.76)
      for (let j = 0; j < 8; j++) {
        const a = top - j * 0.65
        b('#26333d', x + side * (w * 0.5 + 0.17), a, z, 0.47, 0.39, 0.81)
        beam(
          '#c0bdac',
          [x + side * (w * 0.5 + 0.31), a, z],
          [x + side * (w * 0.5 + 1.3), a - 0.5, z],
          0.52,
          'lit',
          true,
        )
      }
    }
    return
  }
  for (const side of [-1, 1]) {
    b('#27323b', x + side * 1.38, top + 0.037, z, 1.14, 0.29, d * 0.67)
    b('#828d8d', x + side * w * 0.54, top - 1.16, z, 0.5, 1.05, d * 1.11)
    // Wet line, algae, rubber fender and a yellow cap with dark chevrons.
    b('#34504c', x, sea + 0.43, z + side * d * 0.538, w * 1.22, 1.44, 0.44)
    b('#30404a', x, sea + 1.16, z + side * d * 0.57, w * 1.1, 0.47, 0.35)
    b('#efb237', x, sea + 1.55, z + side * d * 0.54, w * 1.13, 0.34, 0.39)
    b('#242d31', x + side * w * 0.574, sea + 0.65, z, 0.43, 1.98, d * 1.07)
    b('#c1a65d', x + side * w * 0.589, sea + 1.57, z, 0.43, 0.206, d * 1.09)
    for (let j = -3; j <= 3; j++) {
      b('#20292b', x + j * 0.93, sea + 1.54, z + side * (d * 0.54 + 0.208), 0.49, 0.342, 0.042)
      b('#152630', x + j * 0.94, sea + 0.36, z + side * (d * 0.54 + 0.28), 0.185, 1.08, 0.31)
    }
    const lane = side * Math.PI * 0.5
    b('#40545e', x + side * (w * 0.504), sea + 5.13, z, 0.29, 4.65, 3.1)
    b(
      (Math.round(x / 56) % 2 === 0) === side > 0 ? '#ff4631' : '#48d7b0',
      x + side * (w * 0.537),
      sea + 6.53,
      z,
      0.26,
      1.22,
      1.4,
      'shine',
    )
    s.signs.put(8 + (Math.abs(Math.round(x / 56)) % 8), x + side * w * 0.536, sea + 4.45, z, 2.46, 0.71, lane)
  }
  const px = x + 2.13,
    pz = z + d * 0.534
  for (const a of [-1, 1]) b(edge, px + a * 0.337, sea + 13.51, pz, 0.072, 24, 0.09)
  for (let j = 0; j < 49; j++) b(edge, px, sea + 1.74 + j * 0.49, pz, 0.71, 0.048, 0.09)
  b('#707f86', px, sea + 25.71, pz, 0.98, 0.23, 1.46)
}
