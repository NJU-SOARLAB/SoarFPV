import {
  ArrayCamera,
  Matrix4,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  Vector3,
  Vector4,
  WebGPUCoordinateSystem,
} from 'three'

/** x, y, width, height in pixels of the side-by-side WebGPU render target. */
export type XRViewport = readonly [number, number, number, number]
export type EyePair = { pose: XRViewerPose; left: XRView; right: XRView }

function viewportValid(v: XRViewport) {
  return v[0] >= 0 && v[1] >= 0 && v[2] > 0 && v[3] > 0 && v.every(Number.isInteger)
}

function rigid(m: Float32Array, scratch: Matrix4) {
  return (
    m.length === 16 &&
    m[15] === 1 &&
    m.every(Number.isFinite) &&
    Math.abs(scratch.fromArray(m).determinant() - 1) < 1e-4
  )
}

function usable(view: XRView, scratch: Matrix4) {
  const m = view.projectionMatrix
  return (
    rigid(view.transform.matrix, scratch) &&
    m.length === 16 &&
    m.every(Number.isFinite) &&
    m[0] > 0 &&
    m[5] > 0 &&
    m[10] <= -1 &&
    m[11] === -1 &&
    m[14] < 0 &&
    m[15] === 0 &&
    scratch.fromArray(m).determinant() !== 0
  )
}

/** Maps WebXR reference-space poses to a moving observer. One rig per session. */
export class XRRig {
  readonly left = Object.assign(new PerspectiveCamera(), { viewport: new Vector4() })
  readonly right = Object.assign(new PerspectiveCamera(), { viewport: new Vector4() })
  readonly camera = new ArrayCamera([this.left, this.right])
  readonly center = new PerspectiveCamera()
  /** Physical viewer origin in world space. Local -Z points forward. */
  readonly head = new Object3D()

  private pending = true
  private readonly origin = new Vector3()
  private readonly inverseRest = new Quaternion()
  private readonly tracked = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly anchor = new Vector3()
  private readonly toWorld = new Quaternion()
  private readonly scale = new Vector3()
  private readonly matrix = new Matrix4()
  private readonly inverseHead = new Matrix4()
  private readonly corners = Array.from({ length: 16 }, () => new Vector3())

  constructor() {
    // Match FlightRenderer before its first _updateCamera call. Changing
    // either flag at render time rebuilds symmetric projections for both eyes.
    for (const c of [this.camera, this.center, this.left, this.right]) {
      c.coordinateSystem = WebGPUCoordinateSystem
      Object.assign(c, { _reversedDepth: true })
      c.updateProjectionMatrix()
    }
  }

  /** Capture a new neutral seat and forward orientation on the next stereo frame. */
  recenter() {
    this.pending = true
  }

  /** Check physical tracking without moving the rig or consuming a recenter. */
  inspect(pose: XRViewerPose | null): EyePair | null {
    if (!pose || !rigid(pose.transform.matrix, this.matrix)) return null
    let left: XRView | undefined, right: XRView | undefined
    for (const view of pose.views) {
      if (view.eye === 'left') left ??= view
      if (view.eye === 'right') right ??= view
    }
    if (!left || !right || !usable(left, this.matrix) || !usable(right, this.matrix)) return null
    // Symmetric lenses are valid. The origins must still be separated
    // along the viewer's right axis, including when the head rolls over.
    const h = pose.transform.matrix,
      l = left.transform.matrix,
      r = right.transform.matrix
    const baseline = h[0] * (r[12] - l[12]) + h[1] * (r[13] - l[13]) + h[2] * (r[14] - l[14])
    return baseline > 1e-6 ? { pose, left, right } : null
  }

  update(
    base: PerspectiveCamera,
    pose: XRViewerPose | null,
    leftViewport: XRViewport,
    rightViewport: XRViewport,
    maxTranslation = 0.35,
  ) {
    const pair = this.inspect(pose)
    return !!pair && this.place(base, pair, leftViewport, rightViewport, maxTranslation)
  }

