import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { Renderer } from 'three/webgpu'
import { frameById } from '../src/sim/fleet'
import { level } from '../src/sim/flight'
import type { Prefs } from '../src/ui/common'
import { Observer } from '../src/view/camera'
import { XRRig, type XRViewport } from '../src/view/xr/rig'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'

const left: XRViewport = [0, 0, 1184, 1232],
  right: XRViewport = [1184, 0, 1200, 1232]
const near = 0.024,
  far = 8000
const unit = new T.Vector3(1, 1, 1)
const close = (x: number, y: number, eps = 1e-6) => assert.ok(Math.abs(x - y) < eps, x + ' vs ' + y)
function same(a: T.Matrix4, b: T.Matrix4) {
  for (let i = 0; i < 16; i++) close(a.elements[i], b.elements[i])
}
function transform(x: number, y: number, z: number, q = new T.Quaternion()) {
  return new T.Matrix4().compose(new T.Vector3(x, y, z), q, unit)
}
function stereo(head = new T.Matrix4(), ipd = 0.066, cant = 0.08) {
  const rigid = (m: T.Matrix4) => ({ matrix: new Float32Array(m.elements) })
  const views = [1, -1].map((sign) => {
    const eye = sign < 0 ? 'left' : 'right'
    const eyeMatrix = head.clone().multiply(transform((sign * ipd) / 2, 0, 0, level(sign * cant)))
    const shift = sign * 0.14
    const p = new T.Matrix4().makePerspective(
      (-1 + shift) * near,
      (1 + shift) * near,
      1.13 * near,
      -1.02 * near,
      near,
      far,
    )
    p.elements[4] = 0.017 * sign
    return { eye, transform: rigid(eyeMatrix), projectionMatrix: new Float32Array(p.elements) }
  })
  // Reverse the view order intentionally. The runtime identifies each eye.
  return { transform: rigid(head), views } as unknown as XRViewerPose
}

test('XR preserves optical offsets, shear, eye cant and physical IPD through WebGPU camera setup', () => {
  const base = new T.PerspectiveCamera(20, 2, near, far)
  base.position.set(83, 17, -4)
  base.quaternion.copy(level(0.3, -0.14, 0.4))
  base.layers.enable(3)
  base.updateMatrixWorld()
  const rig = new XRRig(),
    pose = stereo(transform(0.8, 1.53, -1.4, level(-0.7, 0.22, -0.25)))
  assert.ok(rig.update(base, pose, left, right))
  same(rig.head.matrixWorld, base.matrixWorld)
  assert.equal(rig.camera.cameras[0], rig.left)
  assert.equal(rig.camera.cameras[1], rig.right)
  assert.deepEqual(rig.left.viewport.toArray(), left)
  assert.deepEqual(rig.right.viewport.toArray(), right)
  close(rig.left.position.distanceTo(rig.right.position), 0.066)
  const setup = Reflect.get(Renderer.prototype, '_updateCamera')
  const renderer = { xr: { enabled: false }, reversedDepthBuffer: true, coordinateSystem: T.WebGPUCoordinateSystem }
  assert.equal(setup.call(renderer, rig.camera, false), rig.camera)
  for (const camera of [rig.left, rig.right, rig.center, rig.camera]) {
    assert.equal(camera.coordinateSystem, T.WebGPUCoordinateSystem)
    assert.equal(camera.reversedDepth, true)
    assert.equal(camera.layers.mask, base.layers.mask)
    same(camera.matrixWorldInverse.clone().multiply(camera.matrixWorld), new T.Matrix4())
    same(camera.projectionMatrixInverse.clone().multiply(camera.projectionMatrix), new T.Matrix4())
  }
  for (const eye of [rig.left, rig.right]) {
    const sign = eye === rig.left ? -1 : 1
    same(eye.matrixWorld, base.matrixWorld.clone().multiply(transform(sign * 0.033, 0, 0, level(sign * 0.08))))
    const input = pose.views[sign === 1 ? 0 : 1].projectionMatrix
    const gl = new T.Matrix4().fromArray(input)
    for (const distance of [near, 0.1, 1.3, 22, 3100, far]) {
      const point = new T.Vector4(distance * 0.25, -distance * 0.1, -distance, 1)
      const a = point.clone().applyMatrix4(gl),
        b = point.applyMatrix4(eye.projectionMatrix)
      close(b.x, a.x)
      close(b.y, a.y)
      close(b.w, a.w)
      close(b.z / b.w, 0.5 * (1 - a.z / a.w), 1e-12)
      if (distance === near) close(b.z / b.w, 1)
      if (distance === far) close(b.z / b.w, 0)
    }
  }
})

