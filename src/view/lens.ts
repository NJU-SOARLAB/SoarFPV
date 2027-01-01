import type { PerspectiveCamera } from 'three'
import { clamp, DEG } from '../sim/math'

export type Sensor = 'clean' | 'digital' | 'analog'
export type LensCamera = PerspectiveCamera & { lensAngle?: number }

// The radius is in units of half the physical display diagonal. This keeps
// circles circular at any aspect ratio and gives identical corner coverage.
export function diagonalRadius(x: number, y: number, aspect: number) {
  return Math.hypot(x * aspect, y) / Math.hypot(aspect, 1)
}
export function lensAngle(fov: number, strength: number) {
  const diagonal = clamp(fov * DEG * 0.59, 0.75, 1.26)
  return diagonal * Math.sqrt(clamp(strength / 100))
}
// Equidistant output -> perspective render target. Also used to set overscan
// so horizontal framing at the centre line survives the change of lens.
export function sourceScale(radius: number, angle: number) {
  if (!angle) return 1
  return radius < 1e-7 ? angle / Math.tan(angle) : Math.tan(radius * angle) / (Math.tan(angle) * radius)
}
export function sensorScale(radius: number, angle: number) {
  if (!angle) return 1
  return radius < 1e-7 ? Math.tan(angle) / angle : Math.atan(radius * Math.tan(angle)) / (radius * angle)
}
export function renderFov(horizontal: number, aspect: number, angle: number) {
  const vertical = clamp((2 * Math.atan(Math.tan(horizontal * 0.5 * DEG) / Math.max(1.18, aspect))) / DEG, 39, 99)
  const widthScale = sourceScale(diagonalRadius(1, 0, aspect), angle)
  return (2 * Math.atan(Math.tan(vertical * 0.5 * DEG) / widthScale)) / DEG
}
export function sensorPoint<P extends { x: number; y: number }>(point: P, cam: LensCamera) {
  if (cam.lensAngle) {
    const s = sensorScale(diagonalRadius(point.x, point.y, cam.aspect), cam.lensAngle)
    point.x *= s
    point.y *= s
  }
  return point
}
