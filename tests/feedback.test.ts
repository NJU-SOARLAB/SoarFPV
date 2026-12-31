import assert from 'node:assert/strict'
import test from 'node:test'
import { InstancedMesh, Matrix4, Vector3 } from 'three'
import { Feedback } from '../src/view/feedback'

test('all pilots can shoot at 8 Hz for a minute with two persistent effects draws', () => {
  const fx = new Feedback()
  const [trails, sparks] = fx.children as InstancedMesh[]
  const buffers = fx.children.map((m) => (m as InstancedMesh).instanceMatrix)
  const a = new Vector3(6, 11, 3),
    b = new Vector3(-3, 8, -12)
  for (let tick = 0; tick < 480; tick++) {
    for (let pilot = 0; pilot < 8; pilot++) fx.shot(a, b, true)
    fx.update(0.01)
    assert.equal(trails.count, 8)
    assert.ok(sparks.count >= 160 && sparks.count <= 800)
    assert.equal(fx.children.length, 2)
    fx.update(0.115)
    assert.equal(trails.count, 0)
  }
  fx.update(5)
  assert.equal(sparks.count, 0)
  assert.equal(trails.instanceMatrix, buffers[0])
  assert.equal(sparks.instanceMatrix, buffers[1])
  assert.ok(sparks.instanceMatrix.array.every(Number.isFinite))
})

test('shot endpoints are stable, missed shots make no sparks and a reset clears the pool', () => {
  const fx = new Feedback()
  const [trails, sparks] = fx.children as InstancedMesh[]
  const a = new Vector3(-5, 10, 40),
    b = new Vector3(3, 20, -4)
  fx.shot(a, b, false)
  fx.update(1 / 60)
  const m = new Matrix4()
  trails.getMatrixAt(0, m)
  assert.ok(new Vector3(0, -0.5, 0).applyMatrix4(m).distanceTo(a) < 1e-5)
  assert.ok(new Vector3(0, 0.5, 0).applyMatrix4(m).distanceTo(b) < 1e-5)
  assert.equal(sparks.count, 0)
  for (let i = 0; i < 100; i++) fx.shot(a, b, true)
  fx.update(0)
  assert.ok(sparks.count <= sparks.instanceMatrix.count)
  assert.ok(trails.count <= trails.instanceMatrix.count)
  fx.update(1)
  assert.equal(sparks.count + trails.count, 0)
  fx.shot(a, a, true)
  fx.update(0)
  assert.equal(trails.count, 0)
  assert.equal(sparks.count, 20)
})
