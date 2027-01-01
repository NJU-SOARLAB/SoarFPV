import { BufferGeometry, Float32BufferAttribute } from 'three'
import type { Prop } from '../world/objects'
import type { Site } from '../world/site'

// The red antifouling paint on mesh-cargo ends at 0.18 of its height.
// Keep the original highest point and extend only the visual bounds down
// to the keel. The smaller ships already sit slightly deeper in the water.
export function cargoPlacement(p: Prop, water: number) {
  const top = p.y + 0.5 * p.h
  const h = Math.max(p.h, (top - water) / (1 - 0.185))
  const stern = Math.floor(1000 * p.seed) % 2 ? -1 : 1
  return { y: top - h, h, stern }
}

// Horizontal sections through the rendered 42,100-triangle cargo hull.
// Stations are bow to stern, followed by half-beam at drafts 0.185 and
// 0.20. The last two values correct for the asymmetric stern sections.
// The bulb and screws are below both cuts.
const stations = [
  [0.051, 0, 0],
  [0.053, 0.009, 0.015],
  [0.06, 0.024, 0.034],
  [0.09, 0.093, 0.103],
  [0.13, 0.172, 0.185],
  [0.2, 0.29, 0.304],
  [0.26, 0.386, 0.4],
  [0.29, 0.429, 0.44],
  [0.32, 0.457, 0.464],
  [0.34, 0.468, 0.472],
  [0.36, 0.473, 0.473],
  [0.81, 0.473, 0.473],
  [0.86, 0.465, 0.469],
  [0.9, 0.444, 0.455],
  [0.93, 0.415, 0.433],
  [0.95, 0.386, 0.411],
  [0.97, 0.333, 0.375],
  [0.98, 0.294, 0.346, 0.005, 0.001],
  [0.985, 0.271, 0.33, 0.008, 0.004],
  [0.99, 0.246, 0.307, 0.013, 0.012],
  [0.993, 0.229, 0.29, 0.017, 0.013],
  [0.995, 0.21, 0.27, 0.016, 0.014],
  [0.997, 0.176, 0.247, 0.011, 0.014],
  [0.998, 0.138, 0.215, 0.004, 0.017],
  [0.999, 0.054, 0.148, -0.013, 0.023],
  [0.9997, 0, 0],
]

export function cargoHull(p: Prop, water: number) {
  const { y, h, stern } = cargoPlacement(p, water)
  const draft = Math.min(1, Math.max(0, ((water - y) / h - 0.185) / 0.015))
  const sides = [-1, 1].map((side) => {
    const points = stations.map(([u, a, b, da = 0, db = 0]) => ({
      x: (u - 0.5) * p.d,
      y: ((a + side * da) * (1 - draft) + (b + side * db) * draft) * p.w,
    }))
    return points.slice(1).map(({ x, y }, i) => {
      const a = points[i]
      const dx = x - a.x
      const dy = y - a.y
      return { a, dx, dy, inv: 1 / (dx * dx + dy * dy) }
    })
  })
  function distance(x: number, z: number) {
    const along = stern * (z - p.z)
    const across = Math.abs(x - p.x)
    const segments = sides[stern * (p.x - x) < 0 ? 0 : 1]
    let dist2 = Infinity
    let inside = false
    for (const { a, dx, dy, inv } of segments) {
      const u = along - a.x
      const v = across - a.y
      const t = Math.max(0, Math.min(1, (u * dx + v * dy) * inv))
      dist2 = Math.min(dist2, (u - t * dx) ** 2 + (v - t * dy) ** 2)
      if (u >= 0 && u <= dx && v * dx < u * dy) inside = true
    }
    return (inside ? -1 : 1) * Math.sqrt(dist2)
  }
  return { p, h, stern, distance }
}

