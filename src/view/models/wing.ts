import * as T from 'three'
import type { Wing } from '../../sim/fleet'
import { bodyWrap, wings } from './livery'
import {
  cable,
  skin,
  part,
  batch,
  ball,
  box,
  cylinder,
  foilUV,
  sectionThickness,
  foil,
  group,
  hull,
  paint,
  ring,
  rod,
  rotor,
  type Palette,
  type Spin,
  type WingPlan,
} from './parts'

export type Wheel = { moving: T.Group; tyre: T.Group; stowed: T.Quaternion; radius: number; speed: number }
export type Surface = { pivot: T.Group; control: 'x' | 'y' | 'z' | 'flap'; sign: number }
// Each trailing panel rotates about the actual swept and dihedral hinge
// axis. The fixed section terminates at the hinge so there is no duplicate
// static aileron inside the deflected one.
function panel(parent: T.Group, p: WingPlan, s: number, height: number, from: number, to: number, mat: T.Material) {
  const chord = (u: number) => p.chord * (1 + (p.tip - 1) * u)
  const t = p.hinge!
  const line = (u: number) =>
    new T.Vector3(
      s * p.span * u,
      height + p.rise * u + 4 * (p.camber ?? 0) * t * (1 - t) * chord(u),
      p.root + p.sweep * u + t * chord(u),
    )
  const origin = line(from)
  const dir = line(to).sub(origin).multiplyScalar(s).normalize()
  const joint = group(parent)
  joint.position.copy(origin)
  joint.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), dir)
  const pivot = group(joint)
  const inverse = joint.quaternion.clone().invert()
  const skinGeo = skin(
    12,
    18,
    (u, v) => {
      const loc = from + u * (to - from)
      const x = (1 - Math.cos(Math.PI * 2 * v)) * 0.5
      const taper = 0.04 + 0.96 * Math.sqrt(Math.min(1, u * 38, (1 - u) * 38))
      const up = Math.sign(0.5 - v) * 0.19 * p.thickness * chord(loc) * (1 - x) ** 0.7 * taper
      const camber = 4 * (p.camber ?? 0) * t * (1 - t) * chord(loc)
      const point = line(loc).sub(origin)
      point.y += up - camber * x
      point.z += chord(loc) * (1 - t) * (0.012 + 0.988 * x)
      return point.applyQuaternion(inverse).toArray()
    },
    p.wrap ? foilUV(s, from, to, t, 1) : undefined,
  )
  part(pivot, skinGeo, mat)
  return pivot
}
export function airplane(f: Wing, main: T.Group, m: Palette, spins: Spin[], surfaces: Surface[], wheels: Wheel[]) {
  const body = group(main)
  const accent = m.accent.color.getStyle()
  const skinPaint = bodyWrap(f, accent),
    wingPaint = wings(f, accent)
  const l = f.length,
    r = f.span * 0.5,
    prop = f.engine === 'prop',
    sport = f.id === 'pattern',
    jet = f.engine === 'jet',
    trainer = f.id === 'trainer'
  const base = group(body)
  base.scale.setScalar(l)
  if (trainer || sport) {
    hull(
      base,
      skinPaint,
      [
        [-0.46, 0.028, 0.028, 0.005],
        [-0.43, 0.055, 0.061, 0.003],
        [-0.34, 0.068, 0.072, 0.01],
        [-0.23, 0.074, 0.079, 0.004],
        [-0.11, 0.079, 0.096, 0.006],
        [0.02, 0.075, 0.101, 0.01],
        [0.12, 0.066, 0.084, 0.015],
        [0.32, 0.033, 0.049, 0.033],
        [0.49, 0.014, 0.024, 0.048],
        [0.53, 0.002, 0.003, 0.05],
      ],
      trainer ? 0.63 : 0.84,
    )
    if (trainer) {
      hull(
        base,
        m.canopy,
        [
          [-0.22, 0.052, 0.002, 0.076],
          [-0.162, 0.074, 0.042, 0.098],
          [-0.054, 0.076, 0.049, 0.098],
          [0.064, 0.071, 0.044, 0.098],
          [0.132, 0.063, 0.003, 0.086],
        ],
        0.45,
      )
      // Keep glazing and pillar caps below the top skin. The shallow roof
      // saddle carries the high wing across the cabin without a gap.
      hull(
        base,
        m.white,
        [
          [-0.184, 0.061, 0.002, 0.136],
          [-0.154, 0.074, 0.008, 0.143],
          [-0.061, 0.077, 0.009, 0.143],
          [0.038, 0.074, 0.006, 0.145],
          [0.081, 0.064, 0.002, 0.137],
        ],
        0.5,
      )
      for (const s of [-1, 1]) {
        rod(base, m.white, [s * 0.072, 0.07, -0.197], [s * 0.07, 0.15, -0.145], 0.006)
        rod(base, m.white, [s * 0.076, 0.065, -0.038], [s * 0.076, 0.15, -0.04], 0.005)
        rod(base, m.white, [s * 0.069, 0.071, 0.076], [s * 0.067, 0.15, 0.051], 0.007)
      }
      hull(
        base,
        m.accent,
        [
          [-0.468, 0.033, 0.034, 0.006],
          [-0.435, 0.057, 0.06, 0.004],
          [-0.37, 0.067, 0.071, 0.006],
          [-0.355, 0.068, 0.072, 0.007],
        ],
        0.7,
      )
    } else {
      hull(base, m.canopy, [
        [-0.26, 0.024, 0.003, 0.077],
        [-0.164, 0.064, 0.061, 0.091],
        [-0.07, 0.067, 0.084, 0.096],
        [0.13, 0.042, 0.01, 0.098],
        [0.23, 0.001, 0.002, 0.096],
      ])
    }
    // Anti-glare panel follows the cowl. Fasteners and vent louvres are
    // visible on the onboard camera as well as in the hangar.
    const top = [
      [-0.448, 0.055, 0.024],
      [-0.414, 0.071, 0.033],
      [-0.368, 0.079, 0.039],
      [-0.302, 0.083, 0.042],
      [-0.231, 0.085, 0.047],
    ]
    const shade = paint(0x283342, 0.17, 0.66)
    const panelMat = sport ? m.carbon : shade
    const spline = new T.CatmullRomCurve3(top.map(([z, y, w]) => new T.Vector3(w, y, z)))
    const station = (t: number, r: number) => {
      const p = spline.getPoint(t)
      return new T.Vector3(r * p.x, p.y - r * r * 0.0057, p.z)
    }
    part(
      base,
      skin(28, 12, (u, v) => station(u, 2 * v - 1).toArray()),
      panelMat,
    )
    for (const sign of [-1, 1]) {
      cable(
        base,
        m.accent,
        0.00142,
        ...top.map(([z, y, w]) => [sign * w, y - 0.0054, z] as [number, number, number]),
      )
      for (const at of [0.12, 0.42, 0.72, 0.938]) {
        const p = station(at, sign * 0.842)
        cylinder(base, m.steel, p.x, p.y, p.z, 0.00194, 0.0013, 'y', 0.00159, 8)
        cylinder(base, m.dark, p.x, p.y + 0.0007, p.z, 0.00091, 0.0003, 'y', 0.00091, 6)
      }
      for (let i = 0; i < 5; i++) {
        const p = station(0.31 + i * 0.065, sign * 0.355)
        box(base, m.dark, p.x, p.y, p.z, 0.016, 0.0033, 0.0042, 0.001).rotation.z = -sign * 0.091
        box(base, m.steel, p.x, p.y + 0.0016, p.z + 0.001, 0.016, 0.00044, 0.001).rotation.z = -sign * 0.091
      }
      for (let i = 0; i < 3; i++) {
        const z = -0.406 + i * 0.013
        box(base, m.dark, sign * 0.063, 0.016, z, 0.0027, 0.033, 0.0068, 0.001).rotation.x = -0.3
      }
    }
    for (const sign of [-1, 1]) {
      ball(base, m.dark, 0.031 * sign, 0.004, -0.454, 0.017, 0.015, 0.009)
      ring(base, m.steel, 0.031 * sign, 0.004, -0.459, 0.013, 0.0011, 'z')
    }
    ring(base, m.dark, 0, 0.005, -0.463, 0.032, 0.0023, 'z')
    cylinder(base, m.steel, 0, 0.005, -0.463, 0.03, 0.027, 'z')
    cylinder(base, m.dark, 0, 0.005, -0.49, 0.004, 0.05, 'z', 0.029, 32)
    const spinner = group(main, 0, 0.005 * l, -0.479 * l)
    spinner.rotation.x = -Math.PI / 2
    spins.push(rotor(spinner, m.rubber, (sport ? 0.153 : 0.14) * l, 2, 0.024 * l, 1))
  } else {
    // Supersonic-style pointed nose, separate engine nacelles and recessed fans.
    hull(base, skinPaint, [
      [-0.542, 0.001, 0.001, -0.012],
      [-0.455, 0.027, 0.027, -0.005],
      [-0.355, 0.044, 0.043, 0],
      [-0.214, 0.056, 0.065, 0.009],
      [-0.084, 0.084, 0.077, 0.006],
      [0.039, 0.1, 0.074, 0.003],
      [0.19, 0.085, 0.061, 0.008],
      [0.376, 0.048, 0.043, 0.009],
      [0.442, 0.036, 0.036, 0.009],
    ])
    hull(base, m.dark, [
      [-0.547, 0.001, 0.001, -0.012],
      [-0.502, 0.016, 0.014, -0.01],
      [-0.47, 0.024, 0.024, -0.005],
    ])
    hull(base, m.canopy, [
      [-0.385, 0.011, 0.004, 0.034],
      [-0.314, 0.044, 0.049, 0.05],
      [-0.216, 0.046, 0.065, 0.059],
      [-0.136, 0.034, 0.044, 0.062],
      [-0.068, 0.001, 0.002, 0.076],
    ])
    for (const s of [-1, 1]) {
      const duct = group(base, s * 0.076, -0.008, 0)
      hull(duct, m.accent, [
        [-0.148, 0.041, 0.048, 0],
        [-0.122, 0.047, 0.053, 0.002],
        [0.041, 0.048, 0.046, -0.003],
        [0.284, 0.004, 0.005, 0.001],
      ])
      cylinder(duct, m.dark, 0, 0, -0.149, 0.038, 0.005, 'z', 0.038, 32)
      ring(duct, m.steel, 0, 0, -0.151, 0.038, 0.002, 'z')
      cylinder(duct, m.steel, 0, 0, -0.155, 0.004, 0.016, 'z', 0.013)
      for (let j = 0; j < 12; j++) {
        const a = (j * Math.PI) / 6
        box(duct, m.carbon, Math.cos(a) * 0.024, Math.sin(a) * 0.024, -0.152, 0.027, 0.004, 0.002).rotation.z =
          a + 0.18
      }
      rod(base, m.accent, [s * 0.037, 0.024, -0.35], [s * 0.056, 0.047, -0.172], 0.005)
    }
    const frame = paint(0x2d3640, 0.27, 0.41)
    for (const side of [-1, 1]) {
      // Intake lips and louvres, flush access panels and canopy bow.
      cable(
        base,
        frame,
        0.0029,
        [side * 0.043, 0.047, -0.329],
        [side * 0.047, 0.069, -0.247],
        [side * 0.041, 0.074, -0.166],
        [side * 0.006, 0.079, -0.078],
      )
      cable(
        base,
        m.accent,
        0.0031,
        [side * 0.022, 0.022, -0.409],
        [side * 0.035, 0.031, -0.35],
        [side * 0.044, 0.05, -0.306],
        [side * 0.054, 0.03, -0.181],
      )
      for (let i = 0; i < 7; i++) {
        const z = 0.017 + i * 0.018
        box(base, frame, side * 0.094, 0.037, z, 0.022, 0.004, 0.009, 0.0014).rotation.z = -side * 0.46
      }
      for (let i = 0; i < 3; i++) {
        box(base, m.dark, side * 0.059, 0.057, 0.204 + i * 0.012, 0.017, 0.003, 0.003, 0.001).rotation.z =
          -side * 0.71
      }
      rod(base, frame, [side * 0.021, 0.011, -0.451], [side * 0.033, 0.02, -0.392], 0.0018)
    }
    cable(
      base,
      frame,
      0.0023,
      [-0.044, 0.061, -0.228],
      [-0.028, 0.106, -0.228],
      [0, 0.124, -0.228],
      [0.028, 0.106, -0.228],
      [0.044, 0.061, -0.228],
    )
    cylinder(base, m.steel, 0, -0.011, -0.539, 0.002, 0.055, 'z', 0.0016, 10)
    cylinder(base, m.carbon, 0, 0.009, 0.43, 0.043, 0.077, 'z', 0.035, 40)
    for (let j = 0; j < 20; j++) {
      const a = (j * Math.PI) / 10
      box(base, m.steel, Math.cos(a) * 0.036, 0.009 + Math.sin(a) * 0.036, 0.455, 0.002, 0.01, 0.028).rotation.z = a
    }
    cylinder(base, m.dark, 0, 0.009, 0.47, 0.032, 0.003, 'z')
    ring(base, jet ? m.gold : m.steel, 0, 0.009, 0.472, 0.022, 0.003, 'z')
    cylinder(base, m.carbon, 0, 0.009, 0.474, 0.012, 0.013, 'z', 0.006)
    if (f.engine === 'edf') {
      const impeller = group(main, 0, 0.009 * l, 0.474 * l)
      impeller.rotation.x = Math.PI / 2
      spins.push(rotor(impeller, m.steel, 0.031 * l, 12, 0.006 * l, -1))
    }
  }

  const rootHeight = trainer ? 0.152 * l : sport ? -0.018 * l : 0
  const plan: WingPlan = {
    wrap: true,
    hinge: 0.761,
    root: (trainer ? -0.188 : sport ? -0.16 : jet ? -0.155 : -0.131) * l,
    span: r,
    chord: (trainer ? 0.254 : sport ? 0.242 : jet ? 0.386 : 0.362) * l,
    tip: f.tip,
    sweep: (trainer ? 0.017 : sport ? 0.086 : jet ? 0.287 : 0.222) * l,
    rise: trainer ? 0.063 * r : 0.019 * r,
    thickness: prop ? 0.135 : 0.086,
    camber: trainer ? 0.022 : 0.003,
  }
  for (const s of [-1, 1]) {
    const wing = group(body, 0, rootHeight, 0)
    foil(wing, wingPaint, plan, s)
    panel(body, plan, s, rootHeight, 0, 0.166, wingPaint)
    const flap = panel(main, plan, s, rootHeight, 0.168, 0.479, wingPaint)
    const roll = panel(main, plan, s, rootHeight, 0.482, 0.936, wingPaint)
    panel(body, plan, s, rootHeight, 0.937, 1, wingPaint)
    surfaces.push({ pivot: flap, control: 'flap', sign: 1 }, { pivot: roll, control: 'z', sign: -s })
    for (const pos of [0.245, 0.39, 0.553, 0.77, 0.869]) {
      const cc = plan.chord * (1 + (plan.tip - 1) * pos)
      const chordAt = plan.root + plan.sweep * pos + cc * 0.76
      const x = s * r * pos,
        y = rootHeight + plan.rise * pos
      box(body, m.steel, x, y, chordAt, r * 0.018, 0.009 * l, 0.021 * l, 0.002)
      if (pos === 0.245 || pos === 0.553) {
        box(body, m.dark, x, y - 0.037 * cc, chordAt - 0.18 * cc, 0.032 * r, 0.026 * cc, 0.112 * cc, 0.002)
        rod(
          body,
          m.steel,
          [x, y - 0.049 * cc, chordAt - 0.13 * cc],
          [x, y - 0.064 * cc, chordAt + 0.04 * cc],
          0.0016 * l,
        )
        box(body, m.dark, x, y - 0.034 * cc, chordAt + 0.04 * cc, 0.003 * l, 0.072 * cc, 0.013 * l, 0.001)
      }
    }
    ball(
      wing,
      s > 0 ? m.starboard : m.port,
      s * r * 0.988,
      plan.rise,
      plan.root + plan.sweep + plan.chord * plan.tip * 0.32,
      0.008 * l,
      0.008 * l,
      0.014 * l,
    )
    if (trainer) {
      // Four flush wing hold-downs on the thick section, either side of
      // the spar. Heads, dark washers and drive slots are separate metals.
      const u = (0.041 * l) / r
      const chord = plan.chord * (1 + (plan.tip - 1) * u)
      for (const t of [0.305, 0.596]) {
        const x = s * u * r,
          z = plan.root + plan.sweep * u + chord * t
        const y =
          rootHeight + plan.rise * u + chord * (sectionThickness(t, plan.thickness) + 4 * plan.camber! * t * (1 - t))
        cylinder(body, m.dark, x, y, z, 0.0064 * l, 0.0016 * l, 'y', 0.0064 * l, 16)
        cylinder(body, m.steel, x, y + 0.00085 * l, z, 0.0044 * l, 0.0015 * l, 'y', 0.0044 * l, 16)
        box(body, m.dark, x, y + 0.00167 * l, z, 0.0057 * l, 0.00018 * l, 0.0009 * l).rotation.y = s * 0.69
      }
      for (const z of [-0.15, 0.017])
        rod(
          body,
          m.steel,
          [s * 0.063 * l, -0.049 * l, -0.018 * l],
          [s * r * 0.67, rootHeight + plan.rise * 0.67 - 0.008, z * l],
          0.004 * l,
        )
    }
    const tail = group(base, 0, prop ? 0.059 : 0.009, 0.35)
    const plan2: WingPlan = {
      hinge: 0.688,
      root: -0.036,
      span: prop ? 0.231 : 0.178,
      chord: 0.149,
      tip: 0.47,
      sweep: prop ? 0.04 : 0.089,
      rise: prop ? 0 : -0.021,
      thickness: 0.089,
    }
    foil(tail, m.white, plan2, s)
    foil(tail, m.accent, plan2, s, 0.66, 1, 0.001)
    foil(tail, m.dark, plan2, s, 0.57, 0.64, 0.001)
    const elevatorMount = group(main, 0, (prop ? 0.059 : 0.009) * l, 0.35 * l)
    elevatorMount.scale.setScalar(l)
    const elevator = panel(elevatorMount, plan2, s, 0, 0, 1, m.accent)
    surfaces.push({ pivot: elevator, control: 'x', sign: -1 })
    if (s > 0 || jet) {
      const fin = group(base, jet ? s * 0.06 : 0, prop ? 0.054 : 0.017, 0.308)
      fin.rotation.z = jet ? s * 1.26 : Math.PI / 2
      const vertical: WingPlan = {
        hinge: 0.714,
        root: -0.04,
        span: prop ? 0.218 : 0.186,
        chord: 0.226,
        tip: 0.33,
        sweep: prop ? 0.096 : 0.142,
        rise: 0,
        thickness: 0.083,
      }
      foil(fin, m.accent, vertical, jet ? s : 1)
      foil(fin, m.dark, vertical, jet ? s : 1, 0.58, 0.7, 0.001)
      foil(fin, m.white, vertical, jet ? s : 1, 0.71, 0.78, 0.001)
      const hinge = group(main, jet ? s * 0.06 * l : 0, (prop ? 0.054 : 0.017) * l, 0.308 * l)
      hinge.rotation.z = fin.rotation.z
      hinge.scale.setScalar(l)
      const rudder = panel(hinge, vertical, jet ? s : 1, 0, 0.015, 1, m.accent)
      surfaces.push({ pivot: rudder, control: 'y', sign: jet ? s : 1 })
      rod(base, m.dark, [jet ? s * 0.114 : 0, 0.183, 0.403], [jet ? s * 0.117 : 0, 0.208, 0.41], 0.002)
    }
    const x = s * r * (prop ? 0.248 : 0.204),
      z = (sport ? -0.178 : 0.066) * l
    gear(x, z, (prop ? 0.039 : 0.03) * l)
  }
  function gear(x: number, z: number, rad: number) {
    const h = rad - f.clearance
    const pivot = new T.Vector3(x * 0.21, -0.038 * l, z * 0.59)
    const mount = group(main)
    mount.position.copy(pivot)
    const moving = group(mount)
    const offset = group(moving, -pivot.x, -pivot.y, -pivot.z)
    const tyre = group(offset, x, h, z)
    const strut = group(offset)
    const stowed = new T.Quaternion().setFromUnitVectors(
      new T.Vector3(x, h, z).sub(pivot).normalize(),
      new T.Vector3(-Math.sign(x) * 0.16, -0.016, x === 0 ? -1 : 1).normalize(),
    )
    wheels.push({ moving, tyre, stowed, radius: rad, speed: 0 })
    rod(strut, m.steel, [x * 0.21, -0.038 * l, z * 0.59], [x, h, z], 0.006 * l)
    rod(strut, m.dark, [x * 0.28, -0.032 * l, z * 0.64 + 0.034 * l], [x, h + 0.019 * l, z + 0.003 * l], 0.003 * l)
    if (!prop) {
      rod(strut, m.white, [x * 0.21, -0.038 * l, z * 0.59], [x * 0.76, -0.029 * l + h * 0.54, z * 0.81], 0.0089 * l)
      const side = x < 0 ? -1 : 1
      box(
        strut,
        m.accent,
        x * 0.68 + side * 0.009 * l,
        h * 0.68,
        z * 0.88,
        0.006 * l,
        0.059 * l,
        0.033 * l,
        0.002 * l,
      ).rotation.z = -side * 0.37
      cable(
        strut,
        m.dark,
        0.0013 * l,
        [x * 0.26, -0.041 * l, z * 0.61],
        [x * 0.75, h * 0.72, z * 0.84],
        [x + side * rad * 0.3, h, z],
      )
    }
    ring(tyre, m.rubber, 0, 0, 0, rad * 0.76, rad * 0.24, 'x')
    cylinder(tyre, m.steel, 0, 0, 0, rad * 0.58, rad * 0.47, 'x')
    cylinder(tyre, m.dark, 0, 0, 0, rad * 0.19, rad * 0.55, 'x')
    for (const dir of [-1, 1]) {
      const dx = dir * rad * 0.242
      ring(tyre, m.dark, dx, 0, 0, rad * 0.421, rad * 0.033, 'x')
      for (let j = 0; j < 6; j++) {
        const a = (j * Math.PI) / 3
        cylinder(
          tyre,
          m.steel,
          dx + dir * rad * 0.014,
          Math.sin(a) * rad * 0.335,
          Math.cos(a) * rad * 0.335,
          rad * 0.049,
          rad * 0.055,
          'x',
          rad * 0.049,
          6,
        )
      }
    }
    batch(tyre)
    batch(strut)
    if (sport) ball(body, m.white, x, h + 0.012 * l, z, rad * 0.4, rad * 0.89, rad * 1.67)
  }
  if (!sport) gear(0, -l * 0.283, l * 0.029)
  else gear(0, l * 0.445, l * 0.018)
  batch(body)
}