test('nearby points have positive left-to-right disparity and head turns follow physical axes', () => {
  const base = new T.PerspectiveCamera(),
    rig = new XRRig()
  const pose = stereo(undefined, 0.062, 0)
  for (const v of pose.views) v.projectionMatrix[8] = 0
  assert.ok(rig.update(base, pose, left, right))
  for (const distance of [0.5, 10, 100]) {
    const point = new T.Vector3(0, 0, -distance)
    close(point.clone().project(rig.left).x, 0.031 / distance)
    close(point.clone().project(rig.right).x, -0.031 / distance)
  }
  for (const sign of [-1, 1]) {
    const turn = level(sign * 0.4, sign * 0.2, sign * 0.25)
    assert.ok(rig.update(base, stereo(transform(0, 0, 0, turn)), left, right))
    const forward = new T.Vector3(0, 0, -1).applyQuaternion(rig.head.quaternion)
    const up = new T.Vector3(0, 1, 0).applyQuaternion(rig.head.quaternion)
    assert.ok(forward.x * sign > 0 && forward.y * sign > 0 && up.x * sign > 0)
  }
})

test('seated translation is absolute and limited independently from IPD, recenter waits for valid tracking', () => {
  const rig = new XRRig(),
    base = new T.PerspectiveCamera()
  const rest = transform(0.35, 1.7, -0.1, level(1, 0.15, -0.08))
  const lean = transform(0.12, -0.03, 0.04, level(-0.56, 0.1, 0.2))
  const pose = stereo(rest.clone().multiply(lean))
  assert.ok(rig.update(base, stereo(rest), left, right))
  for (let i = 0; i < 240; i++) assert.ok(rig.update(base, pose, left, right))
  same(rig.head.matrixWorld, lean)
  for (const limit of [0.08, 0]) {
    assert.ok(rig.update(base, pose, left, right, limit))
    close(rig.head.position.length(), limit)
    close(rig.left.position.distanceTo(rig.right.position), 0.066)
    close(rig.head.quaternion.angleTo(level(-0.56, 0.1, 0.2)), 0)
  }
  rig.recenter()
  const before = rig.head.matrixWorld.clone()
  assert.equal(rig.update(base, null, left, right), false)
  const mono = stereo()
  assert.equal(rig.update(base, { ...mono, views: [mono.views[0]] }, left, right), false)
  mono.views[0].projectionMatrix[0] = NaN
  assert.equal(rig.update(base, mono, left, right), false)
  const broken = stereo()
  broken.views[1].transform.matrix[0] = broken.views[1].transform.matrix[2] = 0
  assert.equal(rig.update(base, broken, left, right), false)
  assert.equal(rig.update(base, stereo(), [0, 0, 0, 0], right), false)
  same(rig.head.matrixWorld, before)
  assert.ok(rig.update(base, pose, left, right))
  same(rig.head.matrixWorld, base.matrixWorld)
})

