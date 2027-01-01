import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Dynamics, G, neutral, polar, SEA_LEVEL } from '../src/sim/aero'
import {
  airframeSpecs,
  applyAirframeTune,
  configuredFrame,
  hasAirframeTune,
  saveAirframeTune,
  type AirframeTune,
} from '../src/sim/airframe-tuning'
import { initialSetup, landmark, solveBench, type BenchTest } from '../src/sim/bench-solver'
import { fleet, frameById, type Frame } from '../src/sim/fleet'
import { Flight, STEP } from '../src/sim/flight'
import { DEG } from '../src/sim/math'
import { collectiveAngle, preset, tuneSticks, type Tune } from '../src/sim/rates'

const close = (a: number, b: number, tolerance = 1e-5) =>
  assert.ok(Math.abs(a - b) < tolerance, `${a} differs from ${b}`)

test('only validated per-model physical overrides persist and the fleet stays intact', (t) => {
  const map = new Map<string, string>()
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => map.set(k, v),
    },
  })
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'localStorage', old)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  const before = structuredClone(fleet)
  const f = frameById('spark5')!
  assert.strictEqual(configuredFrame(f), f)
  assert.equal(hasAirframeTune(f), false)
  const edit = { thrust: 50.5, power: 2300, mass: 810, spool: 40, dragZ: 205 }
  assert.ok(saveAirframeTune(f, edit))
  assert.ok(hasAirframeTune(f))
  const tuned = configuredFrame(f)
  assert.notStrictEqual(tuned, f)
  assert.equal(tuned.mass, 0.81)
  assert.equal(tuned.spool, 0.04)
  assert.equal(tuned.drag[2], 0.0205)
  assert.equal(tuned.power, 2300)
  assert.equal(tuned.thrust, 50.5)
  for (let i = 0; i < 3; i++) close(tuned.inertia[i], (f.inertia[i] * tuned.mass) / f.mass)
  assert.strictEqual(configuredFrame(fleet[1]), fleet[1])
  tuned.drag[1] = 3
  tuned.rates[0] = 0
  assert.deepEqual(fleet, before)
  assert.equal(saveAirframeTune(f, { thrust: NaN }), false)
  assert.equal(saveAirframeTune(f, { thrust: Infinity }), false)
  assert.equal(saveAirframeTune(f, { stall: 17 }), false)
  assert.equal(saveAirframeTune(f, { mass: 1 }), false)
  assert.equal(configuredFrame(f).mass, 0.81)
  assert.equal(map.size, 1)
  const [key] = map.keys()
  assert.deepEqual(JSON.parse(map.get(key)!), edit)
  for (const invalid of [
    '{',
    'null',
    '[]',
    '{"thrust":1e999}',
    '{"thrust":"49"}',
    '{"thrust":50,"id":"rift580"}',
    '{"thrust":50,"__proto__":{"id":"other"}}',
    '{"thrust":50,"collective":[1,2,3,4,5]}',
    '{"mass":0,"thrust":50}',
  ]) {
    map.set(key, invalid)
    assert.strictEqual(configuredFrame(f), f)
    assert.equal(hasAirframeTune(f), false)
  }
  assert.ok(saveAirframeTune(f, { thrust: f.thrust }))
  assert.strictEqual(configuredFrame(f), f)
  assert.ok(saveAirframeTune(f, edit))
  assert.ok(saveAirframeTune(f, {}))
  assert.strictEqual(configuredFrame(f), f)
})

function limits(f: Frame, side: 'min' | 'max') {
  const overrides: AirframeTune = {}
  for (const spec of airframeSpecs(f)) {
    assert.ok(spec.min <= spec.stock && spec.stock <= spec.max)
    assert.strictEqual(applyAirframeTune(f, { [spec.field]: spec.stock }), f)
    overrides[spec.field] = spec[side]
  }
  return applyAirframeTune(f, overrides)
}

for (const f of fleet) {
  test(f.id + ' bench is finite and stock comparison uses identical abscissae', () => {
    const before = structuredClone(f)
    const t = preset(f)
    const lo = limits(f, 'min'),
      hi = limits(f, 'max')
    assert.ok(lo.power < f.power && hi.thrust > f.thrust)
    const modes: BenchTest[] = ['power', 'aero', 'rates']
    if (f.kind === 'heli') modes.push('pitch')
    for (const mode of modes)
      for (const transient of mode === 'rates' || mode === 'power' ? [false, true] : [false]) {
        const setup = { ...initialSetup(f, mode), transient }
        const reference = solveBench(f, t, setup)
        const probe = landmark(reference, f)
        if (probe) assert.ok(reference.points[probe.index] && Number.isFinite(probe.value))
        for (const candidate of [lo, hi]) {
          const sweep = solveBench(candidate, t, { ...setup, energy: 5, elevation: 4000, clearance: f.clearance }, f)
          assert.deepEqual(
            sweep.points.map((p) => p.x),
            reference.points.map((p) => p.x),
          )
          for (const { x, values, dial } of sweep.points)
            assert.ok([x, dial, ...values].every(Number.isFinite), mode + ' at ' + x)
        }
      }
    assert.deepEqual(f, before)
  })

  test(f.id + ' steady stand agrees with an independent 120 Hz run of Dynamics', () => {
    const t = preset(f)
    t.throttleExpo = 45
    const b = initialSetup(f)
    b.elevation = 1550
    b.energy = 64
    const input = tuneSticks({ ...neutral(f), throttle: 0.65, assist: false, cruise: false }, f, t)
    const d = new Dynamics(f)
    d.running = true
    d.onGround = false
    d.clearance = b.clearance
    d.gear = 0
    d.rho = SEA_LEVEL * Math.exp(-b.elevation / 9000)
    for (let i = 0; i < Math.ceil(Math.max(3, f.spool * 22) / STEP); i++) {
      d.omega.setScalar(0)
      d.energy = b.energy / 100
      d.update(input, STEP)
    }
    const p = solveBench(f, t, b).points.find((p) => p.x === 65)!
    close(p.values[0], d.thrust)
    close(p.values[1], d.power, 0.001)
    close(p.values[2], d.thrust / (G * d.mass))
    close(p.dial, d.rotor * f.maxRPM, 0.01)
  })
}

