import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import { smooth } from '../sim/math'

// Symmetric eight-sample pattern, in fractions of a render texel. Opposite
// pairs keep the mean centred even when a manoeuvre truncates the sequence.
export const jitterPattern = [
  [-3, -1],
  [3, 1],
  [1, -3],
  [-1, 3],
  [-7, 5],
  [7, -5],
  [5, 7],
  [-5, -7],
] as const

// Reprojection operates before lens distortion. The HUD and culling always
// receive the camera's original projection, including on a failed render.
export class ProjectionHistory {
  readonly matrix = new Matrix4()
  readonly original = new Matrix4()
  private readonly inverse = new Matrix4()
  private readonly previous = new Matrix4()
  private readonly position = new Vector3()
  private readonly orientation = new Quaternion()
  private width = 0
  private height = 0
  private station = ''
  private fov = 0
  private index = 0
  private steady = 0
  weight = 0
  begin(camera: PerspectiveCamera, width: number, height: number, dt: number, station: string) {
    this.original.copy(camera.projectionMatrix)
    this.inverse.copy(camera.projectionMatrixInverse)
    this.matrix.multiplyMatrices(this.previous, camera.matrixWorld).multiply(this.inverse)
    const travelled = camera.position.distanceTo(this.position)
    const arc = camera.quaternion.angleTo(this.orientation)
    const keep =
      dt > 0 &&
      dt <= 0.125 &&
      this.station === station &&
      width === this.width &&
      height === this.height &&
      Math.abs(this.fov - camera.fov) < 0.25 &&
      travelled < dt * 210 + 0.04 &&
      arc < 0.4
    // A rapid attitude change leaves few corresponding pixels. Fade both
    // jitter and history together. No old frame is shown at a camera cut.
    const motion = arc * height * 0.5 * this.original.elements[5]
    const stationary = keep && motion < 0.002 && travelled < 0.00001
    this.steady = stationary ? Math.min(48, this.steady + 1) : 0
    this.weight = keep ? (stationary ? this.steady / (1 + this.steady) : 0.86 * (1 - smooth(4, 52, motion))) : 0
    if (this.weight === 0) this.index = 0
    this.width = width
    this.height = height
    this.fov = camera.fov
    this.station = station
    this.position.copy(camera.position)
    this.orientation.copy(camera.quaternion)
    this.previous.multiplyMatrices(this.original, camera.matrixWorldInverse)
    if (!this.weight) return
    const [x, y] = jitterPattern[this.index]
    this.index = (this.index + 1) % jitterPattern.length
    const radius = 0.82 * (1 - smooth(1, 35, motion))
    camera.projectionMatrix.elements[8] += (x * radius) / (8 * width)
    camera.projectionMatrix.elements[9] += (y * radius) / (8 * height)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }
  restore(camera: PerspectiveCamera) {
    camera.projectionMatrix.copy(this.original)
    camera.projectionMatrixInverse.copy(this.inverse)
  }
}
