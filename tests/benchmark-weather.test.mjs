import assert from 'node:assert/strict'
import test from 'node:test'
import { benchmarkScenario, liveTimestamp, observeFlight } from '../tools/benchmark-client.mjs'
import { cold } from '../src/sim/aero.ts'
import { STEP } from '../src/sim/flight.ts'
import { Site } from '../src/world/site.ts'
import { forecasts } from '../src/world/weather.ts'

test('the original scripted survey keeps its indoor and outdoor defaults', () => {
  for (const [siteId, frame] of [
    ['hangar', 'whoop3'],
    ['field', 'spark5'],
  ]) {
    const scenario = benchmarkScenario({ siteId, rollDps: 180 })
    assert.equal(scenario.live, false)
    assert.equal(scenario.frame.id, frame)
    assert.equal(scenario.airflow, false)
  }
  for (const flags of [
    { siteId: 'unknown' },
    { frameId: 'invalid' },
    { forecastId: 'toString' },
    { siteId: 'garage', frameId: 'cirrus' },
    { siteId: 'metro', forecastId: 'cumulus' },
    { frameId: 'cirrus', rollDps: 180 },
  ])
    assert.throws(() => benchmarkScenario({ siteId: 'meadow', ...flags }))
})

// Exercise the real air mass, controls at release and fixed-step glider.
// Only the Canvas and WebGPU draw entry points are stand-ins.
function release(forecastId) {
  const scenario = benchmarkScenario({ siteId: 'meadow', frameId: 'cirrus', forecastId, airflow: true })
  const site = new Site(scenario.place, scenario.frame)
  site.air.configure(scenario.weather)
  const ship = site.airborne(true)
  const hud = { flow: { plot() {}, radar() {} }, liftInstrument() {} }
  const volume = site.air.hasClouds ? { visible: true, count: 5, advance() {}, onBeforeRender() {} } : undefined
  const game = { site, ship, hud, scene: { clouds: { volume } } }
  return { scenario, game, volume }
}

for (const forecast of ['calm', 'cumulus'])
  test(forecast + ' benchmark tracks release, two physics steps per frame and the correct draw paths', () => {
    const { scenario, game, volume } = release(forecast)
    const { ship, hud } = game
    const draw = hud.flow.plot
    const observe = observeFlight(game, scenario)
    let previous = 1000,
      accumulator = 0
    for (let i = 0; i < 270; i++) {
      observe.begin(i - 60)
      const now = liveTimestamp(i)
      accumulator += (now - previous) / 1000
      previous = now
      while (accumulator >= STEP) {
        ship.step(cold())
        accumulator -= STEP
      }
      if (volume) {
        volume.advance(null, null, ship.time)
        volume.onBeforeRender()
        hud.flow.plot()
        hud.flow.radar()
      }
      hud.liftInstrument()
      observe.sample()
    }
    observe.dispose()
    assert.equal(hud.flow.plot, draw)
    const r = observe.result()
    assert.deepEqual(r.weather, forecasts[forecast])
    assert.equal(r.release.aboveRunway, 160)
    assert.equal(r.frames, 210)
    assert.equal(r.steps, 420)
    assert.ok(Math.abs(r.start.seconds - 1) < 1e-7 && Math.abs(r.end.seconds - 4.5) < 1e-7)
    assert.ok(r.minAirspeed > 6 && r.maxAirspeed < 10)
    assert.ok(r.minAltitude > 155 && r.maxAltitude < 170)
    assert.equal(r.draws.lift, 210)
    assert.equal(r.draws.flow, volume ? 210 : 0)
    assert.equal(r.draws.radar, r.draws.flow)
    assert.equal(r.draws.volume, r.draws.flow)
    assert.equal(r.end.aboveRunway > 160, !!volume)
  })

test('a missed clock step, powered flight or a missing weather pass invalidates the sample', () => {
  for (const fault of ['clock', 'power', 'cloud', 'overlay', 'altitude']) {
    const { scenario, game, volume } = release('cumulus')
    if (fault === 'altitude') {
      game.ship.pos.y = 9
      assert.throws(() => observeFlight(game, scenario), /height/)
      continue
    }
    const observer = observeFlight(game, scenario)
    observer.begin(0)
    game.ship.step(cold())
    if (fault !== 'clock') game.ship.step(cold())
    if (fault === 'power') game.ship.dyn.thrust = 1
    game.hud.liftInstrument()
    game.hud.flow.radar()
    if (fault !== 'overlay') game.hud.flow.plot()
    volume.advance(null, null, game.ship.time)
    if (fault !== 'cloud') volume.onBeforeRender()
    assert.throws(() => observer.sample(), /clock|coasting|cloud|overlay/)
    observer.dispose()
  }
})
