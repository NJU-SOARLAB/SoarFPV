import { bridgeZ } from './stays'
import type { Frame } from '../sim/fleet'
import type { Vector3 } from 'three'
import { random } from '../sim/math'
import { relief, type Locale } from './terrain'
import { launchLead, nearLine, type Gate } from './course'

export type ObjectKind =
  | 'crate'
  | 'container'
  | 'column'
  | 'car'
  | 'rack'
  | 'beam'
  | 'barrier'
  | 'factory'
  | 'tank'
  | 'pipe'
  | 'crane'
  | 'tower'
  | 'hangar'
  | 'windsock'
  | 'turbine'
  | 'house'
  | 'tree'
  | 'boulder'
  | 'beacon'
  | 'ship'
  | 'bridge'
  | 'pier'
  | 'office'
  | 'lamp'
  | 'gantry'
  | 'cactus'
  | 'antenna'
  | 'fire'
  | 'van'
  | 'forklift'
  | 'tug'
  | 'cabinet'
  | 'radar'
  | 'utility'
  | 'dolly'
  | 'barrel'
  | 'cart'
  | 'hydrant'
  | 'pendant'
  | 'bench'
export type Prop = {
  kind: ObjectKind
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  seed: number
}
export type Solid = { x: number; y: number; z: number; w: number; h: number; d: number }

// Surveyed alternatives in the two open channels east of the airport.
// Reserve the original usable berths first so a replacement cannot take
// a later ship's place. The search never consumes the scenery RNG.
function islandBerths(
  slots: Prop[],
  place: Locale,
  height: (x: number, z: number) => number,
  gates: Gate[],
  frame: Frame,
  bridge: number,
) {
  const alternatives = [
    [309, -191],
    [355, -68],
    [541, -38],
    [594, -182],
    [676, -41],
    [687, -176],
    [750, -14],
    [764, -137],
    [838, -66],
    [834, -206],
  ]
  const { w, h, d, y } = slots[0]
  const margin = 0.5 * Math.hypot(w, d) + 1
  const top = frame.kind === 'wing' ? y + h / 2 + Math.max(1, frame.span * 0.55) : Infinity
  const reserved: Prop[] = []
  function clear(x: number, z: number) {
    if (Math.abs(z - bridge) < d / 2 + 20 || nearLine(x, z, gates, margin, top)) return false
    for (const g of gates) {
      if (top < g.center.y - g.radius) continue
      const lead = launchLead(place, frame, g)
      if (Math.hypot(x - g.center.x + g.axis.x * lead, z - g.center.z + g.axis.z * lead) < margin + g.radius)
        return false
    }
    for (const p of reserved) {
      const dx = Math.max(0, Math.abs(x - p.x) - w)
      const dz = Math.max(0, Math.abs(z - p.z) - d)
      if (dx * dx + dz * dz < 50 ** 2) return false
    }
    // The entire 16 x 68 m collision box encloses the narrower waterline.
    // Require four metres of water below the keel and a four-metre apron.
    for (let i = -w / 2 - 4; i <= w / 2 + 4; i += 2)
      for (let j = -d / 2 - 4; j <= d / 2 + 4; j += 2) if (height(x + i, z + j) > y - h / 2 - 4) return false
    return true
  }
  for (const p of slots) if (clear(p.x, p.z)) reserved.push(p)
  return slots.flatMap((p) => {
    if (reserved.includes(p)) return [p]
    const distance = ([x, z]: number[]) => (p.x - x) ** 2 + (p.z - z) ** 2
    const berth = alternatives
      .slice()
      .sort((a, b) => distance(a) - distance(b))
      .find(([x, z]) => clear(x, z))
    if (!berth) return []
    const replacement = { ...p, x: berth[0], z: berth[1] }
    reserved.push(replacement)
    return [replacement]
  })
}

