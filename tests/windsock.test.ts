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
  s.windSpeed = 8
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
