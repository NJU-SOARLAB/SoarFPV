import { sensorPoint } from './lens'
import type { PerspectiveCamera, Vector3 } from 'three'
import { DEG } from '../sim/math'

export type TrackState = 'still' | 'behind' | 'edge' | 'visible'
export type TrackMode = 'ground' | 'air' | 'off'

// Project a direction at infinity (w = 0). The camera's location and the
// near/far planes must have no effect, even in reversed depth mode.
// Compute the forward component before projection to avoid a mirrored
// marker when a quad is backing up. The result is in display NDC, +Y up.
export function flightPathRay(v: Vector3, camera: PerspectiveCamera, out: Vector3, wind?: Vector3): TrackState {
  const x = v.x - (wind?.x ?? 0),
    y = v.y - (wind?.y ?? 0),
    z = v.z - (wind?.z ?? 0)
  const speed = Math.hypot(x, y, z)
  if (!Number.isFinite(speed) || speed < 0.6) {
    out.set(0, 0, 0)
    return 'still'
  }
  // The columns of matrixWorld are the camera's right, up and back axes.
  const m = camera.matrixWorld.elements,
    p = camera.projectionMatrix.elements
  const right = m[0] * x + m[1] * y + m[2] * z
  const up = m[4] * x + m[5] * y + m[6] * z
  const forward = -(m[8] * x + m[9] * y + m[10] * z)
  if (forward <= 0) {
    out.set(right / speed, up / speed, forward / speed)
    return 'behind'
  }
  // Preserve the edge direction even when speed is almost exactly lateral.
  const scale = 1 / Math.max(forward, 1e-7 * speed)
  out.set(p[0] * right * scale - p[8], p[5] * up * scale - p[9], forward / speed)
  sensorPoint(out, camera)
  return Math.abs(out.x) > 0.966 || Math.abs(out.y) > 0.942 ? 'edge' : 'visible'
}

export function projectTrack(velocity: Vector3, camera: PerspectiveCamera, point: Vector3) {
  return flightPathRay(velocity, camera, point) === 'visible'
}

export function toBodyHorizontal(dx: number, dz: number, heading: number) {
  const c = Math.cos(heading),
    s = Math.sin(heading)
  return { right: dx * c + dz * s, forward: dx * s - dz * c }
}
// Canvas Y points down. A positive bank lowers the right wing and therefore
// raises the apparent horizon on the right side of the pilot's display.
export function ladder(roll: number, pitch: number, fov: number, height: number) {
  const focal = (0.5 * height) / Math.tan(fov * 0.5 * DEG)
  const at = (angle: number) => {
    const error = pitch - angle * DEG
    if (Math.abs(error) > fov * 0.47 * DEG) return undefined
    return focal * Math.tan(error)
  }
  return { rotation: -roll, at }
}