// A single indexed sea surface. Refine only a narrow strip beside an
// actual ship. Bake its signed distance and nearest vessel into vertices
// once, so fragments need neither a fleet search nor an extra texture.
export function moorings(site: Pick<Site, 'props' | 'water' | 'height'>) {
  const { water } = site
  if (water === undefined) return
  const hulls = site.props
    .filter((p) => {
      if (p.kind !== 'ship') return false
      // Some offshore placements are buried by the island terrain.
      for (let i = -4; i <= 4; i++)
        for (let j = -1; j <= 1; j++)
          if (site.height(p.x + j * p.w * 0.45, p.z + i * p.d * 0.12) < water) return true
      return false
    })
    .map((p) => cargoHull(p, water))
  if (!hulls.length) return
  const { p, h } = hulls[0]
  const n = 8192
  const pitch = 10000 / n
  const positions: number[] = []
  const anchors: number[] = []
  const distances: number[] = []
  const indices: number[] = []
  const corners = new Map<number, number>()
  const leaves: number[] = []
  const key = (x: number, z: number) => x * (n + 1) + z
  const world = (i: number) => (i - n / 2) * pitch
  function nearest(x: number, z: number) {
    let distance = Infinity
    let ship = hulls[0]
    for (const hull of hulls) {
      if (
        Math.max(Math.abs(x - hull.p.x) - hull.p.w / 2, Math.abs(z - hull.p.z) - hull.p.d / 2) >
        Math.max(distance, 0)
      )
        continue
      const d = hull.distance(x, z)
      if (d < distance) {
        distance = d
        ship = hull
      }
    }
    return { distance, ship }
  }
  function vertex(i: number, j: number) {
    const k = key(i, j)
    let index = corners.get(k)
    if (index !== undefined) return index
    const x = world(i)
    const z = world(j)
    const { distance, ship } = nearest(x, z)
    index = positions.length / 3
    positions.push(x, -z, 0)
    anchors.push(ship.p.x, ship.p.z, ship.stern)
    distances.push(distance)
    corners.set(k, index)
    return index
  }
  function visit(i: number, j: number, size: number) {
    const half = size / 2
    if (size > 1) {
      const { distance } = nearest(world(i + half), world(j + half))
      const gap = Math.abs(distance) - Math.SQRT2 * half * pitch
      const step = gap < 1.3 ? 1 : gap < 4.2 ? 2 : gap < 10 ? 4 : gap < p.w * 1.7 ? 16 : n
      if (size > step) {
        visit(i, j, half)
        visit(i + half, j, half)
        visit(i, j + half, half)
        visit(i + half, j + half, half)
        return
      }
    }
    leaves.push(i, j, size)
    vertex(i, j)
    vertex(i, j + size)
    vertex(i + size, j + size)
    vertex(i + size, j)
  }
  visit(0, 0, n)
  // Stitch every change of resolution, including the animated fringe.
  // A shared edge must have the exact same vertices on both sides.
  const rim: number[] = []
  function edge(i: number, j: number, dx: number, dz: number) {
    const x = i + dx / 2
    const z = j + dz / 2
    if (Math.abs(dx + dz) > 1 && corners.has(key(x, z))) {
      edge(i, j, dx / 2, dz / 2)
      edge(x, z, dx / 2, dz / 2)
    } else rim.push(vertex(i, j))
  }
  for (let i = 0; i < leaves.length; i += 3) {
    const x = leaves[i]
    const z = leaves[i + 1]
    const size = leaves[i + 2]
    rim.length = 0
    edge(x, z, 0, size)
    edge(x, z + size, size, 0)
    edge(x + size, z + size, 0, -size)
    edge(x + size, z, -size, 0)
    if (rim.length === 4) indices.push(rim[0], rim[1], rim[2], rim[0], rim[2], rim[3])
    else {
      const center = vertex(x + size / 2, z + size / 2)
      for (let k = 0; k < rim.length; k++) indices.push(center, rim[k], rim[(k + 1) % rim.length])
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('cargoAnchor', new Float32BufferAttribute(anchors, 3))
  geometry.setAttribute('cargoDistance', new Float32BufferAttribute(distances, 1))
  geometry.setIndex(indices)
  return { geometry, beam: p.w, length: p.d, height: h }
}
