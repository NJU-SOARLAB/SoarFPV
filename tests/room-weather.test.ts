import { neutral } from '../src/sim/aero'
import { passage } from '../src/world/course'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { ArenaRoom, HZ } from '../server/arena-game'
import { parseCommand } from '../src/net/commands'
import { peerReceiver } from '../src/net/peer-messages'
import type { Mode } from '../src/net/protocol'
import type { Flight } from '../src/sim/flight'
import { frameById, fleet } from '../src/sim/fleet'
import { Site, makeArena } from '../src/world/site'
import { placeById } from '../src/world/terrain'
import { forecasts, still, validWeather, type Weather } from '../src/world/weather'

const code = 'MX47GY'
const w = {
  ...forecasts.cumulus,
  wind: 4.4,
  windDirection: 72,
  turbulence: 0.32,
  shear: 55,
  terrainLift: 115,
  mountainWave: 40,
}
const advance = (r: ArenaRoom, n: number) => {
  for (let i = 0; i < n; i++) r.advance()
}
function setup(mode: Mode, airframe = 'trainer', weather: Weather = w, map = 'meadow') {
  const options = { map, mode, airframe, weather }
  const arena = makeArena(map, airframe)!
  const pilots = new Map<number, Flight>()
  const spawn = arena.spawn
  arena.spawn = (slot, next, kind, elapsed) => {
    const a = spawn(slot, next, kind, elapsed) as Flight
    pilots.set(slot, a)
    return a
  }
  const r = new ArenaRoom(code, options, arena)
  assert.equal(r.add('1', 'Host'), undefined)
  assert.equal(r.add('2', 'Pilot'), undefined)
  return { r, pilots, arena }
}
test('wire weather is complete and bounded, and never accepts identity, local HUD preferences or a simulation clock', () => {
  const base = { type: 'create', alias: 'Fly', map: 'meadow', airframe: 'spark5', mode: 'battle' }
  assert.ok(validWeather(w))
  assert.deepEqual(parseCommand({ type: 'weather', weather: w }), { type: 'weather', weather: w })
  assert.equal(typeof parseCommand({ ...base, weather: w, loading: true }), 'object')
  assert.equal(typeof parseCommand(base), 'object')
  assert.equal(typeof parseCommand({ type: 'join', code, alias: 'Guest', weather: w }), 'string')
  for (const weather of [
    null,
    false,
    [],
    {},
    { ...w, airflow: true },
    { ...w, wind: NaN },
    { ...w, wind: -0.01 },
    { ...w, wind: 16.01 },
    { ...w, windDirection: 360 },
    { ...w, thermals: Infinity },
    { ...w, turbulence: 3.001 },
    { ...w, shear: -1 },
    { ...w, cloudBase: 195 },
    { ...w, terrainLift: null },
    { ...w, mixingHeight: '950' },
    { ...w, mountainWave: 151 },
    { wind: 4.4 },
  ]) {
    assert.equal(typeof parseCommand({ type: 'weather', weather }), 'string')
    assert.equal(typeof parseCommand({ ...base, weather }), 'string')
  }
  for (const extra of [{ id: '1' }, { host: '1' }, { time: 25 }, { fire: true }, { phase: 'lobby' }])
    assert.equal(typeof parseCommand({ type: 'weather', weather: w, ...extra }), 'string')
})
test('a change in the lobby preserves the ready barrier, reaches a new pilot and follows the next host', () => {
  const { r } = setup('race')
  assert.equal(r.add('3', 'Loading', true), undefined)
  assert.match(r.setWeather('2', forecasts.wave)!, /房主/)
  assert.deepEqual(r.snapshot().weather, w)
  assert.equal(r.setWeather('1', forecasts.ridge), undefined)
  assert.equal(r.snapshot().players[2].ready, false)
  assert.match(r.start('1')!, /加载/)
  assert.equal(r.ready('3'), true)
  r.remove('1')
  assert.equal(r.snapshot().host, '2')
  assert.deepEqual(r.snapshot().weather, forecasts.ridge)
  assert.match(r.setWeather('1', forecasts.calm)!, /房主/)
  assert.equal(r.setWeather('2', forecasts.blue), undefined)
  assert.equal(r.add('4', 'Newcomer'), undefined)
  const snapshot = r.snapshot()
  assert.deepEqual(snapshot.weather, forecasts.blue)
  Object.assign(snapshot.weather, { wind: 0 })
  assert.deepEqual(r.snapshot().weather, forecasts.blue)
  assert.equal(r.start('2'), undefined)
  advance(r, HZ)
  assert.equal(r.setWeather('2', forecasts.wave), undefined)
  assert.equal(r.snapshot().remaining, 2)
  advance(r, HZ * 2)
  assert.equal(r.snapshot().phase, 'play')
  assert.deepEqual(r.snapshot().weather, forecasts.wave)
})
for (const mode of ['race', 'battle'] as const)
  test(mode + ' uses the room weather for launch, both wing stations and the exact respawn tick', () => {
    const { r, pilots } = setup(mode, 'cirrus')
    const f = frameById('cirrus')!,
      site = new Site(placeById('meadow')!, f)
    site.air.configure(w)
    const ref = mode === 'race' ? site.race() : site.battle(0)
    assert.equal(r.start('1'), undefined)
    advance(r, HZ * 3)
    const a = pilots.get(0)!
    assert.deepEqual(a.pose(), ref.pose())
    assert.ok(a.wind.length() > 1)
    const control = { throttle: 0, roll: 0, pitch: 0, yaw: 0, assist: true }
    for (let i = 1; i <= HZ; i++) {
      r.input('1', control, false)
      advance(r, 1)
      ref.step(control, 1 / HZ, i / HZ)
    }
    assert.deepEqual(a.pose(), ref.pose())
    assert.ok(a.dyn.wingWind.length() > 0.001)
    assert.equal(a.pose().vario, a.vario.rate)
    const before = r.snapshot()
    assert.ok(!before.players.some((p) => p.pose.crashed))
    assert.equal(r.setWeather('1', forecasts.blue), undefined)
    const after = r.snapshot()
    for (const [i, p] of after.players.entries()) {
      const old = before.players[i]
      assert.deepEqual(p.pose.v, old.pose.v)
      assert.deepEqual(p.pose.p, old.pose.p)
      assert.equal(p.score, old.score)
      assert.equal(p.pose.vario, 0)
    }
    assert.equal(after.elapsed, before.elapsed)
    assert.equal(pilots.get(0), a)
    r.reset('1')
    advance(r, 1)
    assert.equal(r.snapshot().players.find((p) => p.id === '1')!.respawn, 2)
    advance(r, 120)
    r.setWeather('1', w)
    assert.equal(r.snapshot().players.find((p) => p.id === '1')!.respawn, 1)
    advance(r, 120)
    const fresh = pilots.get(0)!
    assert.notEqual(fresh, a)
    assert.equal(fresh.time, r.snapshot().elapsed)
    assert.equal(fresh.time, pilots.get(1)!.time)
    const wind = new Vector3(),
      stale = new Vector3()
    site.windAt(fresh.pos, fresh.time, wind)
    site.windAt(fresh.pos, 0, stale)
    assert.ok(wind.distanceTo(stale) > 0.02)
    assert.ok(fresh.wind.distanceTo(wind) < 1e-9)
    assert.ok(Math.abs(fresh.vel.distanceTo(fresh.wind) - f.cruise) < 1e-9)
    advance(r, 1)
    assert.equal(fresh.time, r.snapshot().elapsed)
    assert.equal(fresh.time, pilots.get(1)!.time)
  })
