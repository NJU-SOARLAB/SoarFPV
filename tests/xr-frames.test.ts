import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, PerspectiveCamera, Vector3, WebGPUCoordinateSystem } from 'three'
import { RotationHistory } from '../src/view/xr/history'
import { XRStats } from '../src/view/xr/stats'
test('reprojection counts do not raise the reported scene rate or include menu time', () => {
  const m = new XRStats()
  for (let i = 0; i <= 120; i++) m.measure(100 + (i * 1000) / 120, i % 2 === 0, false)
  const a = m.report()
  assert.equal(a.renders, 61)
  assert.equal(a.warps, 60)
  assert.equal(a.fps, 60)
  assert.equal(a.p95, 16.7)
  assert.equal(a.seconds, 1)
  m.measure(1110, true, true)
  for (let i = 0; i <= 30; i++) m.measure(100000 + (i * 1000) / 60, true, false)
  const b = m.report()
  assert.equal(b.fps, 60)
  assert.equal(b.renders, 92)
  assert.equal(b.seconds, 1.5)
  assert.equal(b.warps, 60)
})
test('a delayed XR callback rotates through each eye projection without translating or re-anchoring history', () => {
  for (const id of [0, 1]) {
    const h = new RotationHistory()
    const eye = new PerspectiveCamera(99, 1.03, 0.024, 8000)
    eye.coordinateSystem = WebGPUCoordinateSystem
    eye.setViewOffset(1800, 1600, id ? 48 : -10, -70, 1620, 1510)
    eye.rotation.set(-0.13, 0.2, -0.5, 'YXZ')
    eye.position.set(3000, 40, -800)
    eye.updateMatrixWorld()
    assert.ok(h.update(eye, true).equals(new Matrix4()))
    const old = eye.clone()
    for (const yaw of [0.21, 0.25, 0.18, 0.32]) {
      eye.rotation.y = yaw
      eye.position.addScalar(3)
      eye.updateMatrixWorld()
      const rotation = h.update(eye, false)
      for (const x of [-0.82, 0, 0.65])
        for (const y of [-0.92, 0.13, 0.74]) {
          const pixel = new Vector3(x, y, 1)
          // One tracked eye ray at infinity, independent of camera translation.
          const dir = pixel.clone().applyMatrix4(eye.projectionMatrixInverse).transformDirection(eye.matrixWorld)
          const expected = dir.transformDirection(old.matrixWorldInverse).applyMatrix4(old.projectionMatrix)
          const reprojected = pixel.applyMatrix4(rotation)
          assert.ok(Math.hypot(reprojected.x - expected.x, reprojected.y - expected.y) < 1e-6)
        }
    }
    h.update(eye, true)
    assert.ok(Math.abs(h.update(eye, false).elements[0] - 1) < 1e-9)
  }
})