  /** Anchor a validated pair to the observer after this frame's flight step. */
  place(
    base: PerspectiveCamera,
    { pose, left, right }: EyePair,
    leftViewport: XRViewport,
    rightViewport: XRViewport,
    maxTranslation: number,
  ) {
    if (
      !viewportValid(leftViewport) ||
      !viewportValid(rightViewport) ||
      !Number.isFinite(maxTranslation) ||
      maxTranslation < 0
    )
      return false

    this.matrix.fromArray(pose.transform.matrix)
    this.tracked.setFromMatrixPosition(this.matrix)
    this.rotation.setFromRotationMatrix(this.matrix).normalize()
    if (this.pending) {
      this.origin.copy(this.tracked)
      this.inverseRest.copy(this.rotation).invert()
      this.pending = false
    }

    // Observer.follow has already placed the FPV mount, chase boom or
    // ground observer. Use only that world pose, never its mono lens.
    base.matrixWorld.decompose(this.anchor, this.toWorld, this.scale)
    this.toWorld.multiply(this.inverseRest).normalize()
    this.head.position
      .copy(this.tracked)
      .sub(this.origin)
      .clampLength(0, maxTranslation)
      .applyQuaternion(this.toWorld)
      .add(this.anchor)
    this.head.quaternion.multiplyQuaternions(this.toWorld, this.rotation).normalize()
    this.head.updateMatrixWorld()
    this.eye(this.left, left, leftViewport, base)
    this.eye(this.right, right, rightViewport, base)
    this.combine(base)
    return true
  }

  private eye(camera: typeof this.left, view: XRView, viewport: XRViewport, base: PerspectiveCamera) {
    // Clamp only viewer displacement. Each eye's origin and cant stay
    // physically coupled to the head even with translation locked to zero.
    this.matrix.fromArray(view.transform.matrix)
    camera.position
      .setFromMatrixPosition(this.matrix)
      .sub(this.tracked)
      .applyQuaternion(this.toWorld)
      .add(this.head.position)
    camera.quaternion.setFromRotationMatrix(this.matrix).premultiply(this.toWorld).normalize()
    camera.layers.mask = base.layers.mask
    camera.viewport.fromArray(viewport)
    camera.updateMatrixWorld()

    // https://www.w3.org/TR/webxr/#xrviewgeometry-interface
    // z_gpu = (w_gl - z_gl)/2. Keep x, y and w intact, including optical
    // offsets and any shear in the supplied column-major projection.
    const p = camera.projectionMatrix.fromArray(view.projectionMatrix).elements
    for (let i = 2; i < 16; i += 4) p[i] = 0.5 * (p[i + 1] - p[i])
    camera.near = p[14] / (1 + p[10])
    // A zero far-plane normal would invalidate Three's CPU frustum.
    if (p[10] === 0) {
      p[10] = camera.near / (base.far - camera.near)
      p[14] = camera.near * (1 + p[10])
    }
    camera.far = p[14] / p[10]
    camera.fov = (2 * Math.atan(1 / p[5]) * 180) / Math.PI
    camera.aspect = p[5] / p[0]
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }

  // Fit all 16 near/far corners in head-local space. Pull the culling
  // origin back by about half the IPD so that the very close inner corners
  // don't unnecessarily widen the entire scene's visibility cone.
  private combine(base: PerspectiveCamera) {
    const { center, head, camera } = this
    this.inverseHead.copy(head.matrixWorld).invert()
    // In the visibility compute pass both the plane and the sphere center
    // are float32 world coordinates. Leave several ulps for cancellation
    // at the near plane when the flight is kilometers from the origin.
    const guard = 5e-7 * (head.position.length() + 1)
    let back = 0,
      index = 0
    for (const eye of camera.cameras) {
      back = Math.max(back, eye.position.distanceTo(head.position))
      this.matrix.multiplyMatrices(this.inverseHead, eye.matrixWorld).multiply(eye.projectionMatrixInverse)
      for (let i = 0; i < 8; i++) {
        const point = this.corners[index++]
          .set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : 0)
          .applyMatrix4(this.matrix)
        back = Math.max(back, point.z + guard + 0.001)
      }
    }
    let width = 0,
      height = 0,
      near = Infinity,
      far = 0
    for (const p of this.corners) {
      const distance = back - p.z
      width = Math.max(width, (Math.abs(p.x) + guard) / (distance - guard))
      height = Math.max(height, (Math.abs(p.y) + guard) / (distance - guard))
      near = Math.min(near, distance - guard)
      far = Math.max(far, distance + guard)
    }
    center.position.set(0, 0, back).applyQuaternion(head.quaternion).add(head.position)
    center.quaternion.copy(head.quaternion)
    center.layers.mask = base.layers.mask
    center.aspect = width / height
    center.fov = (2 * Math.atan(height * 1.0001) * 180) / Math.PI
    center.near = near * 0.9999
    center.far = far * 1.0001
    center.updateProjectionMatrix()
    center.updateMatrixWorld()
    // Object3D.copy clones animations and userData on every call.
    camera.position.copy(center.position)
    camera.quaternion.copy(center.quaternion)
    camera.layers.mask = center.layers.mask
    camera.aspect = center.aspect
    camera.fov = center.fov
    camera.near = center.near
    camera.far = center.far
    camera.projectionMatrix.copy(center.projectionMatrix)
    camera.projectionMatrixInverse.copy(center.projectionMatrixInverse)
    camera.updateMatrixWorld()
  }
}
