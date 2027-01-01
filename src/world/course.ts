import { freestyleLine } from './lines'
import { Vector3 } from 'three'
import type { CourseGate, Vec } from '../sim/arena'
import type { Frame } from '../sim/fleet'
import { clamp } from '../sim/math'
import type { Locale } from './terrain'

type Post = { x: number; z: number; top: number; bottom: number; radius: number }
export const gateTube = (r: number) => Math.min(0.33, r * 0.055)
export type Gate = CourseGate & { center: Vector3; axis: Vector3; posts: Post[] }
export function gate(x: number, y: number, z: number, dx: number, dz: number, radius: number): Gate {
  const center = new Vector3(x, y, z)
  const axis = new Vector3(dx, 0, dz).normalize()
  return { center, axis, p: center.toArray(), forward: axis.toArray(), radius, posts: [] }
}

export function course(place: Locale, frame: Frame, height: (x: number, z: number) => number): Gate[] {
  const wing = frame.kind === 'wing'
  let points: Vec[]
  let radius: number
  if (place.indoor) {
    const low = place.id === 'garage'
    points = [
      [0, 1.8, 13],
      [0, 2.3, -5],
      [1, 1.7, -20],
      [9, 3.4, -26],
      [15, 4, -16],
      [13, 2.5, 2],
      [11, 1.7, 19],
      [2, 2.5, 25],
      [-11, 3.2, 20],
      [-15, 1.9, 7],
      [-12, 5.4, -9],
      [-5, 4.5, -18],
      [-2, 6.2, -6],
      [0, 6, 11],
      [-4, 4.1, 23],
    ]
    if (low)
      points = [
        [0, 1.9, 17],
        [0, 2, -5],
        [0, 1.65, -27],
        [11, 2.4, -34],
        [19, 2.4, -23],
        [19, 1.8, -4],
        [14, 2.1, 12],
        [17, 2.5, 30],
        [5, 2.4, 35],
        [-12, 1.7, 30],
        [-18, 1.8, 16],
        [-12, 2.3, 3],
        [-17, 1.75, -15],
        [-11, 2.5, -32],
        [-5, 2.4, -22],
        [-6, 1.8, -4],
        [-7, 2.2, 18],
        [-3, 2.2, 26],
      ]
    radius = low ? 1.17 : 1.32
  } else if (place.id === 'meadow') {
    // A left-hand circuit over the grass side. Line up the last two gates
    // with the extended centreline before crossing the threshold.
    const fast = wing && (frame.engine === 'jet' || frame.engine === 'edf')
    const scale = wing ? (fast ? 1.72 : 1) : frame.id === 'atlas7' ? 0.48 : frame.id === 'whoop3' ? 0.13 : 0.25
    radius = wing ? (fast ? 34 : 23) : frame.id === 'atlas7' ? 6 : frame.id === 'whoop3' ? 2.32 : 4
    points = [
      [0, 43, -76],
      [0, 54, -205],
      [-41, 65, -309],
      [-141, 71, -355],
      [-243, 75, -324],
      [-298, 80, -220],
      [-301, 77, -61],
      [-301, 72, 112],
      [-278, 66, 256],
      [-191, 60, 336],
      [-83, 55, 322],
      [-13, 49, 248],
      [0, 44, 160],
      [0, 42, 60],
    ]
    points = points.map(([x, y, z]) => [x * scale, wing ? y * (fast ? 1.28 : 1) : (y * radius) / 30, z * scale])
  } else if (wing) {
    const factor = frame.engine === 'jet' ? 1.35 : frame.engine === 'edf' ? 1.1 : 0.78
    points = [
      [0, 38, -80],
      [0, 62, -275],
      [84, 83, -420],
      [265, 94, -454],
      [402, 100, -318],
      [454, 72, -112],
      [390, 67, 107],
      [295, 78, 286],
      [139, 67, 370],
      [22, 55, 258],
      [0, 43, 95],
    ]
    points = points.map(([x, y, z]) => [x * factor, y, z * factor])
    radius = frame.engine === 'jet' ? 36 : frame.engine === 'edf' ? 29 : 20
    if (frame.engine === 'jet') {
      // Even the bottom of a 72 m hoop clears the roofs on final.
      points[0][1] = 49
      points[points.length - 1][1] = 48
    }
    if (place.id === 'islands') {
      // Cross the cable towers above the 89 m lamps and the gate radius.
      points[2][1] = 134
      points[3][1] = 142
      points[4][1] = 137
    }
    if (place.id === 'docks') {
      points[1][1] = 105
      points[2][1] = 113
      points[8][1] = 122
    }
    if (place.id === 'sierra' || place.id === 'canyon') {
      points = [
        [0, 55, -100],
        [0, 81, -290],
        [30, 108, -531],
        [121, 118, -710],
        [250, 108, -646],
        [260, 90, -443],
        [182, 112, -241],
        [197, 93, -43],
        [223, 91, 193],
        [158, 109, 391],
        [43, 102, 394],
        [0, 74, 218],
        [0, 61, 88],
      ]
      if (place.id === 'sierra') points = points.map(([x, y, z]) => [-0.62 * x, y, z])
      else points[4] = [184, 108, -628]
    }
  } else {
    const long = frame.id === 'atlas7'
    const f = long ? 2.1 : frame.id === 'whoop3' ? 0.58 : 1
    points = [
      [0, 4, -10],
      [0, 5, -57],
      [15, 8, -91],
      [53, 9, -101],
      [79, 7, -71],
      [77, 4, -24],
      [51, 6, 7],
      [76, 11, 44],
      [72, 9, 87],
      [33, 7, 104],
      [-8, 8, 91],
      [-27, 10, 67],
      [-17, 5, 41],
      [0, 4, 22],
    ]
    points =
      freestyleLine(place.id, long, frame.id === 'whoop3') ??
      points.map(([x, y, z]) => [x * f, y * Math.sqrt(f), z * f])
    radius = long ? 5.6 : frame.id === 'whoop3' ? 2.25 : 3.5
  }
  const pts = points.map(([x, agl, z]) => new Vector3(x, agl + Math.max(height(x, z), place.water ?? -Infinity), z))
  return pts.map((v, i) => {
    const a = pts[(i + pts.length - 1) % pts.length],
      b = pts[(i + 1) % pts.length]
    const g = gate(v.x, v.y, v.z, i ? b.x - a.x : 0, i ? b.z - a.z : -1, radius)
    if (!wing && v.y - radius - height(v.x, v.z) < 0.7 * radius) {
      for (const side of [-1, 1]) {
        const x = v.x + 0.6 * side * radius * g.axis.z,
          z = v.z - 0.6 * side * radius * g.axis.x
        const top = v.y - 0.8 * radius,
          bottom = height(x, z)
        if (bottom < top && bottom >= (place.water ?? -Infinity))
          g.posts.push({ x, z, bottom, top, radius: gateTube(radius) * 0.63 })
      }
    }
    return g
  })
}

