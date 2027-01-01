// Reproducible motor-off flight. Writes CSV on stdout, with all heights
// relative to runway datum unless explicitly marked AGL or delta.
import assert from 'node:assert/strict'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'
import { forecasts } from '../src/world/weather'
import { frameById } from '../src/sim/fleet'
import { neutral } from '../src/sim/aero'
import { STEP } from '../src/sim/flight'

const f = frameById('cirrus')!
const site = new Site(placeById('meadow')!, f)
const sticks = { ...neutral(f), throttle: 0 }
console.log('preset,second,east_m,north_m,altitude_m,agl_m,delta_m,airspeed_mps,flow_mps,te_mps')
for (const id of ['calm', 'cumulus', 'ridge'] as const) {
  site.air.configure(forecasts[id])
  const a = site.airborne(true)
  const start = a.pos.y
  a.disarm()
  for (let t = 0; t <= 60; t++) {
    if (t)
      for (let i = 0; i < Math.round(1 / STEP); i++) {
        a.step(sticks)
        assert.equal(a.phase, 'ready')
        assert.ok(!a.dyn.onGround && a.dyn.thrust < 0.001 && a.dyn.rotor < 0.001)
      }
    const airspeed = a.vel.distanceTo(a.wind)
    const values = [a.pos.x, -a.pos.z, a.pos.y, a.agl, a.pos.y - start, airspeed, a.wind.y, a.vario.rate]
    assert.ok(values.every(Number.isFinite))
    console.log([id, t, ...values.map((x) => x.toFixed(3))].join(','))
  }
}
