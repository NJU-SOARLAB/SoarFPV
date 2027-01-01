import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Flight, type Airspace, STEP, level } from '../src/sim/flight'
import { neutral } from '../src/sim/aero'
import { frameById } from '../src/sim/fleet'
import { placeById, terrain } from '../src/world/terrain'
import { Site } from '../src/world/site'
import {
  WindField,
  conditions,
  forecasts,
  still,
  windChoices,
  beaufort,
  plume,
  thermalProfile,
  type WeatherProbe,
} from '../src/world/weather'
const p = placeById('meadow')!,
  h = terrain(p),
  f = frameById('cirrus')!
const instrument = (): WeatherProbe => ({ background: 0, thermal: 0, wave: 0, slope: 0, gust: 0 })
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b)

test('the Beaufort presets describe the 10 m wind, with increasing shear and explicit downwind bearings', () => {
  const air = new WindField(p, () => 0)
  const v = new Vector3()
  for (const [n, speed] of windChoices.entries()) {
    assert.equal(beaufort(speed), n)
    for (const [direction, x, z] of [
      [0, 0, -1],
      [90, 1, 0],
      [180, 0, 1],
      [270, -1, 0],
    ]) {
      air.configure({ wind: speed, windDirection: direction })
      air.sample(55, 10, 62, 923, v)
      near(v.x, x * speed)
      near(v.z, z * speed)
      near(v.y, 0)
      if (speed) assert.ok(air.speed(0.5) < speed && air.speed(120) > speed)
    }
  }
  assert.deepEqual(
    [0.29, 0.3, 1.59, 1.6, 3.39, 3.4, 5.49, 5.5, 7.99, 8].map(beaufort),
    [0, 1, 1, 2, 2, 3, 3, 4, 4, 5],
  )
  air.configure({ wind: 3, shear: 0 })
  near(air.speed(400), 3)
  near(air.speed(0.04), 3)
  assert.deepEqual(conditions({ turbulence: NaN, wind: Infinity, thermals: -1 }), still)
  const indoor = new WindField(placeById('garage')!, () => 0, forecasts.cumulus)
  assert.equal(indoor.calm, true)
  assert.equal(indoor.sample(2, 4, 6, 8, v).length(), 0)
  assert.equal(indoor.cells.length, 0)
})

test('a frozen gust field is reproducible, correlated over a wing, and independent of sampler order', () => {
  const air = new WindField(p, () => 0, { turbulence: 0.7 })
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  let var1 = 0,
    var2 = 0,
    close = 0,
    far = 0
  for (let i = 0; i < 512; i++) {
    const x = i * 7.51,
      t = i * 0.428
    air.sample(x, 12, 50, t, a)
    air.sample(x + 0.05, 12, 50, t, b)
    air.sample(x + 118, 12, 50, t, c)
    close += a.distanceToSquared(b)
    far += a.distanceToSquared(c)
    var1 += a.lengthSq()
    air.sample(x, 12, 50, t, c)
    assert.deepEqual(a, c)
  }
  assert.ok(close < 0.02 * far)
  assert.ok(Math.sqrt(var1 / 512) > 0.45 && Math.sqrt(var1 / 512) < 0.98)
  air.configure({ turbulence: 1.4 })
  for (let i = 0; i < 512; i++) var2 += air.sample(i * 7.51, 12, 50, i * 0.428, b).lengthSq()
  near(var2 / var1, 4)
  assert.equal(air.sample(8, 0, 5, 1, a).y, 0)
})

test('a tilted thermal has a compensating sink ring, a finite life, and a condensation level below the cap', () => {
  const air = new WindField(p, h, { ...forecasts.cumulus, turbulence: 0, terrainLift: 0 })
  const [cell] = air.cells,
    v = new Vector3()
  const core = air.column(cell, 160, 0, plume())
  assert.ok(air.sample(core.x, 160, core.z, 0, v).y > 3)
  assert.ok(air.sample(core.x + core.radius * 2, 160, core.z, 0, v).y < -0.15)
  assert.ok(air.column(cell, 160, cell.period * 0.5, plume()).lift < 0.01)
  const top = air.column(cell, air.weather.cloudBase, 0, plume())
  assert.ok(top.x > core.x + 120 && top.lift > 1 && air.hasClouds)
  near(air.sample(core.x, air.weather.mixingHeight, core.z, 0, v).y, 0)
  let volume = 0
  for (let i = 0; i < 1400; i++) {
    const r = (i + 0.5) * 0.005
    volume += r * thermalProfile(r * r) * 0.005
  }
  near(volume, 0, 0.0001)
  air.configure(forecasts.blue)
  assert.equal(air.hasClouds, false)
  assert.ok(air.column(cell, 155, 0, plume()).lift > 1)
})

