import type { Vec } from '../sim/arena'
import type { Site } from '../world/site'
import type { Prop } from '../world/objects'
import type { Locale } from '../world/terrain'
import { smooth } from '../sim/math'
import { voxelize, sky, glass, localPeaks } from './irradiance-grid'

/** Linear diffuse irradiance = texture.rgb * irradianceScale. Multiply
 * only the existing indirect term by texture.a. Texel centers lie at
 * (i + .5)/size, so uvw = (worldPosition - min)/span without a Y flip.
 * X is contiguous, then Y, then Z. Use RGBA8, linear filtering and clamp. */
export const irradianceScale = 0.6
type Volume = { size: Vec; min: Vec; span: Vec }
export type IrradianceVolume = Volume & { data: Uint8Array<ArrayBuffer> }
type Light = { x: number; y: number; z: number; rgb: Vec; intensity: number }
export type IrradianceInput = Volume & {
  place: Locale
  props: Prop[]
  heights: Float32Array<ArrayBuffer>
  lights: Light[]
}

function linear(hex: string): Vec {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return [channel(1), channel(3), channel(5)]
}

/** Snapshot the current flight's surviving props and height samples, not
 * the collision grid, terrain closure or renderer. Safe to transfer to a Worker. */
export function irradianceInput(site: Pick<Site, 'place' | 'props' | 'height'>): IrradianceInput {
  const { place } = site
  const garage = place.id === 'garage'
  const pitch = garage ? 0.8 : 0.875
  const size: Vec = place.indoor
    ? [
        Math.ceil((place.half * 2) / pitch),
        Math.ceil(place.ceiling / (garage ? 0.72 : 0.82)),
        Math.ceil((place.depth * 2) / pitch),
      ]
    : [84, 14, 120]
  const span: Vec = place.indoor ? [place.half * 2, place.ceiling, place.depth * 2] : [252, 42, 360]
  const min: Vec = place.indoor
    ? [-place.half, 0, -place.depth]
    : [place.id === 'field' ? -159 : place.id === 'docks' ? -108 : -126, -6, -180]
  const [nx, , nz] = size
  const heights = new Float32Array((nx + 1) * (nz + 1))
  if (!place.indoor)
    for (let z = 0; z <= nz; z++)
      for (let x = 0; x <= nx; x++) {
        heights[x + z * (nx + 1)] = site.height(min[0] + (span[0] * x) / nx, min[2] + (span[2] * z) / nz)
      }
  const props = site.props.filter(
    (p) =>
      p.x + p.w / 2 >= min[0] &&
      p.x - p.w / 2 < min[0] + span[0] &&
      p.z + p.d / 2 >= min[2] &&
      p.z - p.d / 2 < min[2] + span[2] &&
      p.y - p.h / 2 < min[1] + span[1],
  )
  // Match the four finite-range point lights in Stage.
  const lights: Light[] = []
  if (place.indoor)
    for (const x of [-13, 13])
      for (const z of [-19, 13]) {
        lights.push({
          x,
          y: place.ceiling * 0.72,
          z,
          rgb: linear(garage ? (x < 0 ? '#04d9ff' : '#ff337a') : '#ffebc3'),
          intensity: garage ? 137 : 248,
        })
      }
  return { size, span, min, place, props, heights, lights }
}

// All probes start at voxel centers. Precompute DDA crossings once for
// each world direction, including the face normal and metric distance.
function ray(x: number, y: number, z: number, step: Vec, stride: Vec, limit: number) {
  const dx = step[0] / Math.abs(x),
    dy = step[1] / Math.abs(y),
    dz = step[2] / Math.abs(z)
  let tx = dx / 2,
    ty = dy / 2,
    tz = dz / 2,
    index = 0
  const offsets = [],
    faces = [],
    distances = []
  while (Math.min(tx, ty, tz) <= limit) {
    if (tx <= ty && tx <= tz) {
      index += Math.sign(x) * stride[0]
      faces.push(x > 0 ? 0 : 1)
      distances.push(tx)
      tx += dx
    } else if (ty <= tz) {
      index += Math.sign(y) * stride[1]
      faces.push(y > 0 ? 2 : 3)
      distances.push(ty)
      ty += dy
    } else {
      index += Math.sign(z) * stride[2]
      faces.push(z > 0 ? 4 : 5)
      distances.push(tz)
      tz += dz
    }
    offsets.push(index)
  }
  return {
    offsets: Int32Array.from(offsets),
    faces: Uint8Array.from(faces),
    distances: Float32Array.from(distances),
  }
}

