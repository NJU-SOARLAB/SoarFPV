import type { Wing } from './fleet'

// Main-wing geometry is shared by the aerodynamic airframe, moving surfaces
// and swept contacts. Dimensions measured from the centre of mass in metres.
export function planform(f: Wing) {
  const l = f.length,
    r = f.span / 2
  if (f.sailplane)
    return {
      height: 0.034,
      span: r,
      chord: (2 * f.area) / (f.span * (1 + f.tip)),
      tip: f.tip,
      root: -0.077,
      sweep: 0.071,
      rise: 0.049,
      bend: { station: 0.54, rise: 0.079 },
      thickness: 0.098,
      camber: 0.022,
      hinge: 0.74,
    }
  if (f.tiltrotor)
    return {
      height: 0.022,
      span: r,
      root: -0.05,
      chord: 0.206,
      tip: 0.11 / 0.206,
      sweep: 0.041,
      rise: 0.004,
      thickness: 0.102,
      camber: 0.022,
      hinge: 0.75,
    }
  const trainer = f.id === 'trainer',
    sport = f.id === 'pattern',
    prop = f.engine === 'prop',
    jet = f.engine === 'jet'
  return {
    height: trainer ? 0.152 * l : sport ? -0.018 * l : 0,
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
}
export function wingHeight(p: { rise: number; bend?: { station: number; rise: number } }, u: number) {
  return p.rise * u + (p.bend ? (p.bend.rise * Math.max(0, u - p.bend.station)) / (1 - p.bend.station) : 0)
}
