import { Matrix4, type PerspectiveCamera } from 'three'

/**
 * Remember each eye's last rendered rotation and optics independently.
 * For a delayed frame, project a ray from this eye through that camera.
 * Translation is deliberately excluded: a direction has w=0, and the
 * headset has no reliable depth for newly revealed surfaces.
 */
export class RotationHistory {
  private source = new Matrix4()
  private result = new Matrix4()
  update(eye: PerspectiveCamera, redraw: boolean) {
    if (redraw) {
      this.source.copy(eye.matrixWorldInverse).setPosition(0, 0, 0).premultiply(eye.projectionMatrix)
      return this.result.identity()
    }
    return this.result
      .copy(eye.matrixWorld)
      .setPosition(0, 0, 0)
      .multiply(eye.projectionMatrixInverse)
      .premultiply(this.source)
  }
}
