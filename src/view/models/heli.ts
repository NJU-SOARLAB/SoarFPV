import * as T from 'three'
import type { Heli } from '../../sim/fleet'
import { bodyWrap } from './livery'
import {
  ball,
  batch,
  box,
  cable,
  cylinder,
  foil,
  group,
  hull,
  ring,
  rod,
  rotor,
  type Palette,
  type Spin,
} from './parts'

export function helicopter(f: Heli, main: T.Group, m: Palette, spins: Spin[]) {
  const l = f.length,
    large = f.id === 'zen700'
  const base = group(main)
  base.scale.setScalar(l)
  const g = group(base)
  const aerobatic = !!f.aerobatic
  hull(
    g,
    bodyWrap(f, m.accent.color.getStyle()),
    aerobatic
      ? [
          [-0.329, 0.003, 0.008, -0.052],
          [-0.291, 0.044, 0.044, -0.035],
          [-0.222, 0.073, 0.094, -0.004],
          [-0.14, 0.082, 0.116, 0.005],
          [-0.068, 0.075, 0.115, 0.011],
          [0.012, 0.06, 0.073, 0.007],
          [0.078, 0.051, 0.046, 0.015],
          [0.188, 0.021, 0.034, 0.017],
          [0.281, 0.006, 0.009, 0.016],
        ]
      : [
          [-0.304, 0.004, 0.006, -0.017],
          [-0.282, 0.044, 0.053, -0.016],
          [-0.211, 0.071, 0.087, 0.005],
          [-0.127, 0.08, 0.103, 0.021],
          [-0.062, 0.074, 0.105, 0.026],
          [0.021, 0.066, 0.086, 0.006],
          [0.135, 0.038, 0.04, 0.008],
          [0.23, 0.003, 0.003, 0.017],
        ],
  )
  hull(
    g,
    m.canopy,
    aerobatic
      ? [
          [-0.299, 0.009, 0.012, -0.014],
          [-0.252, 0.05, 0.045, 0.017],
          [-0.17, 0.068, 0.064, 0.056],
          [-0.096, 0.055, 0.05, 0.081],
          [-0.046, 0.002, 0.003, 0.116],
        ]
      : [
          [-0.296, 0.007, 0.009, -0.007],
          [-0.26, 0.049, 0.05, 0.018],
          [-0.191, 0.07, 0.064, 0.04],
          [-0.1, 0.069, 0.058, 0.079],
          [-0.065, 0.047, 0.021, 0.109],
          [-0.043, 0.002, 0.002, 0.114],
        ],
  )
  box(g, m.carbon, 0.002, -0.043, 0.035, 0.092, 0.09, 0.139, 0.01)
  for (const s of [-1, 1]) {
    // Rubber canopy grommets, quarter-turn locks and servo housings.
    for (const z of [-0.147, -0.086]) {
      cylinder(g, m.rubber, s * 0.077, 0.002, z, 0.007, 0.006, 'x')
      cylinder(g, m.steel, s * 0.081, 0.002, z, 0.004, 0.003, 'x', 0.004, 8)
    }
    box(g, m.rubber, s * 0.048, -0.036, 0.095, 0.019, 0.031, 0.052, 0.002)
    box(g, m.accent, s * 0.058, -0.035, 0.1, 0.002, 0.018, 0.034)
    cylinder(g, m.steel, s * 0.059, -0.028, 0.082, 0.006, 0.007, 'x')
    rod(g, m.steel, [s * 0.061, -0.029, 0.08], [s * 0.034, 0.091, 0.026], 0.0016)
    cable(
      g,
      s === 1 ? m.red : m.dark,
      0.0024,
      [s * 0.044, -0.078, 0.104],
      [s * 0.06, -0.084, 0.079],
      [s * 0.054, -0.079, 0.028],
      [s * 0.066, -0.045, -0.029],
    )
    for (const z of [-0.08, -0.056, -0.032]) {
      box(g, m.dark, s * 0.068, -0.014, z, 0.01, 0.017, 0.007, 0.002).rotation.x = -0.38
    }
    rod(g, m.steel, [s * 0.04, -0.052, 0.081], [s * 0.018, -0.002, 0.422], 0.003)
    box(g, m.carbon, s * 0.046, -0.061, 0.048, 0.008, 0.077, 0.12, 0.003)
    for (let j = 0; j < 5; j++) cylinder(g, m.steel, s * 0.052, -0.065, 0.01 + j * 0.022, 0.006, 0.006, 'x')
    const y = 0.007 - f.clearance / l
    for (const z of [-0.106, 0.06]) rod(g, m.white, [s * 0.033, -0.053, z], [s * 0.089, y, z + 0.022], 0.007)
    cable(
      g,
      m.dark,
      0.006,
      [s * 0.09, y + 0.04, -0.212],
      [s * 0.09, y + 0.006, -0.17],
      [s * 0.09, y, -0.09],
      [s * 0.09, y, 0.129],
    )
    for (const z of [-0.139, 0.116]) box(g, m.accent, s * 0.09, y, z, 0.018, 0.018, 0.02, 0.004)
  }
  if (aerobatic) {
    // Wide composite boom, overslung pulley cover, shaped aerodynamic skids.
    hull(
      g,
      m.carbon,
      [
        [0.07, 0.044, 0.043, 0.012],
        [0.17, 0.035, 0.042, 0.017],
        [0.32, 0.025, 0.034, 0.019],
        [0.55, 0.017, 0.023, 0.021],
        [0.658, 0.014, 0.017, 0.023],
      ],
      0.61,
    )
    for (const side of [-1, 1]) {
      rod(g, m.accent, [side * 0.035, 0.038, 0.143], [side * 0.015, 0.031, 0.615], 0.004)
      rod(g, m.white, [side * 0.032, -0.004, 0.172], [side * 0.018, 0.012, 0.602], 0.0015)
      for (const z of [-0.106, 0.06]) {
        const leg = box(g, m.carbon, side * 0.062, -0.105, z + 0.009, 0.012, 0.117, 0.027, 0.004)
        leg.rotation.z = side * 0.52
      }
      for (let i = 0; i < 6; i++) {
        const port = box(g, m.dark, side * 0.079, -0.03, -0.178 + i * 0.012, 0.004, 0.042, 0.006, 0.001)
        port.rotation.x = 0.48
      }
      for (const z of [0.238, 0.499, 0.614]) {
        const w = 0.037 - 0.033 * z
        box(g, m.accent, side * w, 0.025, z, 0.005, 0.029, 0.017, 0.002).rotation.x = 0.38
      }
    }
    cylinder(g, m.gold, 0, 0.08, -0.047, 0.036, 0.057, 'y', 0.04)
    for (let i = 0; i < 18; i++) {
      const a = (i * Math.PI) / 9
      box(g, m.dark, 0.039 * Math.cos(a), 0.096, -0.047 + 0.039 * Math.sin(a), 0.003, 0.034, 0.003)
    }
  } else cylinder(g, m.carbon, 0, 0.019, 0.369, 0.021, 0.59, 'z', 0.012)
  if (!aerobatic) for (const z of [0.21, 0.38, 0.574, 0.632]) cylinder(g, m.accent, 0, 0.019, z, 0.021, 0.019, 'z')
  // Torsion tube clamps, bellcrank and pushrod on the tail drive.
  for (const z of [0.18, 0.284, 0.395, 0.506, 0.592]) {
    const radius = 0.024 - (z - 0.18) * 0.019
    cylinder(g, m.dark, 0, 0.019, z, radius, 0.008, 'z', radius, 22)
    box(g, m.steel, 0.002, -0.005, z, 0.016, 0.017, 0.009, 0.002)
  }
  rod(g, m.steel, [0, -0.013, 0.12], [0, -0.013, 0.658], 0.0015)
  box(g, m.dark, 0, 0.021, 0.66, 0.033, 0.033, 0.039, 0.006)
  cylinder(g, m.gold, 0, 0.023, 0.656, 0.011, 0.052, 'x')
  const fin = group(g, 0, 0.02, 0.613)
  fin.rotation.z = Math.PI / 2
  for (const s of [-1, 1]) {
    foil(
      fin,
      m.accent,
      { root: -0.021, span: s > 0 ? 0.108 : 0.145, chord: 0.077, tip: 0.37, sweep: 0.08, rise: 0, thickness: 0.1 },
      s,
    )
    foil(
      g,
      m.carbon,
      { root: 0.485, span: 0.107, chord: 0.054, tip: 0.7, sweep: 0.034, rise: 0.026, thickness: 0.13 },
      s,
    )
  }
  cylinder(g, m.steel, 0, 0.119, 0, 0.007, 0.159)
  for (const [y, r] of [
    [0.084, 0.048],
    [0.105, 0.034],
    [0.143, 0.035],
    [0.18, 0.02],
  ]) {
    cylinder(g, m.dark, 0, y, 0, r, 0.012)
    ring(g, m.steel, 0, y + 0.005, 0, r, 0.002)
  }
  for (const s of [-1, 1]) {
    rod(g, m.steel, [s * 0.044, 0.067, 0.021], [s * 0.022, 0.147, 0.013], 0.0025)
    rod(g, m.steel, [s * 0.034, 0.14, -0.009], [s * 0.058, 0.199, -0.011], 0.002)
  }
  for (let j = 0; j < 3; j++) {
    const a = (j * Math.PI * 2) / 3 + 0.41,
      x = Math.cos(a),
      z = Math.sin(a)
    rod(g, m.gold, [0.043 * x, 0.095, 0.043 * z], [0.037 * x, 0.144, 0.037 * z], 0.0016, 8)
    for (const y of [0.095, 0.144])
      ball(g, m.rubber, (y < 0.1 ? 0.043 : 0.037) * x, y, (y < 0.1 ? 0.043 : 0.037) * z, 0.004, 0.004, 0.004)
  }
  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI) / 18
    box(g, m.steel, 0.047 * Math.cos(a), 0.084, 0.047 * Math.sin(a), 0.006, 0.011, 0.004).rotation.y = -a
  }
  const head = group(base, 0, 0.198, 0)
  const mainRotor = rotor(
    head,
    large || aerobatic ? m.white : m.carbon,
    (f.span * 0.5) / l,
    2,
    aerobatic ? 0.047 : 0.042,
    1,
    1,
    0,
  )
  for (const s of [-1, 1]) {
    box(mainRotor.hub, m.steel, s * 0.033, 0, 0, 0.07, 0.016, 0.021, 0.004)
    cylinder(mainRotor.hub, m.dark, s * 0.061, 0, 0, 0.007, 0.021)
    cylinder(mainRotor.hub, m.gold, s * 0.061, 0.011, 0, 0.0049, 0.003, 'y', 0.0049, 6)
    box(mainRotor.hub, m.dark, s * 0.047, 0, -s * 0.015, 0.023, 0.011, 0.021, 0.003)
    rod(mainRotor.hub, m.steel, [s * 0.047, 0, -s * 0.023], [s * 0.029, -0.051, -s * 0.016], 0.0019)
    const grip = mainRotor.pitchGrips![s > 0 ? 0 : 1]
    box(grip, m.dark, (f.span * 0.418) / l, 0, 0.012, 0.009, 0.0065, 0.036)
    box(grip, m.accent, (f.span * 0.445) / l, 0, 0.012, 0.058, 0.006, 0.033)
  }
  for (const grip of mainRotor.pitchGrips!) batch(grip)
  const tail = group(base, 0.021, 0.024, 0.662)
  tail.rotation.z = -Math.PI / 2
  cylinder(g, m.steel, 0, 0.024, 0.662, 0.012, 0.06, 'x')
  ball(g, m.port, -0.035, 0.024, 0.662, 0.01, 0.01, 0.01)
  spins.push(mainRotor, rotor(tail, m.accent, 0.089, 2, 0.017, -1, 4.7))
  batch(g)
}