test('both eyes fit inside the shared CPU and float32 visibility planes, including asymmetric near corners', () => {
  const base = new T.PerspectiveCamera(54, 1.9, near, far),
    rig = new XRRig()
  base.position.set(2157.48, 1881.36, -2330.28)
  const f = Math.fround
  for (let i = 0; i < 24; i++) {
    base.quaternion.copy(level(i * 0.31, i * 0.13, i * 0.42))
    base.updateMatrixWorld()
    assert.ok(rig.update(base, stereo(undefined, 0.058 + i * 0.0006, i * 0.007), left, right))
    const c = rig.center
    same(rig.camera.matrixWorld, c.matrixWorld)
    same(rig.camera.projectionMatrix, c.projectionMatrix)
    const frustum = new T.Frustum().setFromProjectionMatrix(
      c.projectionMatrix.clone().multiply(c.matrixWorldInverse),
      c.coordinateSystem,
      c.reversedDepth,
    )
    for (const eye of [rig.left, rig.right])
      for (const x of [-1, 1])
        for (const y of [-1, 1])
          for (const z of [0, 1]) {
            const p = new T.Vector3(x, y, z).unproject(eye)
            assert.ok(frustum.containsPoint(p))
            for (const plane of frustum.planes) {
              const n = plane.normal
              const dot = f(f(f(f(n.x) * f(p.x)) + f(f(n.y) * f(p.y))) + f(f(n.z) * f(p.z)))
              assert.ok(f(dot + f(plane.constant)) >= 0, 'float32 visibility missed eye corner')
            }
          }
  }
})

test('head motion follows FPV, chase and ground observer poses without changing the mono lens or horizon', () => {
  const site = new Site(placeById('field')!, frameById('spark5')!)
  const a = site.airborne()
  a.q.copy(level(1, 0.2, 0.64))
  const base = new Observer(site, {} as HTMLCanvasElement)
  const rig = new XRRig()
  const head = transform(-0.05, 0.02, 0.01, level(0.44, -0.23, -0.12))
  assert.ok(rig.update(base, stereo(), left, right))
  for (const camera of ['fpv', 'chase', 'pilot']) {
    base.follow(a, 0, { camera, tilt: 21, fov: 116, fisheye: 85 } as Prefs, false)
    const world = base.matrixWorld.clone(),
      lens = base.projectionMatrix.clone(),
      angle = base.lensAngle
    assert.ok(rig.update(base, stereo(head), left, right))
    same(rig.head.matrixWorld, world.clone().multiply(head))
    same(base.projectionMatrix, lens)
    same(base.matrixWorld, world)
    assert.equal(base.lensAngle, angle)
  }
})

test('infinite far depth falls back to the scene range and viewport resizing retains camera identities', () => {
  const base = new T.PerspectiveCamera(64, 2, near, far),
    rig = new XRRig()
  const pose = stereo()
  const camera = rig.left,
    viewport = rig.right.viewport,
    projection = rig.left.projectionMatrix
  assert.ok(rig.update(base, pose, left, right))
  for (const view of pose.views) {
    view.projectionMatrix[10] = -1
    view.projectionMatrix[14] = -2 * near
  }
  assert.ok(rig.update(base, pose, [0, 0, 960, 900], [960, 0, 960, 900]))
  assert.equal(rig.left, camera)
  assert.equal(rig.left.projectionMatrix, projection)
  assert.equal(rig.right.viewport, viewport)
  assert.deepEqual(viewport.toArray(), [960, 0, 960, 900])
  for (const eye of rig.camera.cameras) {
    close(eye.near, near)
    close(eye.far, far)
    close(new T.Vector3(0, 0, -far).applyMatrix4(eye.projectionMatrix).z, 0)
    assert.ok(eye.projectionMatrixInverse.elements.every(Number.isFinite))
  }
  assert.ok(Number.isFinite(rig.center.far))
})

test('XR rejects duplicated, coincident and swapped optical origins, but accepts symmetric projections while rolled', () => {
  const rig = new XRRig()
  const pose = stereo(transform(0.44, 1.7, 0, level(0.3, 0.2, Math.PI)), 0.064, 0)
  for (const view of pose.views) view.projectionMatrix.set(pose.views[0].projectionMatrix)
  const [r, l] = pose.views
  assert.ok(rig.inspect(pose))
  assert.equal(rig.inspect({ ...pose, views: [l, l] }), null)
  assert.equal(rig.inspect({ ...pose, views: [r, r] }), null)
  assert.equal(rig.inspect(stereo(undefined, 0)), null)
  assert.equal(rig.inspect(stereo(undefined, -0.064)), null)
  assert.equal(rig.inspect({ ...pose, views: [l, { ...r, transform: l.transform }] }), null)
  assert.ok(rig.inspect({ ...pose, views: [l, r] }))
})
