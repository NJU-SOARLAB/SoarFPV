import { planform, wingHeight } from '../../sim/planform'
import * as T from 'three'
import type { Wing } from '../../sim/fleet'
import { smooth } from '../../sim/math'
import { bodyWrap, wings } from './livery'
import {
  ball,
  batch,
  box,
  cylinder,
  foil,
  group,
  hull,
  ring,
  rod,
  rotor,
  type Palette,
  type Spin,
  type WingPlan,
} from './parts'
import { panel, type Surface, type Wheel } from './wing'

// Motor off folds the two hinged blades aft, while the spinner and the
// centre yoke keep turning. The blade root is coincident with its hinge.
export const foldAngle = (rpm: number) => -1.135 * (1 - smooth(60, 1260, rpm))

export function sailplane(f: Wing, root: T.Group, m: Palette, spins: Spin[], surfaces: Surface[], wheels: Wheel[]) {
  const shell = group(root)
  const accent = m.accent.color.getStyle()
  shell.name = 'Cirrus · moulded pod and boom'
  hull(
    shell,
    bodyWrap(f, accent),
    [
      [-0.397, 0.021, 0.021, 0.036],
      [-0.364, 0.026, 0.028, 0.03],
      [-0.311, 0.033, 0.037, 0.019],
      [-0.242, 0.041, 0.046, 0.007],
      [-0.144, 0.046, 0.054, 0],
      [-0.061, 0.045, 0.053, 0],
      [0.056, 0.041, 0.044, 0.004],
      [0.16, 0.028, 0.032, 0.008],
      [0.276, 0.016, 0.018, 0.012],
      [0.36, 0.011, 0.012, 0.014],
      [0.402, 0.009, 0.009, 0.014],
    ],
    0.98,
  )
  // Flush, smoked canopy, its perimeter seal and moulded wing roots.
  for (const [trim, mat] of [
    [0.0025, m.dark],
    [0, m.canopy],
  ] as const)
    hull(
      shell,
      mat,
      [
        [-0.32 - trim, 0.003, 0.003, 0.051],
        [-0.288, 0.026 + trim, 0.014, 0.05 - trim],
        [-0.222, 0.034 + trim, 0.027, 0.045 - trim],
        [-0.164, 0.039 + trim, 0.032, 0.044 - trim],
        [-0.112, 0.038 + trim, 0.027, 0.044 - trim],
        [-0.089 + trim, 0.025 + trim, 0.011, 0.048 - trim],
        [-0.083 + trim, 0.006, 0.001, 0.052 - trim],
      ],
      0.95,
    )
  hull(
    shell,
    m.carbon,
    [
      [0.302, 0.0145, 0.014, 0.014],
      [0.412, 0.0106, 0.0106, 0.014],
      [0.695, 0.0071, 0.0071, 0.016],
      [0.756, 0.005, 0.005, 0.019],
    ],
    1,
  )
  hull(shell, m.white, [
    [0.655, 0.006, 0.006, 0.016],
    [0.704, 0.012, 0.013, 0.016],
    [0.75, 0.011, 0.012, 0.014],
    [0.803, 0.002, 0.003, 0.014],
  ])
  for (const z of [0.358, 0.367, 0.665])
    cylinder(shell, m.accent, 0, 0.015, z, z < 0.5 ? 0.0126 : 0.0085, 0.004, 'z')
  cylinder(shell, m.steel, 0, 0.036, -0.4, 0.02, 0.009, 'z')
  const nose = group(root, 0, 0.036, -0.404)
  nose.rotation.x = -Math.PI / 2
  const prop = rotor(nose, m.carbon, 0.114, 2, 0.016, 1, 1, 0.61, 0.0195)
  prop.hub.name = 'Folding tractor · 9 inch'
  cylinder(prop.hub, m.accent, 0, 0.016, 0, 0.0205, 0.035, 'y', 0.004, 40)
  ball(prop.hub, m.accent, 0, 0.0315, 0, 0.0055, 0.004, 0.0055)
  cylinder(prop.hub, m.dark, 0, 0.001, 0, 0.021, 0.003, 'y', 0.021, 40)
  box(prop.hub, m.steel, 0, 0, 0, 0.061, 0.008, 0.013, 0.002)
  prop.folding = []
  for (const mount of prop.blades.children) {
    const foil = mount.children[0]
    const bearing = group(mount, 0.027, 0, 0)
    cylinder(mount, m.dark, 0.027, 0, 0, 0.004, 0.014, 'z')
    cylinder(mount, m.steel, 0.027, 0, 0, 0.002, 0.016, 'z')
    bearing.add(foil)
    foil.position.x = -0.013
    foil.scale.x = (0.114 - 0.027) / (0.114 - 0.013)
    bearing.rotation.z = foldAngle(0)
    prop.folding.push(bearing)
  }
  spins.push(prop)

  const { height, ...outline } = planform(f)
  const plan: WingPlan = { ...outline, wrap: true }
  const paintwork = wings(f, accent)
  for (const s of [-1, 1]) {
    ball(shell, m.white, s * 0.04, 0.025, 0.042, 0.025, 0.024, 0.145)
    for (const [lo, hi] of [
      [0, 0.54],
      [0.54, 1],
    ])
      foil(shell, paintwork, plan, s, lo, hi).position.y = height
    const flap = panel(root, plan, s, height, 0.041, 0.539, paintwork)
    const roll = panel(root, plan, s, height, 0.542, 0.962, paintwork)
    surfaces.push({ pivot: flap, control: 'flap', sign: 1 }, { pivot: roll, control: 'z', sign: -s })
    panel(shell, plan, s, height, 0, 0.04, paintwork)
    panel(shell, plan, s, height, 0.963, 1, paintwork)
    for (const t of [0.275, 0.673]) {
      const c = plan.chord * (1 + (plan.tip - 1) * t)
      const x = plan.span * t * s,
        y = height + wingHeight(plan, t),
        z = plan.root + plan.sweep * t + c * plan.hinge!
      box(shell, m.white, x, y - 0.009, z - 0.044, 0.029, 0.006, 0.044, 0.002)
      rod(shell, m.steel, [x, y - 0.013, z - 0.036], [x, y - 0.012, z + 0.012], 0.00086)
      box(shell, m.dark, x, y - 0.005, z + 0.011, 0.002, 0.015, 0.006)
    }
    // Anti-collision tip lens, switch cover and canopy latch.
    ball(shell, s > 0 ? m.starboard : m.port, s * 1.29, 0.16, 0.024, 0.007, 0.003, 0.009)
    box(shell, m.dark, s * 0.041, 0.026, -0.098, 0.003, 0.004, 0.022, 0.001)
    for (let i = 0; i < 4; i++)
      box(shell, m.dark, 0.031 * s, 0.031, -0.319 + 0.006 * i, 0.0012, 0.015, 0.002).rotation.x = -0.4
    const tail = group(root, 0, 0.216, 0.724)
    const stab: WingPlan = {
      span: 0.274,
      root: -0.018,
      chord: 0.115,
      tip: 0.49,
      sweep: 0.049,
      rise: 0.002,
      thickness: 0.088,
      hinge: 0.68,
    }
    const fixed = group(shell, 0, 0.216, 0.724)
    foil(fixed, m.white, stab, s)
    foil(fixed, m.dark, stab, s, 0.68, 0.71, 0.0004)
    foil(fixed, m.accent, stab, s, 0.73, 1, 0.0005)
    const elevator = panel(tail, stab, s, 0, 0.04, 1, m.white)
    surfaces.push({ pivot: elevator, control: 'x', sign: -1 })
  }
  const fin: WingPlan = {
    span: 0.203,
    root: -0.078,
    chord: 0.166,
    tip: 0.48,
    sweep: 0.09,
    rise: 0,
    thickness: 0.081,
    hinge: 0.65,
  }
  const fixed = group(shell, 0, 0.013, 0.733)
  const tail = group(root, 0, 0.013, 0.733)
  fixed.rotation.z = tail.rotation.z = Math.PI / 2
  foil(fixed, m.white, fin, 1)
  foil(fixed, m.accent, fin, 1, 0.58, 1, 0.00035)
  foil(fixed, m.dark, fin, 1, 0.48, 0.53, 0.00045)
  surfaces.push({ pivot: panel(tail, fin, 1, 0, 0.012, 1, m.accent), control: 'y', sign: 1 })
  ball(shell, m.dark, 0, 0.209, 0.753, 0.01, 0.012, 0.05)
  ball(shell, m.rubber, 0, 0.001, 0.742, 0.006, 0.009, 0.033)
  // A single sprung belly wheel. Its lowest point matches physics clearance.
  const r = 0.033,
    y = r - f.clearance
  const moving = group(root)
  const tyre = group(moving, 0, y, 0.009)
  for (const s of [-1, 1]) {
    box(shell, m.white, s * 0.011, -0.043, 0.01, 0.004, 0.029, 0.056, 0.002)
    cylinder(shell, m.steel, s * 0.014, y, 0.009, 0.004, 0.006, 'x')
  }
  ring(tyre, m.rubber, 0, 0, 0, r * 0.728, r * 0.272, 'x')
  cylinder(tyre, m.dark, 0, 0, 0, 0.016, 0.014, 'x')
  wheels.push({ moving, tyre, stowed: new T.Quaternion(), radius: r, speed: 0 })
  batch(tyre)
  batch(shell)
}