export function bakeIrradiance(input: IrradianceInput): IrradianceVolume {
  const { size, min, span, place, lights } = input
  const [nx, ny, nz] = size
  const { w, plane, sx, sy, sz, cells, ground, peak, albedo, emission, ids } = voxelize(input)
  const step: Vec = [sx, sy, sz],
    stride: Vec = [1, w, plane]
  const indoor = place.indoor
  const sunColor = linear(place.sun)
  const norm = Math.hypot(...place.angle)
  const sun = place.angle.map((n) => n / norm) as Vec
  const power = place.id === 'garage' ? 0.45 : place.night ? 0.58 : indoor ? 5.1 : place.id === 'docks' ? 2.78 : 3.35
  const solar = ray(...sun, step, stride, Math.hypot(...span)).offsets
  const normals = [-1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1]
  const shifts = [-1, 1, -w, w, -plane, plane]
  const cache = new Uint32Array(cells.length)
  const radius = indoor ? 24 : 48
  if (!indoor) localPeaks(peak, size, Math.ceil(radius / (3 * sx)), Math.ceil(radius / (3 * sz)))
  const directions = 16
  const rays: ReturnType<typeof ray>[] = []
  // Equal solid angles, antipodal pairs, with a staggered azimuth on
  // adjacent probes to break up streaks from thin beams and lamp strips.
  for (let phase = 0; phase < 2; phase++)
    for (let side = 1; side >= -1; side -= 2)
      for (let i = 0; i < directions; i++) {
        const phi = (i + phase * 0.5) * 2.39996323
        const y = (i + 0.5) / directions,
          r = side * Math.sqrt(1 - y * y)
        rays.push(ray(r * Math.cos(phi), side * y, r * Math.sin(phi), step, stride, radius))
      }

  function sunVisible(start: number) {
    for (let i = 0; i < solar.length; i++) {
      const material = cells[start + solar[i]]
      if (material) return material === sky || material === glass
    }
    return false
  }

  // Evaluate and cache one diffuse reflection on the first surface hit.
  // Test the segment from just outside this face to each contributing
  // light. No sun or point-light term is applied directly to the receiver.
  function shade(hit: number, face: number, material: number) {
    const old = cache[hit]
    if (old >>> 24 === face + 1) return old
    const color = albedo[material]
    const X = normals[3 * face],
      Y = normals[3 * face + 1],
      Z = normals[3 * face + 2]
    const start = hit + shifts[face]
    const ambient = (place.night ? 0.15 : indoor ? 0.24 : 0.37) * (1 + 0.45 * Y)
    let red = ambient,
      green = ambient,
      blue = ambient
    const cosine = X * sun[0] + Y * sun[1] + Z * sun[2]
    if (cosine > 0 && sunVisible(start)) {
      const flux = power * cosine
      red += sunColor[0] * flux
      green += sunColor[1] * flux
      blue += sunColor[2] * flux
    }
    if (lights.length) {
      const x = start % w,
        y = Math.floor((start % plane) / w),
        z = Math.floor(start / plane)
      const px = min[0] + (x - 0.5) * sx,
        py = min[1] + (y - 0.5) * sy,
        pz = min[2] + (z - 0.5) * sz
      for (const light of lights) {
        const a = light.x - px,
          b = light.y - py,
          c = light.z - pz
        const dot = a * X + b * Y + c * Z
        const d2 = a * a + b * b + c * c
        if (dot <= 0 || d2 >= 22 * 22) continue
        const steps = Math.ceil(1.15 * Math.max(Math.abs(a / sx), Math.abs(b / sy), Math.abs(c / sz)))
        const u = a / (sx * steps),
          v = b / (sy * steps),
          t = c / (sz * steps)
        let blocked = false
        let ix = x + 0.5,
          iy = y + 0.5,
          iz = z + 0.5
        for (let k = 1; k < steps; k++) {
          ix += u
          iy += v
          iz += t
          if (cells[(ix | 0) + (iy | 0) * w + (iz | 0) * plane]) {
            blocked = true
            break
          }
        }
        if (blocked) continue
        const cutoff = 1 - (d2 / (22 * 22)) ** 2
        const flux = Math.min(10, (0.68 * light.intensity * dot * cutoff * cutoff) / Math.max(1, d2 ** 1.375))
        red += light.rgb[0] * flux
        green += light.rgb[1] * flux
        blue += light.rgb[2] * flux
      }
    }
    red = color[0] * (red + emission[material])
    green = color[1] * (green + emission[material])
    blue = color[2] * (blue + emission[material])
    if (place.night && material === ids.office && Y === 0) {
      red += 0.13
      green += 0.095
      blue += 0.072
    }
    return (cache[hit] =
      ((face + 1) << 24) |
      (Math.min(255, Math.round(red * 48)) << 16) |
      (Math.min(255, Math.round(green * 48)) << 8) |
      Math.min(255, Math.round(blue * 48)))
  }

  const n = nx * ny * nz
  const data = new Uint8Array(n * 4),
    raw = new Float32Array(n * 4)
  const exposure = (0.46 * 255) / (irradianceScale * 2 * directions * 48)
  // Clamp-to-edge sampling should give a neutral result outside the outdoor
  // volume. Leave its fully faded outer ring untraced.
  const border = indoor ? 0 : 1
  if (border) for (let i = 3; i < data.length; i += 4) data[i] = 255
  for (let k = border; k < nz - border; k++)
    for (let j = border; j < ny - border; j++)
      for (let i = border; i < nx - border; i++) {
        const index = 4 * (i + nx * (j + ny * k))
        const start = 3 * i + 2 + w * (3 * j + 2) + plane * (3 * k + 2)
        if (cells[start]) continue
        // Above all nearby geometry, the upper hemisphere is clear. Downward
        // rays are ordered by slope. Skip those too shallow to reach any face.
        const clearance = indoor ? 0 : 3 * j + 2 - peak[i + nx * k]
        let R = 0,
          G = 0,
          B = 0,
          vis = clearance > 0 ? directions : 0
        const first = clearance > 0 ? directions + Math.floor(((clearance - 0.5) * sy * directions) / radius) : 0
        const phase = ((i + j + k) & 1) * 2 * directions
        for (let a = first; a < 2 * directions; a++) {
          const { offsets, distances, faces } = rays[phase + a]
          let b = 0
          for (; b < offsets.length; b++) if (cells[start + offsets[b]]) break
          const code = b === offsets.length ? sky : cells[start + offsets[b]]
          if (code === sky) {
            if (a < directions) vis += indoor ? 0.68 : 1
            continue
          }
          const dist = distances[b]
          if (code === glass) {
            if (a < directions) vis += 0.97
            R += 38
            G += 51
            B += 66
            continue
          }
          if (a < directions) vis += indoor ? (0.78 * dist) / (dist + 3) : (0.57 * dist) / (dist + 8)
          const reflected = shade(start + offsets[b], faces[b], code)
          const weight = 1 / (1 + (2 * dist * dist) / (radius * radius))
          R += weight * ((reflected >> 16) & 255)
          G += weight * ((reflected >> 8) & 255)
          B += weight * (reflected & 255)
        }
        raw[index] = R * exposure
        raw[index + 1] = G * exposure
        raw[index + 2] = B * exposure
        raw[index + 3] = 255 * (0.59 + (0.41 * vis) / directions)
      }

  // Filter across empty space only. The fine voxels between adjacent probes
  // stop the filter crossing a thin wall. Extend air probes down through the
  // terrain so that interpolation at y = ground does not meet black texels.
  const offsets = [-4, 4, -nx * 4, nx * 4, -nx * ny * 4, nx * ny * 4]
  for (let k = border; k < nz - border; k++)
    for (let i = border; i < nx - border; i++) {
      const x = 3 * i + 2,
        z = 3 * k + 2
      let R = 0,
        G = 0,
        B = 0,
        A = 0
      for (let j = ny - 1 - border; j >= border; j--) {
        const y = 3 * j + 2,
          start = x + y * w + z * plane
        const index = 4 * (i + nx * (j + k * ny))
        if (!cells[start]) {
          R = raw[index] * 5
          G = raw[index + 1] * 5
          B = raw[index + 2] * 5
          A = raw[index + 3] * 5
          let weight = 5
          for (let a = 0; a < 6; a++) {
            const stride = shifts[a],
              at = index + offsets[a]
            if (cells[start + stride] || cells[start + 2 * stride] || !raw[at + 3]) continue
            R += raw[at]
            G += raw[at + 1]
            B += raw[at + 2]
            A += raw[at + 3]
            weight++
          }
          R /= weight
          G /= weight
          B /= weight
          A /= weight
        } else if (y > ground[z * w + x] || A === 0) {
          // Pick one conservative neighbor for solid probes. Never average
          // the bright and dark sides of a wall into the same border texel.
          let lowest = Infinity
          R = G = B = 0
          A = 156
          for (let a = 0; a < 6; a++) {
            if (
              (a === 0 && !i) ||
              (a === 1 && i === nx - 1) ||
              (a === 2 && !j) ||
              (a === 3 && j === ny - 1) ||
              (a === 4 && !k) ||
              (a === 5 && k === nz - 1)
            )
              continue
            const at = index + offsets[a],
              energy = raw[at] + raw[at + 1] + raw[at + 2]
            if (raw[at + 3] && energy < lowest) {
              lowest = energy
              R = raw[at] * 0.83
              G = raw[at + 1] * 0.83
              B = raw[at + 2] * 0.83
              A = Math.max(151, raw[at + 3] * 0.92)
            }
          }
        }
        const fade = indoor ? 1 : smooth(0, 5, Math.min(i, k, nx - 1 - i, nz - 1 - k)) * smooth(0, 3, ny - 1 - j)
        data[index] = Math.min(255, Math.round(R * fade))
        data[index + 1] = Math.min(255, Math.round(G * fade))
        data[index + 2] = Math.min(255, Math.round(B * fade))
        data[index + 3] = Math.round(255 + (A - 255) * fade)
      }
    }
  return { data, min, span, size }
}