test('thrust lag is visible at a fixed time and t90 comes from the actual step', () => {
  const f = frameById('turbine')!
  const t = preset(f)
  const b = { ...initialSetup(f), transient: true }
  const run = solveBench(f, t, b)
  const slow = solveBench(applyAirframeTune(f, { spool: 2200 }), t, b, f)
  assert.ok(run.points[120].values[0] > slow.points[120].values[0])
  const t90 = landmark(run, f)!
  assert.equal(t90.kind, 't90')
  const initial = run.points[0].values[0],
    threshold = initial + 0.9 * (run.targetThrust! - initial)
  assert.ok(run.points[t90.index - 1].values[0] < threshold)
  assert.ok(run.points[t90.index].values[0] >= threshold)
  assert.ok(landmark(slow, f)!.index > t90.index)
  assert.equal(landmark(solveBench(f, t, { ...b, stick: 0 }), f), undefined)
})

test('five-point pitch keeps negative thrust, reversals and independent endpoints', () => {
  const f = frameById('rift580')!
  const t: Tune = { ...preset(f), collective: [-14, 4, -2, 10, 12] }
  const s = solveBench(f, t, initialSetup(f, 'pitch'))
  for (const p of s.points) {
    close(p.values[0], collectiveAngle(p.x / 100, t.collective))
    if (Math.abs(p.values[0]) > 1e-5) assert.equal(Math.sign(p.values[1]), Math.sign(p.values[0]))
  }
  assert.equal(landmark(s, f)?.kind, 'balance')
})

test('wing forces and the best lift-to-drag sample use the tuned polar and flap state', () => {
  const stock = frameById('trainer')!
  const f = applyAirframeTune(stock, { stall: 15, cl0: 0.25, cd0: 0.04, slope: 4.2 })
  assert.ok(f.kind === 'wing')
  const b = { ...initialSetup(f, 'aero'), flaps: true, speed: 20 }
  const s = solveBench(f, preset(f), b)
  const peak = landmark(s, f)!
  assert.equal(peak.kind, 'glide')
  for (const [i, p] of s.points.entries()) {
    const coef = polar(f, p.x * DEG, 1)
    const q = 0.5 * SEA_LEVEL * b.speed * b.speed * f.area
    close(p.values[0], coef.cl * q)
    close(p.values[1], coef.cd * q)
    close(s.separation![i], coef.separation)
    assert.ok(coef.cl / coef.cd <= peak.value + 1e-6)
  }
})

test('rotor flow can be tested along all body axes and ZMO has two real propulsion configurations', () => {
  const f = frameById('spark5')!
  for (const [direction, key] of [
    ['forward', 'dragZ'],
    ['side', 'dragX'],
    ['up', 'dragY'],
  ] as const) {
    const b = { ...initialSetup(f, 'aero'), direction }
    const slow = solveBench(limits(f, 'max'), preset(f), b)
    const stock = solveBench(f, preset(f), b)
    assert.ok(slow.points.at(-1)!.values[0] > stock.points.at(-1)!.values[0], key)
    for (const p of slow.points) close(p.values[1], p.values[0] * p.x)
  }
  const z = frameById('zmo')!
  const setup = initialSetup(z)
  const hover = solveBench(z, preset(z), setup)
  const cruise = solveBench(z, preset(z), { ...setup, cruise: true, speed: z.cruise })
  assert.ok(hover.points.at(-1)!.values[0] > cruise.points.at(-1)!.values[0])
})

test('manual response is a full Flight integration with actual radio travel and stick expo', () => {
  const f = frameById('atlas7')!
  const t = preset(f)
  t.roll.weight = 75
  t.roll.stickExpo = 30
  const b = initialSetup(f, 'rates')
  const p = solveBench(f, t, b).points.find((p) => p.x === 60)!
  const s = tuneSticks({ ...neutral(f), assist: false, roll: 0.6, throttle: b.stick / 100 }, f, t)
  const a = new Flight(f, {
    height: () => 0,
    elevation: 0,
    indoor: false,
    collision: () => null,
    windAt: (_p, _t, v) => {
      v.setScalar(0)
    },
  }).launch(120, 0)
  for (let i = 0; i < 30; ++i) a.step(s)
  close(p.values[0], -a.dyn.omega.z / DEG)
  close(p.values[1], s.rates![0])
  close(p.values[2], a.vel.length())
  close(p.values[3], a.pos.y - 120)
})

test('non-finite test conditions and out-of-range radio profiles fall back safely', () => {
  const f = fleet[0]
  const t = preset(f)
  t.yaw.center = Infinity
  const b = { ...initialSetup(f, 'rates'), transient: true }
  const broken = {
    ...b,
    elevation: NaN,
    stick: Infinity,
    pulse: NaN,
    clearance: -Infinity,
    energy: NaN,
    speed: Infinity,
  }
  assert.deepEqual(solveBench(f, t, broken), solveBench(f, preset(f), b))
})