const delta = new Vector3()
export function passage(g: Gate, a: Vector3, b: Vector3) {
  const before = delta.subVectors(a, g.center).dot(g.axis)
  const after = delta.subVectors(b, g.center).dot(g.axis)
  if (before > 0 || after <= 0) return false
  return delta.lerpVectors(a, b, before / (before - after)).distanceToSquared(g.center) < g.radius ** 2
}
export function touchesGate(g: Gate, a: Vector3, b: Vector3, hull: number) {
  const before = delta.subVectors(a, g.center).dot(g.axis)
  const after = delta.subVectors(b, g.center).dot(g.axis)
  const tube = hull + gateTube(g.radius)
  if (g.posts.length && Math.min(a.y, b.y) < g.center.y - 0.8 * g.radius + hull) {
    const dx = b.x - a.x,
      dz = b.z - a.z
    for (const post of g.posts) {
      const t = clamp(((post.x - a.x) * dx + (post.z - a.z) * dz) / (dx * dx + dz * dz || 1))
      const y = a.y + (b.y - a.y) * t
      if (y - hull > post.top || y + hull < post.bottom) continue
      const r = post.radius * (y < post.bottom + post.radius * 1.38 ? 3.5 : 1) + hull
      if ((post.x - a.x - t * dx) ** 2 + (post.z - a.z - t * dz) ** 2 < r * r) return true
    }
  }
  if (before * after > 0 && Math.min(Math.abs(before), Math.abs(after)) > tube) return false
  const t = before === after ? 0 : clamp(before / (before - after))
  delta.lerpVectors(a, b, t).sub(g.center)
  const along = delta.dot(g.axis)
  const radial = Math.sqrt(Math.max(0, delta.lengthSq() - along * along)) - g.radius
  return radial * radial + along * along < tube * tube
}

export function launchLead(place: Locale, frame: Frame, gate: Gate) {
  return place.indoor ? 5.3 : frame.kind === 'wing' ? frame.cruise * 1.57 : gate.radius * 2.12
}

export function nearLine(x: number, z: number, gates: Gate[], extra: number, top: number) {
  for (let i = 0; i < gates.length; i++) {
    const a = gates[i],
      b = gates[(i + 1) % gates.length]
    if (top < Math.min(a.center.y - a.radius, b.center.y - b.radius)) continue
    const dx = b.center.x - a.center.x,
      dz = b.center.z - a.center.z
    const u = x - a.center.x,
      v = z - a.center.z
    const t = clamp((u * dx + v * dz) / (dx * dx + dz * dz || 1))
    if ((u - dx * t) ** 2 + (v - dz * t) ** 2 < (a.radius + extra) ** 2) return true
  }
  return false
}
