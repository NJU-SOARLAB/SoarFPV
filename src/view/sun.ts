import type { LightShadow } from 'three/webgpu'
import { Vector3 } from 'three/webgpu'
import { mix, smoothstep, texture, vec2 } from 'three/tsl'

// Orient the reference grid in the light plane. Moving by less than a
// shadow texel cannot move a stationary feature across the sample pattern.
export class SunGrid {
  private readonly right = new Vector3()
  private readonly up = new Vector3()
  private readonly step: number
  constructor(direction: Vector3, span: number, resolution: number) {
    this.right.set(direction.z, 0, -direction.x)
    if (this.right.lengthSq() === 0) this.right.set(1, 0, 0)
    this.right.normalize()
    this.up.crossVectors(direction, this.right).normalize()
    this.step = span / resolution
  }
  center(eye: Vector3, out: Vector3) {
    const dx = eye.dot(this.right),
      dy = eye.dot(this.up),
      s = this.step
    return out
      .copy(eye)
      .addScaledVector(this.right, Math.round(dx / s) * s - dx)
      .addScaledVector(this.up, Math.round(dy / s) * s - dy)
  }
}

// Fixed, rotated five-tap PCF with hardware bilinear depth comparison.
// Outside the local light cone the terrain retains baked directional and
// canopy occlusion. Fade in both depth and extent to avoid a moving seam.
export const outdoorShadow: NonNullable<LightShadow['filterNode']> = ({ depthTexture, shadowCoord: uv, shadow }) => {
  const d = shadow.radius / shadow.mapSize.x
  const sample = (a: number, b: number) => texture(depthTexture, uv.xy.add(vec2(a * d, b * d))).compare(uv.z)
  const result = sample(0, 0)
    .mul(0.28)
    .add(sample(0.94, 0.41).add(sample(-0.94, -0.41)).add(sample(0.41, -0.94)).add(sample(-0.41, 0.94)).mul(0.18))
  const radial = uv.xy.sub(0.5).length()
  const depth = uv.z.sub(0.5).abs()
  const edge = smoothstep(0.32, 0.495, radial).max(smoothstep(0.35, 0.496, depth))
  return mix(result, 1, edge)
}
