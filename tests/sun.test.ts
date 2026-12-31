import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { places } from '../src/world/terrain'
import { SunGrid } from '../src/view/sun'

test('the shadow origin steps by whole light-space texels without shifting the camera or depth', () => {
  for (const place of places) {
    const axis = new Vector3(...place.angle).normalize()
    const right = new Vector3(axis.z, 0, -axis.x).normalize()
    const up = new Vector3().crossVectors(axis, right)
    const size = place.indoor ? 50 : 166
    const unit = size / 2048
    const grid = new SunGrid(axis, size, 2048)
    const eye = new Vector3(321, 98.3, -607.19)
    const initial = eye.clone()
    const center = grid.center(eye, new Vector3())
    assert.ok(eye.equals(initial))
    assert.ok(center.distanceTo(eye) <= unit * Math.SQRT1_2)
    assert.ok(Math.abs(center.dot(axis) - eye.dot(axis)) < 1e-10)
    for (const direction of [right, up]) {
      const x = center.dot(direction) / unit
      assert.ok(Math.abs(x - Math.round(x)) < 1e-9)
      const before = grid.center(center.clone().addScaledVector(direction, unit * 0.49), new Vector3())
      const after = grid.center(center.clone().addScaledVector(direction, unit * 0.51), new Vector3())
      assert.ok(center.distanceTo(before) < 1e-10)
      assert.ok(Math.abs(center.distanceTo(after) - unit) < 1e-10)
    }
  }
})
