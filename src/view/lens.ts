import type { PerspectiveCamera } from 'three'
import { clamp, DEG } from '../sim/math'

export type Sensor = 'clean' | 'digital' | 'analog'
export const renderScales = { native: 1, fsr77: 1 / 1.3, fsr67: 1 / 1.5, fsr50: 0.5 } as const
export type Upscale = keyof typeof renderScales
export function reconstruction(mode: unknown): Upscale {
  return typeof mode === 'string' && Object.hasOwn(renderScales, mode) ? (mode as Upscale) : 'native'
}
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
  // Preserve the selected horizontal angle on landscape displays, even
  // for the 135° corner cameras. On phones limit the vertical overscan.
  const half = Math.tan(horizontal * 0.5 * DEG) / Math.max(1.18, aspect)
  const widthScale = sourceScale(diagonalRadius(1, 0, aspect), angle)
  return (2 * Math.atan(half / widthScale)) / DEG
}
export function sensorPoint<P extends { x: number; y: number }>(point: P, cam: LensCamera) {
  if (cam.lensAngle) {
    const s = sensorScale(diagonalRadius(point.x, point.y, cam.aspect), cam.lensAngle)
    point.x *= s
    point.y *= s
  }
  return point
}

// Map display rays back to the rectilinear scene, before sampling any pass.
// Fisheye is radial in physical pixels, not in the rectangular UV domain.
export const lensShader = `
fn lensRay(uv:vec2f,dims:vec2f,angle:f32,analog:f32,clock:f32)->vec3f{
  let centred=uv-vec2f(.5);
  let r=length(centred*dims)*2./length(dims);
  // An unwarped pixel must hit its texel centre exactly. Approximating
  // zero with a tiny angle amplifies small GPU tangent errors into shimmer.
  var sensor=uv;
  if(angle>.0001){
    let radius=max(r,.0001);
    let k=tan(radius*angle)/(radius*tan(angle));
    sensor=vec2f(.5)+centred*k;
  }
  let row=floor(uv.y*min(576.,dims.y));
  let jitter=analog*(sin(row*231.31+clock*19.)*.31+sin(row*.047-clock*6.)*.34);
  return vec3f(sensor+vec2f(jitter/dims.x,0.),r);
}`