test('WebRTC peers accept in-place forecasts and reject forged values or climates outside the current site', () => {
  for (const map of ['field', 'hangar', 'garage', 'metro']) {
    const { r } = setup('battle', 'whoop3', w, map)
    const state = r.snapshot()
    const valid = peerReceiver(code)
    const receive = (weather: unknown) =>
      valid(JSON.stringify({ type: 'state', state: { ...state, weather }, events: [] }))
    assert.ok(valid(JSON.stringify({ type: 'welcome', id: '2' })))
    assert.ok(receive(state.weather))
    assert.ok(!receive(undefined))
    assert.ok(!receive({ ...w, wind: 500 }))
    assert.ok(!receive({ ...still, airflow: true }))
    if (map === 'garage' || map === 'hangar') {
      assert.deepEqual(state.weather, still)
      assert.match(r.setWeather('1', w)!, /室内/)
      assert.ok(!receive(forecasts.ridge))
    } else {
      assert.equal(state.weather.thermals, map === 'metro' ? 0 : w.thermals)
      assert.equal(receive(w), map !== 'metro')
      assert.ok(receive(forecasts.wave))
    }
  }
})
test('an outdoor quad actually drifts downwind under fixed controls and a different room stays calm', () => {
  const q = setup('battle', 'spark5', { ...still, wind: 6, windDirection: 90 })
  const b = setup('battle', 'spark5', still)
  for (const { r } of [q, b]) {
    r.start('1')
    advance(r, 5 * HZ)
  }
  assert.ok(q.pilots.get(0)!.pos.x - b.pilots.get(0)!.pos.x > 0.25)
  assert.deepEqual(b.r.snapshot().weather, still)
})