export function objects(place: Locale, height: (x: number, z: number) => number, gates: Gate[], frame: Frame) {
  const props: Prop[] = []
  const solids: Solid[] = []
  const rng = random(812391 + place.id.length)
  const add = (
    kind: ObjectKind,
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    base = height(x, z),
    avoid = false,
  ) => {
    if (avoid) {
      const margin = Math.hypot(w, d) * 0.5 + 1
      // The fixed-wing course is elevated. Keep low buildings and equipment
      // below its lower envelope, including clearance for the wings.
      const top =
        frame.kind === 'wing'
          ? base + h + Math.max(1, frame.span * 0.55) + (kind === 'turbine' ? w / 2 : 0)
          : Infinity
      if (nearLine(x, z, gates, margin, top)) return
      // A restart is tangent to the gate, even on the inside of sharp turns.
      for (const g of gates) {
        if (top < g.center.y - g.radius) continue
        const lead = launchLead(place, frame, g)
        if (
          (x - g.center.x + g.axis.x * lead) ** 2 + (z - g.center.z + g.axis.z * lead) ** 2 <
          (margin + 0.85 * g.radius) ** 2
        )
          return
      }
    }
    const obj = { kind, x, y: base + h / 2, z, w, h, d, seed: rng() }
    props.push(obj)
    const extra: (s: Solid) => void = (s) => {
      solids.push(s)
    }
    if (kind === 'tree' || kind === 'cactus') extra({ ...obj, w: w * 0.56, d: d * 0.56 })
    else if (kind === 'turbine') {
      extra({ ...obj, w: w * 0.085, d: d * 0.085 })
      extra({ ...obj, y: base + h, w, h: w, d: 2, z: z - 2 })
    } else if (kind === 'crane') {
      extra({ ...obj, w: 3, d: 3 })
      extra({ ...obj, y: base + h, w, h: 1.5, d: 2 })
    } else if (kind === 'hangar') {
      // Open towards the runway, with two solid ends and a roof.
      for (const side of [-1, 1]) extra({ ...obj, d: 0.36, z: z + side * d * 0.5 })
      extra({ ...obj, w: 0.36, x: x + Math.sign(x) * w * 0.5 })
      extra({ ...obj, h: 1.1, y: base + h - 0.5 })
    } else if (kind === 'gantry') {
      for (const side of [-1, 1]) extra({ ...obj, w: 0.25, x: x + side * w * 0.5 })
      extra({ ...obj, h: 0.32, y: base + h })
    } else extra(obj)
  }

  if (place.indoor) {
    if (place.id === 'hangar') {
      add('forklift', 4.65, 16.8, 1.33, 2.19, 3.29, 0)
      add('forklift', -5.7, -25, 1.33, 2.19, 3.29, 0)
      add('cart', -11, 24.6, 1.61, 1.38, 1.1, 0, true)
      add('cart', 10.9, -25, 1.61, 1.38, 1.1, 0, true)
      for (const side of [-1, 1])
        for (let i = -3; i <= 3; i++) add('pendant', side * 13.5, i * 9, 0.64, 1.57, 0.64, 9.2)
      add('utility', -5.2, 15, 1.4, 1.47, 2.27, 0)
      add('cabinet', -5.9, 29, 1.27, 1.43, 0.74, 0)
      add('dolly', 4.75, 25, 0.63, 1.28, 0.62, 0)
      for (const x of [-1, 1])
        for (let i = 0; i < 5; i++) {
          add('barrel', x * (4.3 + i * 0.78), 30, 0.61, 0.93, 0.61, 0)
          add('cabinet', x * (5.32 + i * 1.51), -32.3, 1.27, 1.43, 0.74, 0)
        }
      for (let i = -3; i <= 3; i++) {
        for (const side of [-1, 1]) {
          add('column', side * 19.8, i * 10, 0.57, 12.9, 0.6)
          add('rack', side * 18.7, i * 9.5, 2.3, 5 + rng() * 2, 6.1, 0, true)
        }
      }
      for (const x of [-8, 8])
        for (const z of [-12, 0, 12]) {
          add('column', x, z, 0.52, 10.3, 0.52)
        }
      for (const z of [-12, 0, 12]) add('beam', 0, z, 41, 1.1, 0.62, 10.3)
      for (const [x, z, n] of [
        [-5, 6, 1],
        [6, 6, 2],
        [6, -14, 1],
        [-13, -25, 2],
        [5, 25, 1],
        [-6, -29, 2],
        [13, 12, 1],
      ]) {
        for (let j = 0; j < n; j++) add('container', x, z, 2.48, 2.58, 6.06, j * 2.58, true)
      }
      for (const x of [-15.4, 15.4]) add('bench', x, 33.53, 2.5, 2.12, 0.9, 0, true)
      for (let i = 0; i < 153; i++) {
        const x = (rng() - 0.5) * 39,
          z = (rng() - 0.5) * 66
        if (
          Math.abs(x) < 2.5 ||
          props.some((o) => Math.abs(o.x - x) < 1.1 + o.w * 0.5 && Math.abs(o.z - z) < 1.1 + o.d * 0.5 && o.h < 7)
        )
          continue
        add('crate', x, z, 1 + rng() * 0.65, 0.9 + rng() * 2.1, 1.22, 0, true)
      }
    } else {
      for (const x of [-22, -15, -9, -3, 4, 10, 16, 23])
        for (let z = -36; z < 40; z += 9) {
          add('column', x, z, 0.82, 4.6, 0.82, 0, true)
          if (rng() > 0.28) add('car', x, z + 3.5, 1.85, 1.51, 4.35, 0, true)
        }
      for (const x of [-24, 24, -10, 10])
        for (let z = -35; z <= 35; z += 5) {
          if (rng() < 0.6) add('car', x, z, 1.92, 1.64, 4.44, 0, true)
        }
      for (let i = 0; i < 24; i++) add('barrier', rng() * 44 - 22, rng() * 74 - 37, 2.4, 0.78, 0.57, 0, true)
    }
    return { props, solids }
  }

  // Flight line and apron, common to the outdoor maps.
  for (const side of [-1, 1]) {
    add('windsock', side * 14, side * 122, 0.24, 4.6, 0.24)
    for (let i = 0; i < 3; i++) add('hangar', side * 20, -70 + i * 35, 11, 6.4, 23, 0, true)
  }
  add('tower', -19, -116, 7.6, 18, 7.6, 0, true)
  add('fire', -13.5, 73, 3, 3.88, 8.75, 0, true)
  add('van', 13.8, 55, 2.02, 2.15, 4.79, 0, true)
  add('tug', -11.7, -87, 2, 1.73, 5.23, 0, true)
  add('utility', 11.7, 101, 1.5, 1.72, 2.75, 0, true)
  add('forklift', -11.61, 3, 1.38, 2.35, 3.41, 0, true)
  add('radar', -21, 141, 8, 12, 13, 0, true)
  for (let i = 0; i < 18; i++) add('crate', -14 - rng() * 6, 13 + rng() * 22, 1.4, 1.15 + rng(), 1.4, 0, true)

  for (const sign of [-1, 1]) {
    for (const z of [-83, 12, 33]) add('hydrant', sign * 22.8, z, 0.42, 0.95, 0.44, 0, true)
  }
  // Leave the central passage of each open shed flyable. Furniture and
  // service vehicles have their own collision boxes in the physics world.
  for (const hall of props.filter((o) => o.kind === 'hangar')) {
    const dir = Math.sign(hall.x),
      z = hall.z
    const x = 23.91 * dir
    add('bench', x, z - 7.2, 0.91, 2.1, 2.56, 0, true)
    add('cabinet', 20.86 * dir, z + 9.28, 1.31, 1.48, 0.76, 0, true)
    add('crate', 17.35 * dir, z + 9.43, 1.43, 1.16, 1.33, 0, true)
    if (z === -35) add('utility', 20.76 * dir, z - 6.4, 1.69, 1.63, 2.75, 0, true)
    if (z === -70 || (dir === 1 && z === 0)) add('van', 18.65 * dir, z + 5.3, 2.14, 2.26, 4.88, 0, true)
    for (const side of [-1, 1]) add('barrel', x, z + 8.5 + side * 0.53, 0.75, 0.94, 0.75, 0, true)
  }
  if (place.id === 'docks') {
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 20; col++) {
        if (rng() > 0.69) continue
        const x = 39 + row * 9,
          z = col * 14 - 135
        for (let j = 0; j < 1 + rng() * 4; j++) add('container', x, z, 2.48, 2.59, 12, j * 2.59, true)
      }
    }
    for (let i = 0; i < 8; i++) {
      add('crane', -50, -279 + i * 75, 69, 43 + rng() * 21, 45, 0)
      add('tank', 157 + 27 * (i % 2), -87 + 41 * (i >> 1), 21, 20 + rng() * 9, 21, 0, true)
      add('factory', 246, -275 + i * 75, 53, 16 + rng() * 24, 49, 0, true)
    }
    for (const z of [-170, 100]) add('ship', -113, z, 32, 17, 170, -4, true)
    for (let i = 0; i < 22; i++) add('pipe', 163 + i * 5, -180, 3, 39 + rng() * 22, 3, 0, true)
  }
  const bridge = bridgeZ(place)
  if (bridge !== undefined) {
    const z = bridge
    for (let i = -8; i <= 8; i++) {
      add('pier', i * 56, z, 7, 39, 16, -9)
      add('bridge', i * 56, z, 56, 3, 15, 30)
    }
    for (const x of [-168, 168]) for (const dz of [-8, 8]) add('pier', x, z + dz, 6, 95, 4, -6)
    if (place.id === 'islands') {
      for (let i = 0; i < 24; i++) {
        const x = -381 - 103 * (i % 4),
          z = -590 + 183 * (i >> 2)
        add('turbine', x, z, 76, 84, 76, Math.max(-6, height(x, z) - 1))
      }
      add('beacon', -62, -145, 6, 29, 6, Math.max(-6, height(-62, -145)))
      // Retain the original three samples per slot, including its heading.
      const keel = place.water! - 2
      const ships = Array.from({ length: 6 }, (): Prop => ({
        kind: 'ship',
        x: 300 + rng() * 550,
        y: keel + 5,
        z: rng() * 450 - 215,
        w: 16,
        h: 10,
        d: 68,
        seed: rng(),
      }))
      for (const ship of islandBerths(ships, place, height, gates, frame, bridge)) {
        props.push(ship)
        solids.push(ship)
      }
    }
  }
  if (place.id === 'metro' || place.id === 'docks') {
    for (let i = -13; i <= 13; i++)
      for (let j = -13; j <= 13; j++) {
        const x = i * 58,
          z = j * 61
        if (place.id === 'docks' && (x < 470 || Math.abs(z) > 700)) continue
        if (Math.abs(x) < 30 || rng() < 0.18 || (Math.abs(x) < 120 && Math.abs(z) < 154)) continue
        add(
          'office',
          x,
          z,
          19 + rng() * 21,
          22 + Math.pow(rng(), 1.4) * 231,
          22 + rng() * 17,
          place.id === 'docks' ? -12 : 0,
          true,
        )
      }
    if (place.id === 'metro') {
      for (let i = -9; i <= 9; i++) {
        add('bridge', i * 42, -264, 42, 1.6, 13, 13)
        add('pier', i * 42, -264, 3.2, 13, 9)
        for (const x of [-33, 33]) add('lamp', x, i * 17, 0.24, 7, 0.24)
      }
      for (const x of [125, -145]) add('antenna', x, 0, 6, 128, 6)
      for (let i = -13; i <= 13; i++)
        for (let j = -13; j <= 13; j++)
          for (const side of [-1, 1]) {
            const x = i * 58 + 29 + side * 3.15,
              z = j * 61 + side * rng() * 16
            if (rng() < 0.39 && !(Math.abs(x) < 32 && Math.abs(z) < 174)) add('car', x, z, 1.79, 1.47, 4.23, 0, true)
          }
      // Reserve a short terminal district around the airport. Fill the
      // lower blocks with shops and courtyards rather than more towers.
      const built = new Set(props.filter((o) => o.kind === 'office').map((o) => o.x + ',' + o.z))
      for (let i = -11; i <= 11; i++)
        for (let j = -11; j <= 11; j++) {
          const x = i * 58,
            z = j * 61
          if (i === 0 || Math.abs(z + 264) < 29 || (j === 0 && Math.abs(i) === 2)) continue
          const vacant = !built.has(x + ',' + z)
          const close = Math.abs(i) < 4 && Math.abs(j) < 6
          if (vacant && (close || rng() > 0.31)) {
            const w = 17 + rng() * 12,
              d = 16 + rng() * 14
            add('office', x, z, w, 6.8 + rng() ** 1.39 * 22, d, 0, true)
          }
          if (!close && Math.abs(i) + Math.abs(j) > 10) continue
          for (const side of [-1, 1]) {
            for (const at of [-16, 0, 16]) {
              const px = x + side * 20.55
              if (rng() < 0.38) continue
              add('tree', px, z + at, 3.1, 4.3 + rng() * 2.96, 3.1, 0, true)
            }
            if (vacant && Math.abs(i) < 6) {
              const px = x + side * 16.61
              add('van', px, z + side * 8, 2.01, 2.05, 4.72, 0, true)
              if (rng() < 0.64) add('utility', px, z + side * 2, 1.56, 1.61, 2.93, 0, true)
              add('hydrant', x + side * 20.13, z - 7.36, 0.41, 0.93, 0.4, 0, true)
            }
          }
        }
    }
  }
  if (place.id === 'field') {
    for (let j = 0; j < 6; j++)
      for (let i = 0; i < 8; i++) {
        if (rng() > 0.2) add('house', -112 - i * 22, 53 - j * 26, 11 + rng() * 4, 6 + rng() * 4, 13, undefined, true)
      }
    for (const house of props.filter((o) => o.kind === 'house')) {
      const { x, z } = house
      const side = house.seed > 0.5 ? -1 : 1
      if (house.seed > 0.29) add('car', x + side * 7.51, z + 3.2, 1.83, 1.54, 4.12, undefined, true)
      for (let j = -1; j <= 1; j += 2) {
        const tx = x - side * 7.45,
          tz = z + j * 7.84
        add('tree', tx, tz, 2.8, 5.1 + rng() * 4.8, 2.8, undefined, true)
      }
      if (house.seed > 0.49) add('lamp', x + side * 7.24, z - 9.55, 0.23, 4.4, 0.24, undefined, true)
    }
    for (let i = 0; i < 10; i++) {
      const x = 318 + i * 78,
        z = -210 + Math.sin(i * 0.9) * 80
      add('turbine', x, z, 51, 65, 51, height(x, z) - 3, true)
    }
  }
  if (place.id !== 'docks' && place.id !== 'metro') {
    const desert = place.id === 'canyon'
    const island = place.id === 'islands'
    const attempts = desert ? 5800 : island ? 16000 : place.dem ? 22500 : 27100
    for (let i = 0; i < attempts; i++) {
      const a = rng() * Math.PI * 2,
        r = 35 + Math.pow(rng(), 1.27) * 1830
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r
      if (
        (Math.abs(x) < 30 && Math.abs(z) < 200) ||
        (x < -95 && x > -285 && Math.abs(z) < 120 && place.id === 'field')
      )
        continue
      // Broad patches of canopy with meadows between them. Keep the open
      // approach, runway shoulders and the margins of all gates clear.
      if (!desert && r > 105 && relief(x / 192 + 36.1, z / 192, 3) < 0.275 + rng() * 0.27) continue
      const h = height(x, z)
      if (h < (place.water ?? -Infinity) + 1.4) continue
      const slope = Math.hypot(height(x + 1.5, z) - height(x - 1.5, z), height(x, z + 1.5) - height(x, z - 1.5)) / 3
      if (slope > 1.15 || h > 570) continue
      const stone = slope > 0.63 || h > 410 || rng() < (desert ? 0.95 : 0.096)
      const size = stone
        ? 0.77 + rng() ** 2 * 5.52
        : desert
          ? 1.15 + rng() * 2.3
          : island
            ? 3 + rng() * 7.3
            : 5.6 + rng() * 16
      const w = stone ? size * (1.13 + rng() * 0.73) : island ? size * 0.91 : size * 0.45
      const d = stone ? size * (0.98 + rng() * 0.56) : w
      // Sample the steepest side of the footprint, then embed the base.
      // Reject ridges with insufficient material to support the footprint.
      let depth = 0.35 + slope * 0.53
      if (stone) {
        const r = 0.28 * size
        const drop = h - Math.min(height(x + r, z), height(x - r, z), height(x, z + r), height(x, z - r))
        if (drop > size * 0.74) continue
        depth = size * Math.min(0.69, 0.275 + Math.max(slope * 0.28, (drop / size) * 0.67))
      }
      add(stone ? 'boulder' : desert ? 'cactus' : 'tree', x, z, w, size, d, h - depth, true)
    }
    // The valley floor carries contiguous stands of tall conifers. A
    // staggered, jittered grid keeps the trunks separated within each grove.
    if (place.id === 'sierra') {
      for (let i = -75; i <= 75; i++)
        for (let j = -185; j <= 185; j++) {
          const x = (i + 0.61 * rng() + 0.46 * (j & 1)) * 9.7,
            z = (j + 0.67 * rng()) * 10.5
          if (Math.abs(x) < 37 && Math.abs(z) < 227) continue
          const h = height(x, z)
          if (
            h > 338 ||
            Math.abs(height(x + 4, z) - height(x - 4, z)) > 4.4 ||
            Math.abs(height(x, z + 4) - height(x, z - 4)) > 4.1
          )
            continue
          const grove = relief(x / 241 + 28.69, z / 175 - 56.8, 3)
          const edge = Math.max(0, (Math.abs(z) - 1340) / 660, (Math.abs(x) - 488) / 260)
          if (grove < 0.198 + 0.37 * rng() || rng() < 0.11 + edge * edge) continue
          const size = 11.8 + grove * 13.12 + rng() * 10
          const w = size * (0.427 + 0.139 * rng())
          add('tree', x, z, w, size, w, h - 1.58, true)
        }
    }
  }
  return { props, solids }
}

