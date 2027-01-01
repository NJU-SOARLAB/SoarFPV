import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { diagonalRadius, lensAngle, renderFov, sensorPoint, sensorScale, sourceScale } from '../src/view/lens'
import { projectTrack } from '../src/view/navigation'
import { DEG } from '../src/sim/math'
import { soundtrack } from '../src/view/music'

test('the FPV sensor and render pass agree over the full sensor including a portrait phone', () => {
  for (const aspect of [21 / 9, 16 / 9, 4 / 3, 1, 9 / 16])
    for (const fov of [70, 105, 135])
      for (const strength of [0, 30, 60, 100]) {
        const a = lensAngle(fov, strength)
        const cam = Object.assign(new PerspectiveCamera(renderFov(fov, aspect, a), aspect, 0.024, 8000), {
          lensAngle: a,
        })
        for (let i = -10; i <= 10; i++)
          for (let j = -10; j <= 10; j++) {
            const x = i / 10,
              y = j / 10,
              r = diagonalRadius(x, y, aspect)
            const k = sourceScale(r, a)
            assert.ok(k >= 0.38 && k <= 1 + 1e-9)
            const p = sensorPoint({ x: x * k, y: y * k }, cam)
            assert.ok(Math.hypot(p.x - x, p.y - y) < 1e-8)
          }
        assert.equal(sensorScale(1, a), 1)
        assert.equal(sourceScale(1, a), 1)
        assert.ok(Number.isFinite(cam.fov) && cam.fov < 155)
        const x = Math.tan((renderFov(fov, aspect, 0) * DEG) / 2) * aspect
        if (aspect >= 1.18) assert.ok(Math.abs((2 * Math.atan(x)) / DEG - fov) < 1e-6)
        const position = new Vector3(x, 0, -1).project(cam)
        assert.ok(Math.abs(sensorPoint(position, cam).x - 1) < 1e-7)
      }
})
test('drift markers remain coincident with the same refracted light ray', () => {
  const cam = Object.assign(new PerspectiveCamera(78, 16 / 9, 0.024, 8000), { lensAngle: 0.95 })
  const v = new Vector3(-1.4, 0.45, -7.3),
    screen = new Vector3()
  assert.ok(projectTrack(v, cam, screen))
  const mark = sensorPoint(v.clone().multiplyScalar(100).project(cam), cam)
  assert.ok(Math.hypot(screen.x - mark.x, screen.y - mark.y) < 1e-8)
})
test('a soundtrack is assigned for each type of flying and the title screen', () => {
  assert.equal(soundtrack(), 'apron')
  for (const activity of ['free', 'school'] as const) assert.equal(soundtrack(activity), 'thermals')
  for (const activity of ['race', 'trial'] as const) assert.equal(soundtrack(activity), 'apex')
  for (const activity of ['target', 'battle'] as const) assert.equal(soundtrack(activity), 'vector')
})
