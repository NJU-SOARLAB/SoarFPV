import type { Prop, ObjectKind } from './objects'
import type { Locale } from './terrain'
import { modelSolid, type Solid, type CollisionModel } from './collision'
import { treeProfile } from './tree-profile'

const vehicle: Partial<Record<ObjectKind, CollisionModel>> = {
  fire: 'mesh-fire',
  van: 'mesh-van',
  tug: 'mesh-tug',
  utility: 'mesh-utility',
  forklift: 'forklift',
}
const fixed: Partial<Record<ObjectKind, CollisionModel>> = {
  tower: 'mesh-tower',
  radar: 'mesh-satel',
  beacon: 'mesh-lighthouse',
  lamp: 'street',
  barrier: 'barrier',
  cart: 'cart',
  dolly: 'dolly',
  hydrant: 'hydrant',
  pendant: 'pendant',
}
const stones: CollisionModel[] = ['stone', 'lichen']
const desert: CollisionModel[] = ['sandstone', 'duplex', 'talus', 'mesh-rock', 'talus', 'duplex']
const shore: CollisionModel[] = ['reef', 'escarpment']
const crates: CollisionModel[] = ['case', 'crate', 'tank', 'case', 'crate', 'barrel']
const sides = [-1, 1]
const turn = Math.PI / 2
// Axial offset and outer radius as fractions of wheel diameter, fitted
// around the twisted main blade and swept tip in models/parts.ts.
const wheel = [
  [-0.016, 0.27],
  [-0.012, 0.333],
  [-0.006, 0.409],
  [0.001, 0.462],
  [0.011, 0.49],
  [0.021, 0.49],
  [0.027, 0.457],
]

function column(out: Solid[], x: number, y: number, z: number, diameter: number, h: number, tip = diameter) {
  out.push({
    shape: 'round',
    x,
    y,
    z,
    w: diameter,
    d: diameter,
    h,
    bottom: diameter / 2,
    top: tip / 2,
    sides: tip === diameter ? 12 : 5,
  })
}

function rod(out: Solid[], x: number, y: number, z: number, u: number, v: number, t: number, width: number) {
  const vx = u - x,
    vy = v - y,
    vz = t - z
  out.push({
    shape: 'rod',
    x: (x + u) / 2,
    y: (y + v) / 2,
    z: (z + t) / 2,
    w: Math.abs(vx) + width,
    h: Math.abs(vy) + width,
    d: Math.abs(vz) + width,
    vx,
    vy,
    vz,
    radius: width / 2,
  })
}