// Broad phase buckets also cover long structures crossing several cells.
export class Grid {
  private buckets = new Map<number, Solid[]>()
  constructor(
    solids: Solid[],
    readonly cell: number,
  ) {
    for (const o of solids) {
      for (let x = Math.floor((o.x - o.w / 2) / cell); x <= Math.floor((o.x + o.w / 2) / cell); x++)
        for (let z = Math.floor((o.z - o.d / 2) / cell); z <= Math.floor((o.z + o.d / 2) / cell); z++) {
          const k = x * 65536 + z
          const list = this.buckets.get(k)
          if (list) list.push(o)
          else this.buckets.set(k, [o])
        }
    }
  }
  test(a: Vector3, b: Vector3, r: number) {
    for (
      let x = Math.floor((Math.min(a.x, b.x) - r) / this.cell);
      x <= Math.floor((Math.max(a.x, b.x) + r) / this.cell);
      x++
    ) {
      for (
        let z = Math.floor((Math.min(a.z, b.z) - r) / this.cell);
        z <= Math.floor((Math.max(a.z, b.z) + r) / this.cell);
        z++
      ) {
        const list = this.buckets.get(x * 65536 + z)
        if (list) for (const o of list) if (intersects(o, a, b, r)) return true
      }
    }
    return false
  }
}

function intersects(o: Solid, a: Vector3, b: Vector3, r: number) {
  let near = 0,
    far = 1
  for (const dim of ['x', 'y', 'z'] as const) {
    const extent = (dim === 'x' ? o.w : dim === 'y' ? o.h : o.d) * 0.5 + r
    const offset = o[dim] - a[dim],
      delta = b[dim] - a[dim]
    if (Math.abs(delta) < 1e-8) {
      if (Math.abs(offset) > extent) return false
      continue
    }
    const u = (offset - extent) / delta,
      v = (offset + extent) / delta
    near = Math.max(near, Math.min(u, v))
    far = Math.min(far, Math.max(u, v))
    if (near > far) return false
  }
  return true
}
