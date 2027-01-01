import test from 'node:test'
import assert from 'node:assert/strict'
import { Mission } from '../src/sim/mission'
import { Observer } from '../src/view/camera'
import { beadRadius, hoverBeacon } from '../src/view/hover'
import { fleet, frameById, supported } from '../src/sim/fleet'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'
import type { Prefs } from '../src/ui/common'

const chase = { camera: 'chase' } as Prefs
test('school chase frames the first hover centre and the aircraft without backing through a wall', () => {
  for (const map of ['hangar', 'garage', 'field']) {
    const place = placeById(map)!
    for (const f of fleet.filter((f) => supported(f, place.indoor))) {
      const site = new Site(place, f)
      const a = site.cold()
      const m = new Mission(site, 'school', a)
      const target = m.hoverTarget
      if (f.kind === 'wing' && !f.tiltrotor) {
        assert.equal(target, undefined)
        continue
      }
      assert.ok(target)
      const cam = new Observer(site, {} as HTMLCanvasElement)
      for (const aspect of [16 / 9, 390 / 844]) {
        cam.reset()
        cam.aspect = aspect
        cam.follow(a, 0, chase, false, target.goal)
        const y: number = target.goal.clone().project(cam).y
        const body: number = a.pos.clone().project(cam).y
        assert.ok(y > 0.19 && y < 0.56 && body > -0.36 && body < 0, [map, f.id, y, body].join(' '))
        assert.equal(site.collision(a.pos, cam.position, 0.035), null)
      }
      m.index = m.tasks.length - 1
      assert.equal(m.hoverTarget, undefined)
      if (f.kind === 'wing') {
        m.index = 1
        assert.equal(m.hoverTarget, undefined)
      }
    }
  }
})
test('changing the training objective leaves FPV and pilot viewpoints alone', () => {
  const site = new Site(placeById('hangar')!, frameById('whoop3')!)
  const a = site.cold()
  const m = new Mission(site, 'school', a)
  const normal = new Observer(site, {} as HTMLCanvasElement)
  const framed = new Observer(site, {} as HTMLCanvasElement)
  for (const camera of ['fpv', 'pilot'] as const) {
    const prefs = { camera, tilt: null, fov: 106, fisheye: 60 } as Prefs
    normal.follow(a, 0.016, prefs, false)
    framed.follow(a, 0.016, prefs, false, m.hoverTarget!.goal)
    assert.ok(normal.position.equals(framed.position))
    assert.ok(normal.quaternion.equals(framed.quaternion))
    assert.ok(normal.projectionMatrix.equals(framed.projectionMatrix))
  }
  const task = m.hoverTarget!
  const beacon = hoverBeacon(task, 0.012)
  assert.ok(beacon.position.equals(task.goal))
  assert.equal(beacon.children.length, 4)
  assert.equal(beacon.children[0].scale.x, task.radius)
  assert.ok(Math.abs(beacon.children[2].position.y + task.goal.y - 0.012) < 1e-6)
  assert.ok(task.radius > beadRadius)
})