// All dimensions below are world metres. Match the authored transforms in
// Library.collect, including half turns, centred pivots and uneven scales.
export function addColliders(out: Solid[], o: Prop, place: Locale, height: (x: number, z: number) => number) {
  const { kind, x, y, z, w, h, d, seed } = o
  const base = y - h / 2,
    top = y + h / 2,
    id = Math.floor(seed * 1000),
    quarter = id % 2 ? turn : -turn
  if (kind === 'tree') {
    const tree = treeProfile(o, place)
    const diameter = tree.treeWidth * 0.81
    out.push({
      shape: 'tree',
      x,
      y,
      z,
      w: diameter,
      h,
      d: diameter,
      stemHeight: tree.stemHeight,
      stem: tree.stemWidth,
      crown: tree.crownHeight,
    })
    if (place.night) out.push({ x, y: 0.2, z, w: 2.45, h: 0.4, d: 2.45 })
    return
  }
  if (kind === 'boulder') {
    const list = place.id === 'canyon' ? desert : place.id === 'islands' ? shore : stones
    out.push(modelSolid(list[id % list.length], x, base, z, w, h, d, seed * 6.28))
    return
  }
  const asset = fixed[kind],
    motor = vehicle[kind]
  if (asset) {
    out.push(modelSolid(asset, x, base, z, w, h, d))
    return
  }
  if (motor) {
    if (kind === 'forklift' && x > 0) out.push(modelSolid('lift', x, base, z, w, h, d, Math.PI))
    else out.push(modelSolid(motor, x, base, z, d, h, w, quarter))
    return
  }
  const block = (x: number, y: number, z: number, w: number, h: number, d: number) => out.push({ x, y, z, w, h, d })
  const cylinder = (x: number, y: number, z: number, w: number, h: number) => column(out, x, y, z, w, h)
  switch (kind) {
    case 'crate': {
      const n = h > 1.72 ? 2 : 1
      for (let i = 0; i < n; i++)
        out.push(modelSolid(crates[id % 6], x, base + (i * h) / n, z, w, h / n, d, seed * 0.07))
      break
    }
    case 'barrel':
      out.push(modelSolid('barrel', x, base, z, w, h, d, seed * 6.28))
      break
    case 'car': {
      const lane = Math.sign(x - 29 - Math.round((x - 29) / 58) * 58)
      out.push(
        modelSolid(
          id % 3 ? 'mesh-coupe' : 'mesh-hatch',
          x,
          base,
          z,
          d,
          h,
          w,
          place.id === 'metro' ? lane * turn : quarter,
        ),
      )
      break
    }
    case 'ship': {
      const keelHeight = Math.max(h, (top - (place.water ?? base + 0.2 * h)) / (1 - 0.185))
      out.push(modelSolid('mesh-cargo', x, top - keelHeight, z, d, keelHeight, w, quarter))
      break
    }
    case 'house': {
      const model = seed < 0.37 ? 'mesh-villa' : seed < 0.58 ? 'barn' : 'lodge'
      out.push(
        modelSolid(model, x, base - 0.34, z, w, h * (model === 'mesh-villa' ? 1.23 : 1.1), d, id % 2 ? 0 : Math.PI),
      )
      const end = x + (seed > 0.5 ? 7.64 : -7.64)
      const fz = z + 9.34
      for (let i = 0; i < 8; i++) {
        const px = end + (x - end) * i * 0.097,
          py = height(px, fz)
        block(px, py + 0.51, fz, 0.087, 1.06, 0.093)
        if (i === 7) break
        const nx = end + (x - end) * (i + 1) * 0.097,
          ny = height(nx, fz)
        for (const dy of [0.34, 0.79]) rod(out, px, py + dy, fz, nx, ny + dy, fz, 0.073)
      }
      break
    }
    case 'crane':
      out.push(modelSolid('mesh-crane', x - 14, base, z, w, h, Math.min(19, d)))
      break
    case 'hangar': {
      const side = Math.sign(x)
      out.push(modelSolid('shed', x, base, z, d, h, w, side * turn))
      for (const q of sides)
        out.push(
          modelSolid('cooler', x + side * 3.26, 1.86, z + q * (d / 2 + 0.13), 1.22, 1.13, 0.48, q < 0 ? Math.PI : 0),
        )
      block(x - side * (w / 2 - 0.067), 4.28, z + side * 8.77, 0.103, 0.79, 2.79)
      for (const mount of sides)
        block(x - side * (w / 2 - 0.089), 4.96, z + side * 8.77 + mount * 1.06, 0.072, 0.78, 0.067)
      break
    }
    case 'rack':
      out.push(modelSolid('racking', x, base, z, d, h, w, Math.sign(x) * turn))
      break
    case 'bench':
      out.push(
        place.indoor
          ? modelSolid('bench', x, base, z, w, h, d)
          : modelSolid('bench', x, base, z, d, h, w, Math.sign(x) * turn),
      )
      break
    case 'cabinet':
      out.push(modelSolid('mesh-cabinet', x, base, z, w, h, d, place.indoor ? Math.PI : 0))
      break
    case 'cactus':
      cylinder(x, y, z, w * 0.25, h)
      for (const s of sides) {
        const arm = y + s * h * 0.17
        block(x + s * w * 0.16, arm, z, w * 0.34, h * 0.18, w * 0.18)
        cylinder(x + s * w * 0.32, arm + 0.12 * h, z, w * 0.16, 0.29 * h)
      }
      break
    case 'windsock':
      cylinder(x, y, z, 0.088, h)
      cylinder(x, base + 0.16, z, 0.34, 0.32)
      cylinder(x, top, z, 0.163, 0.087)
      break
    case 'turbine': {
      column(out, x, y, z, 5.5, h, 1.8)
      block(x, top, z, 3, 3, 7)
      block(x, base + 2.33, z - 1.97, 1.29, 3.19, 0.46)
      for (const s of sides) block(x + s * 0.48, y, z + 1.36, 0.092, h, 0.14)
      // Renderer-local blade phase is not a shared simulation clock. Use
      // the actual swept rotor disk, forward of the tapered steel mast.
      rod(out, x, top, z - 4.54, x, top, z - 2.86, 3.46)
      for (let i = 1; i < wheel.length; i++) {
        const [a, u] = wheel[i - 1],
          [b, v] = wheel[i]
        const diameter = 2 * w * Math.max(u, v)
        out.push({
          shape: 'round',
          x,
          y: top,
          z: z - 3.7 + ((a + b) * w) / 2,
          w: diameter,
          h: diameter,
          d: (b - a) * w,
          bottom: u * w,
          top: v * w,
          axisZ: true,
        })
      }
      break
    }
    case 'antenna':
      for (let j = 0; j < 17; j++) {
        const r = w * (0.51 - (0.41 * j) / 17),
          q = w * (0.51 - (0.41 * (j + 1)) / 17)
        const lo = base + (h * j) / 17,
          hi = base + (h * (j + 1)) / 17
        for (const sx of sides)
          for (const sz of sides) {
            const u = x + sx * r,
              v = z + sz * r
            rod(out, u, lo, v, x + sx * q, hi, z + sz * q, 0.28)
            rod(out, u, lo, v, x - sx * q, hi, z + sz * q, 0.126)
            rod(out, u, lo, v, x + sx * q, hi, z - sz * q, 0.126)
          }
        if (j % 4 === 0) {
          block(x, hi, z, q * 2.64, 0.44, q * 2.64)
          for (const s of sides) {
            block(x + s * q, hi + 0.44, z, 0.42, 0.52, 0.42)
            block(x + s * q, hi + 1.83, z, 0.46, 2.4, 1.16)
          }
        }
      }
      cylinder(x, top + 0.39, z, 1, 0.81)
      break
    case 'tank':
    case 'pipe':
      cylinder(x, y, z, w, h)
      for (let j = 1; j < 5; j++) cylinder(x, base + (j * h) / 5, z, w + 0.24, h * 0.054)
      cylinder(x, top, z, w + 0.3, 0.6)
      if (kind === 'tank') {
        out.push(modelSolid('valve', x - w / 2 - 0.48, base + 0.45, z - 1.1, 0.83, 1.34, 0.72, turn))
        for (let i = 0; i < 28; i++) {
          const a = (i * Math.PI) / 14,
            b = ((i + 1) * Math.PI) / 14
          const px = x + w * 0.48 * Math.cos(a),
            pz = z + w * 0.48 * Math.sin(a)
          cylinder(px, top + 0.79, pz, 0.085, 1.3)
          rod(out, px, top + 1.43, pz, x + w * 0.48 * Math.cos(b), top + 1.43, z + w * 0.48 * Math.sin(b), 0.11)
        }
        for (const s of sides) cylinder(x - w * 0.511, y, z + 0.46 * s, 0.12, h)
        for (let j = 0; j < h / 0.55; j++) block(x - w * 0.514, base + j * 0.55, z, 0.115, 0.073, 1.03)
      }
      break
    case 'factory':
      out.push(o)
      block(x, top, z, w + 2, 2, d + 2)
      for (let j = -2; j <= 2; j++)
        for (let i = 1; i < h / 5; i++)
          out.push(
            modelSolid(
              'factory-window',
              x - w / 2 - 0.07,
              base + 5 * i - 2,
              z + j * d * 0.173,
              5.2,
              3.1,
              0.35,
              -turn,
            ),
          )
      break
    case 'office':
      out.push(o)
      block(x, top + 0.79, z, w * 0.62, 1.6, d * 0.65)
      block(x, top + 1.63, z, w * 0.635, 0.15, d * 0.66)
      if (seed > 0.52) block(x, top - 1.78, z, w + 0.1, 0.47, d + 0.1)
      if (place.night && h < 32) {
        for (const s of sides) block(x, top + 0.091, z + s * d * 0.5, w + 0.58, 0.41, 0.45)
        for (let j = -1; j <= 1; j++) block(x + j * w * 0.2, top + 1.89, z, w * 0.169, 0.35, d * 0.48)
      }
      for (let j = -1; j <= 1; j++) out.push(modelSolid('cooler', x + j * 2.21, top + 1.67, z, 2.01, 1.94, 1.06))
      for (const s of sides) {
        block(x, top + 0.28, z + s * (d * 0.5 - 0.15), w, 0.56, 0.25)
        block(x + s * (w * 0.5 - 0.15), top + 0.28, z, 0.25, 0.56, d)
        if (seed > 0.45) block(x + s * w * 0.37, y, z, w * 0.086, h, d * 1.013)
        if (place.night && seed > 0.62) block(x + s * w * 0.5, y, z, 0.23, h, 0.44)
        if (h > 120) {
          cylinder(x + s * w * 0.21, top + 4.4, z, 0.32, 7.3)
          cylinder(x + s * w * 0.21, top + 8.07, z, 0.64, 0.34)
        }
        if (place.night && Math.abs(x) < 490 && Math.abs(z) < 516) {
          const ax = x + s * (w * 0.5 + 0.12),
            az = z + s * d * 0.13
          block(ax, 3.91, az, 1.94, 0.45, d * 0.61)
          for (const a of sides) block(ax + s * 0.66, 1.88, az + a * d * 0.274, 0.236, 3.75, 0.228)
          block(ax, 4.71, az, 0.75, 1.35, 6.65)
          if (h > 63 && seed > 0.47) {
            const wall = Math.min(9.3, h * 0.093)
            block(x, top - wall, z + s * (d / 2 + 0.478), w * 0.79, wall, 0.94)
          }
        }
      }
      break
    case 'bridge':
      out.push(o)
      for (const s of sides) {
        const sideZ = z + s * d * 0.49,
          lamp = x + s * w * 0.246
        block(x, top + 0.28, sideZ, w, 0.53, 0.3)
        block(x, top + 1.03, sideZ, w, 0.09, 0.115)
        block(x, base - 0.44, z + s * d * 0.32, w, 0.9, 0.49)
        block(x, base - 0.27, z + s * d * 0.43, w, 1.15, 0.23)
        block(x, base - 0.88, z + s * d * 0.43, w, 0.15, 0.91)
        for (let j = -5; j <= 5; j++) block(x + (j * w) / 11, top + 0.78, sideZ, 0.083, 0.58, 0.086)
        cylinder(lamp, top + 3.91, sideZ, 0.13, 7.82)
        rod(out, lamp, top + 7.67, sideZ, lamp, top + 8.09, sideZ - 2.41 * s, 0.134)
        block(lamp, top + 8.07, sideZ - 2.51 * s, 0.42, 0.17, 1.13)
        if (Math.abs(x) === 168) {
          block(x, top + 5.54, z + s * d * 0.5, 0.33, 11.06, 0.34)
          block(x, top + 10.8, z + s * 5.88, 0.43, 0.36, 4.18)
          block(x, top + 9.23, z + s * 4.43, 0.3, 2.87, 6.6)
        }
      }
      for (let j = 0; j < 7; j++) block(x + w * ((j + 0.5) / 7 - 0.5), base - 0.23, z, 0.31, 0.98, d * 0.85)
      break
    case 'pier':
      block(x, y, z, w * 0.84, h, d * 0.82)
      for (const s of sides) {
        block(x + w * 0.397 * s, y, z, w * 0.18, h, d * 0.97)
        block(x, y, z + d * 0.402 * s, w * 0.78, h, 0.33)
      }
      block(x, top - 0.89, z, w * 1.1, 1.83, d * 1.1)
      block(x, base + 6, z, w * 1.21, 3, d * 1.15)
      if (h > 60) for (let j = 0; j < 3; j++) block(x, top - 11 - j * 17, z, w * 0.64, 1.7, 19.2)
      break
    case 'gantry':
      for (const side of sides) block(x + (side * w) / 2, y, z, 0.25, h, d)
      block(x, top, z, w, 0.32, d)
      break
    case 'column':
      out.push(o)
      if (place.id === 'garage') out.push(modelSolid('sconce', x, base + 2.8, z + d * 0.5 + 0.051, 0.46, 0.36, 0.29))
      for (const s of sides) block(x, y, z + s * d * 0.48, w * 1.28, h, 0.085)
      block(x, base + 1.32, z, w + 0.26, 0.48, d + 0.13)
      block(x, base + 0.49, z, w + 0.24, 0.96, d + 0.15)
      break
    case 'beam':
      out.push(o)
      for (const s of sides) block(x, y + s * h * 0.41, z, w, 0.095, d + 0.12)
      block(x, base - 0.04, z, w * 0.67, 0.075, 0.18)
      break
    default:
      out.push(o)
  }
}