test('terrain deflection follows the actual meadow ridge, reverses with flow, and waves require upstream terrain', () => {
  const air = new WindField(p, h, { ...forecasts.ridge, turbulence: 0 }),
    v = new Vector3()
  assert.ok(air.sample(820, h(820, 0) + 100, 0, 0, v).y > 2)
  assert.ok(air.sample(1580, h(1580, 0) + 100, 0, 0, v).y < -1.5)
  air.configure({ ...air.weather, windDirection: 270 })
  assert.ok(air.sample(820, h(820, 0) + 100, 0, 0, v).y < -1)
  air.configure(forecasts.wave)
  const components = instrument()
  const at = (x: number) => {
    air.sample(x, h(x, 0) + 360, 0, 6, v, components)
    near(v.y, components.slope + components.wave + components.thermal + components.gust)
    return components.wave
  }
  assert.ok(at(1400) < -0.25 && at(1800) > 0.25)
  new WindField(p, () => 0, forecasts.wave).sample(300, 550, 155, 3, v, components)
  near(components.wave, 0)
})

test('body-relative wing gradients survive a heading change without double-counting the mean', () => {
  const wind = new Vector3(4, 0.2, -5)
  const world: Airspace = {
    indoor: false,
    height: () => 0,
    elevation: 0,
    collision: () => null,
    windAt(p, _t, v) {
      v.copy(wind)
      v.y += 0.5 * p.z
    },
  }
  const a = new Flight(f, world).place(0, 0, Math.PI / 2).launch(90, 12)
  near(a.vel.clone().sub(wind).length(), 12)
  a.q.copy(level(Math.PI / 2))
  a.step(neutral(f))
  near(a.dyn.wingWind.y, 0.35 * f.span)
  near(a.dyn.bodyAir.z, -12)
  near(a.dyn.bodyAir.y, 0)
})

test('the release marker follows the live glider when wind direction or terrain lift changes', () => {
  const site = new Site(p, f)
  for (const preset of [
    forecasts.cumulus,
    forecasts.ridge,
    forecasts.wave,
    { ...forecasts.ridge, windDirection: 270 },
    { ...forecasts.ridge, terrainLift: 0 },
  ]) {
    site.air.configure(preset)
    const cue = site.air.sailplaneRelease()
    const a = site.airborne(true)
    assert.equal(cue.ridge, preset === forecasts.ridge || preset === forecasts.wave)
    assert.deepEqual(a.pos.toArray(), [cue.x, cue.y, cue.z])
    near(a.pos.y - h(cue.x, cue.z), cue.ridge ? 135 : 160)
    if (cue.ridge) assert.ok(a.wind.y > 2)
  }
})

test('motor-off Cirrus loses altitude in calm air and gains energy under cumulus and on the windward slope', () => {
  const site = new Site(p, f)
  const run = (profile: keyof typeof forecasts) => {
    site.air.configure(forecasts[profile])
    const a = site.airborne(true),
      y = a.pos.y
    const s = { ...neutral(f), throttle: 0 }
    for (let i = 0; i < 45 / STEP; i++) {
      a.step(s)
      assert.equal(a.phase, 'live')
      assert.ok(a.dyn.thrust < 0.01 && a.dyn.rotor < 0.001)
      assert.ok(a.dyn.bodyAir.length() > 5)
    }
    return a.pos.y - y
  }
  const calm = run('calm')
  assert.ok(calm < -11 && calm > -24, String(calm))
  assert.ok(run('cumulus') > 15)
  assert.ok(run('ridge') > 22)
})

test('the meadow hangar sheds a wake downwind only and it recovers above the roof and beyond the apron', () => {
  const site = new Site(p, f),
    v = new Vector3()
  site.air.configure({ wind: 6, windDirection: 90, shear: 0 })
  const probe = (x: number, y = 4) => site.air.sample(x, y, 0, 0, v).x
  const exposed = new WindField(p, h, site.air.weather)
  const unobstructed = (x: number, y = 4) => exposed.sample(x, y, 0, 0, v).x
  near(probe(61), unobstructed(61))
  assert.ok(probe(85) < 3)
  assert.ok(probe(100) > probe(85))
  near(probe(135), unobstructed(135))
  near(probe(85, 14), unobstructed(85, 14))
  site.air.configure({ wind: 6, windDirection: 270, shear: 0 })
  assert.ok(Math.abs(probe(65)) < 3)
  exposed.configure(site.air.weather)
  near(probe(90), unobstructed(90))
})
