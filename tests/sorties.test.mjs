import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadDEM } from '../server/topography.ts'
import { Site } from '../src/world/site.ts'
import { places, placeById } from '../src/world/terrain.ts'
import { frameById, fleet } from '../src/sim/fleet.ts'
import { Mission } from '../src/sim/mission.ts'
import { preset, tuneSticks } from '../src/sim/rates.ts'
import { STEP } from '../src/sim/flight.ts'
import { pilot, position, sorties } from '../tools/sorties.mjs'

loadDEM('public')

test('the capture schedule exercises the whole fleet and every flying site', () => {
  assert.deepEqual(new Set(sorties.map((s) => s.map)), new Set(places.map((p) => p.id)))
  assert.deepEqual(new Set(sorties.map((s) => s.type)), new Set(fleet.map((f) => f.id)))
  assert.deepEqual(new Set(sorties.map((s) => s.camera || 'chase')), new Set(['chase', 'pilot', 'fpv']))
  assert.equal(new Set(sorties.map((s) => s.id)).size, sorties.length)
})

// Only initial conditions and the controls are supplied by the photo tool.
// Fly each route against the real integrator and collision world without a GPU.
for (const shot of sorties)
  test('flight capture · ' + shot.id, () => {
    const site = new Site(placeById(shot.map), frameById(shot.type))
    const ship = shot.mode === 'trial' ? site.race() : shot.cold ? site.cold() : site.airborne()
    position(ship, shot)
    const mission = new Mission(site, shot.mode || 'free', ship)
    assert.ok(shot.still < shot.duration)
    const tuning = preset(site.frame)
    let inverted = false,
      cruise = false,
      invertedFrames = 0
    for (let i = 0; i < shot.duration * 60; i++) {
      const t = i / 60
      const stick = tuneSticks(pilot(ship, shot, t), site.frame, tuning)
      for (let j = 0; j < 2; j++) {
        ship.step(stick)
        mission.step(STEP)
        assert.ok(!ship.fault, shot.id + ' ' + t + ' ' + ship.fault)
      }
      if (shot.id === 'pad' && t >= 0.55 && t <= 1.03) mission.fire()
      if (ship.q.x ** 2 + ship.q.z ** 2 > 0.89) {
        inverted = true
        if (ship.dyn.collective < -0.1) invertedFrames++
      }
      if (ship.dyn.nacelle > 0.999) cruise = true
    }
    if (shot.id === 'inverted') {
      assert.ok(
        invertedFrames > 90,
        'sustain negative collective for 1.5 seconds inverted, frames=' + invertedFrames,
      )
      assert.ok(Math.abs(ship.dyn.roll) < 0.14)
    }
    if (shot.id === 'tilt') {
      assert.ok(cruise)
      assert.equal(ship.dyn.nacelle, 0)
    }
    assert.ok(ship.flown)
    assert.equal(ship.phase, 'live')
    assert.ok(ship.pos.toArray().every(Number.isFinite))
    if (shot.mode === 'trial') assert.ok(mission.index > 0)
    if (shot.mode === 'target') assert.equal(mission.index, 2)
    if (shot.id === 'under') assert.ok(ship.pos.z < 166 && ship.agl < 3)
    if (shot.id === 'clearance') assert.ok(ship.pos.z < -117 && ship.pos.x > -16)
    if (shot.id === 'soar') assert.ok(ship.pos.y > 185 && ship.dyn.rotor < 0.001)
    if (shot.id === 'runway') assert.ok(ship.agl > 5)
    if (shot.id === 'roll') assert.ok(inverted)
    if (shot.id === 'flyby') assert.equal(ship.dyn.gear, 1)
  })
