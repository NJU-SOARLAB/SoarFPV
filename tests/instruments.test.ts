import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { flightPathRay, toBodyHorizontal } from '../src/view/navigation'
import { sensorPoint } from '../src/view/lens'
import { Mission } from '../src/sim/mission'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'
import { fleet } from '../src/sim/fleet'
import { level } from '../src/sim/flight'

test('GS and AS follow actual rays in bank, inverted flight and wind, including offscreen and backward motion', () => {
  const wind = new Vector3(3, 0.45, -1.2)
  const marker = new Vector3()
  for (const aspect of [9 / 16, 16 / 9])
    for (const bank of [-1.9, 0, 0.8, Math.PI])
      for (const tilt of [-0.15, 0, 0.5])
        for (const lensAngle of [0, 0.96]) {
          const cam = Object.assign(new PerspectiveCamera(83, aspect, 0.024, 8000), { lensAngle })
          cam.position.set(752, 417, -219)
          cam.quaternion.copy(level(-0.61, 0.32, bank)).multiply(level(0, tilt))
          cam.updateMatrixWorld()
          const track = new Vector3(-0.14, 0.125, -1).applyQuaternion(cam.quaternion).multiplyScalar(18)
          const target = sensorPoint(track.clone().add(cam.position).project(cam), cam)
          for (const air of [true, false]) {
            const velocity = air ? track.clone().add(wind) : track
            assert.equal(flightPathRay(velocity, cam, marker, air ? wind : undefined), 'visible')
            assert.ok(Math.hypot(marker.x - target.x, marker.y - target.y) < 1e-10)
          }
          assert.equal(flightPathRay(track.clone().negate(), cam, marker), 'behind')
          assert.equal(flightPathRay(new Vector3(1, 0, -0.003).applyQuaternion(cam.quaternion), cam, marker), 'edge')
          assert.equal(flightPathRay(wind, cam, marker, wind), 'still')
        }
})
test('school range reports the same volume and stability as its hold timer', () => {
  const site = new Site(placeById('field')!, fleet[0])
  const a = site.cold()
  const m = new Mission(site, 'school', a)
  const ready = m.guidance!
  assert.equal(ready.horizontal, 0)
  assert.ok(ready.vertical > 2.9 && !ready.accepted)
  a.launch(3.3, 0)
  a.pos.x = 0.4
  assert.ok(Math.abs(m.guidance!.distance - 0.5) < 1e-7)
  assert.ok(m.guidance!.vertical < 0)
  m.step(0.75)
  assert.equal(m.hold, 0.75)
  a.vel.x = 1.3
  m.step(0.1)
  assert.equal(m.hold, 0)
  a.vel.x = 0
  m.step(2)
  assert.equal(m.index, 1)
  assert.ok(!m.guidance!.inside)
  assert.ok(Math.abs(toBodyHorizontal(5, 1, Math.PI / 2).forward - 5) < 1e-6)
})