test('wind lookup order and a warmed terrain cache cannot change the result', () => {
  const a = new Site(placeById('meadow')!, frameById('spark5')!)
  const b = new Site(a.place, a.frame)
  a.air.configure(w)
  b.air.configure(w)
  const points = Array.from(
    { length: 56 },
    (_, i) => new Vector3(i * 38 - 650, 220 + 56 * Math.cos(i), 93 * Math.sin(i * 0.25)),
  )
  const probe = (site: Site, p: Vector3) => {
    const v = new Vector3()
    site.windAt(p, 38.15, v)
    return v.toArray()
  }
  const first = points.map((p) => probe(a, p))
  for (const p of points.toReversed()) probe(b, p)
  assert.deepEqual(
    points.map((p) => probe(b, p)),
    first,
  )
  assert.deepEqual(
    points.map((p) => probe(a, p)),
    first,
  )
})
test('weather selected at the results screen preserves scores until the next start and follows the next round', () => {
  const { r } = setup('battle', 'spark5', still, 'field')
  r.start('1')
  advance(r, 3 * HZ)
  for (let i = 0; i < 180 * HZ && !r.ended; i++) r.advance()
  assert.equal(r.ended, true)
  const old = r.snapshot()
  assert.equal(r.setWeather('1', w), undefined)
  assert.deepEqual(r.snapshot(), { ...old, weather: w })
  assert.equal(r.start('1'), undefined)
  const next = r.snapshot()
  assert.equal(next.phase, 'countdown')
  assert.equal(next.elapsed, 0)
  assert.deepEqual(next.weather, w)
})

test('all eight race lanes launch on the first gate track in a force-four crosswind from either side', () => {
  for (const f of fleet.filter((f) => f.kind === 'wing')) {
    const site = new Site(placeById('meadow')!, f)
    site.activeCourse = true
    const sticks = neutral(f)
    for (const windDirection of [90, 270]) {
      site.air.configure({ ...still, wind: 6.7, windDirection })
      for (let slot = 0; slot < 8; slot++) {
        const a = site.race(slot)
        const message = [f.name, slot, windDirection].join(' ')
        assert.ok(Math.abs(a.vel.x) < 1e-8, message)
        assert.ok(Math.abs(a.vel.distanceTo(a.wind) - f.cruise) < 1e-8, message)
        const old = a.pos.clone()
        let passed = false
        for (let i = 0; i < 4 * HZ && !passed; i++) {
          old.copy(a.pos)
          a.step(sticks)
          passed = passage(site.gates[0], old, a.pos)
        }
        assert.ok(passed && !a.fault, message)
      }
    }
  }
})
