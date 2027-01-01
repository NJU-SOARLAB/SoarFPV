import type { Prop } from './objects'
import type { Locale } from './terrain'

// Shared by the low-detail cards, the GLB placements and the flight solver.
// Widths are full diameters before applying the visible trunk taper.
export function treeProfile(p: Prop, place: Locale) {
  const odd = Math.floor(p.seed * 1000) % 2
  const coast = place.id === 'islands'
  const young = !coast && p.h < 8
  const model = coast ? (odd ? 'coastal' : 'coastal2') : young ? 'sapling' : odd ? 'fir' : 'pine'
  const image = coast ? (odd ? 'island_tree_01' : 'island_tree_02') : model === 'fir' ? 'fir' : 'pine'
  const skirt = coast ? (odd ? 0.18 : 0.269) : young ? 0.164 : odd ? 0.36 : 0.245
  const foot = skirt + 0.077 * (p.seed - 0.5)
  const treeWidth = p.w * (coast ? (odd ? 1.15 : 1.075) : model === 'fir' ? 1.21 : 1.12)
  const crownHeight = p.h * (1 - foot)
  const stemHeight = p.h * foot + crownHeight * 0.36
  const stemWidth = p.w * (coast ? (odd ? 0.12 : 0.151) : young ? 0.036 : odd ? 0.047 : 0.04)
  return { model, image, treeWidth, crownHeight, stemHeight, stemWidth, yaw: p.seed * 6.28 } as const
}

// Offsets fitted to the lower trunk cross sections of the five scans.
// The root and the crown need different anchors for naturally leaning stems.
export const treeRoots: Partial<Record<string, readonly [number, number]>> = {
  fir: [-0.071, 0],
  pine: [-0.01, -0.044],
  sapling: [0.016, -0.064],
  coastal: [-0.022, -0.024],
  coastal2: [-0.022, -0.248],
}
