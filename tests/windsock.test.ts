import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Windsock } from '../src/view/windsock'
import { Site } from '../src/world/site'
import { places } from '../src/world/terrain'
import { fleet } from '../src/sim/fleet'

test('windsock sags in still air, lifts in gusts and reports the simulated downwind direction', () => {
  const s = new Site(places[0], fleet[0])
  const sock = new Windsock(s, 14, 4.6, 122)
  const tail = () => {
    const v = sock.geometry.attributes.position
    const a = new Vector3().fromBufferAttribute(v, v.count - 1)
    const b = new Vector3().fromBufferAttribute(v, v.count - 9)
    return a.lerp(b, 0.5)
  }
  assert.ok(tail().y < -2.21)
  // Isolate the cloth response from the stand of trees east of the sock.
  // The windbreak test below uses the actual scenery at this same post.
  s.air.configure({ wind: 8, terrainLift: 0 })
  for (const head of [0, 50, 90, 180, 270, 350]) {
    s.windDirection = head
    sock.pose(2.1)
    const vector = tail()
    const wind = new Vector3()
    s.windAt(sock.position, 2.1, wind)
    assert.ok(vector.y > -0.48)
    assert.ok(vector.normalize().dot(wind.normalize()) > 0.96)
  }
  sock.geometry.dispose()
  sock.material.dispose()
})

test('the field windsock responds to the wake of the tree belt east of the post', () => {
  const site = new Site(places[0], fleet[0])
  const sock = new Windsock(site, 14, 4.6, 122)
  const w = new Vector3()
  const sample = (direction: number) => {
    site.air.configure({ wind: 8, windDirection: direction })
    const p = sock.geometry.attributes.position
    sock.pose(2.1)
    site.windAt(sock.position, 2.1, w)
    const v = new Vector3()
      .fromBufferAttribute(p, p.count - 1)
      .lerp(new Vector3().fromBufferAttribute(p, p.count - 9), 0.5)
    assert.ok(v.x * w.x > 0)
    return { speed: Math.hypot(w.x, w.z), y: v.y }
  }
  const sheltered = sample(270),
    open = sample(90)
  assert.ok(sheltered.speed < open.speed * 0.88)
  assert.ok(sheltered.y < open.y - 0.08)
  sock.geometry.dispose()
  sock.material.dispose()
})
