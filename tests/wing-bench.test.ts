import assert from 'node:assert/strict'
import test from 'node:test'
import { applyAirframeTune } from '../src/sim/airframe-tuning'
import { derivativeSpecs, initialSetup, solveBench, type Derivative, type BenchSetup } from '../src/sim/bench-solver'
import { frameById, fleet, type Wing } from '../src/sim/fleet'
import { DEG } from '../src/sim/math'
import { preset } from '../src/sim/rates'
import { jetMass } from '../src/sim/turbojet'
import { G, SEA_LEVEL, idleDrag, wingForces, wingDerivatives } from '../src/sim/wing-model'

const wings = fleet.filter((f): f is Wing => f.kind === 'wing')
const cirrus = frameById('cirrus') as Wing
const jet = frameById('turbine') as Wing
function bench(f: Wing, values: Partial<BenchSetup> = {}) {
  return solveBench(f, preset(f), { ...initialSetup(f, 'aero'), study: 'derivatives', ...values })
}
function near(x: number, target: number, margin = 1e-6) {
  assert.ok(Math.abs(x - target) <= margin, `${x} vs ${target} ± ${margin}`)
}

test('all 27 derivative scans use the actual dimensionless slope, displayed input and SI loads', () => {
  const keys = Object.keys(derivativeSpecs) as Derivative[]
  assert.equal(keys.length, 27)
  for (const f of wings) {
    const design = wingDerivatives(f)
    for (const key of keys) {
      const [input, output] = derivativeSpecs[key]
      const s = bench(f, { derivative: key })
      assert.equal(s.derivative?.design[key], design[key])
      const zero = s.points.find((p) => p.x === 0)!
      assert.equal(zero.values[0], 0)
      assert.equal(zero.values[1], 0)
      // Stopped-engine parasite drag affects the local rate tangent.
      const drag = idleDrag(f, false, 0)
      const shift = key === 'Clp' ? drag / 8 : key === 'Cnr' ? drag / 4 : 0
      near(zero.values[2], design[key] - shift, 1e-5)
      for (const p of s.points) {
        assert.ok([p.x, p.dial, ...p.values].every(Number.isFinite))
      }
      const point = s.points.at(-12)!
      const angle = input === 'alpha' || input === 'beta'
      const surface = ['aileron', 'elevator', 'flap', 'rudder'].includes(input)
      const dx = point.x * (surface ? 0.01 : DEG)
      const norm =
        angle || surface ? 1 : (input === 'q' || input === 'alphaDot' ? f.area / f.span : f.span) / (2 * f.cruise)
      near(point.dial, dx * norm)
      const at = (v: number) => wingForces(f, { speed: f.cruise, alpha: 0, extraDrag: drag, [input]: v })
      const force = ({ cl: 'lift', cm: 'pitchMoment', cy: 'side', cn: 'yawMoment', clRoll: 'rollMoment' } as const)[
        output
      ]
      const value = at(dx)[force] - at(0)[force]
      near(point.values[0], value)
      const local = (at(dx + 1e-6)[output] - at(dx - 1e-6)[output]) / (2e-6 * norm)
      near(point.values[2], local, 2e-5)
      const axis = output === 'cm' ? 0 : output === 'cn' ? 1 : output === 'clRoll' ? 2 : null
      near(point.values[3], axis === null ? value / f.mass : value / (DEG * f.inertia[axis]))
    }
  }
})

test('damping at a fixed physical rate scales with speed and density while elevator authority scales with pressure', () => {
  const sample = (derivative: Derivative, speed: number, elevation = 0) =>
    bench(cirrus, { derivative, speed, elevation }).points.at(-1)!
  for (const key of ['Cmq', 'Cmde'] as const) {
    const low = sample(key, 8),
      high = sample(key, 16),
      thin = sample(key, 16, 3500)
    near(high.values[0] / low.values[0], key === 'Cmq' ? 2 : 4)
    near(thin.values[0] / high.values[0], Math.exp(-3500 / 9000))
    near(high.values[2], low.values[2])
    near(thin.values[2], high.values[2])
  }
  const sep = bench(cirrus, { derivative: 'Cmq', incidence: 24, elevator: 42, flaps: true })
  assert.ok(sep.separation!.every((n) => n > 0.95))
  assert.ok(Math.abs(sep.points.at(-1)!.values[2]) < Math.abs(wingDerivatives(cirrus).Cmq))
})

test('flap and control sweeps hold all non-swept surface inputs, incidence and sideslip', () => {
  const opts = {
    speed: 15,
    slip: 4,
    incidence: 7,
    elevator: 25,
    aileron: -31,
    rudder: 27,
    flaps: true,
    elevation: 1860,
  }
  const s = bench(cirrus, { ...opts, derivative: 'Cnda' })
  const read = (aileron: number) =>
    wingForces(cirrus, {
      speed: 15,
      alpha: 7 * DEG,
      beta: 4 * DEG,
      elevator: 0.25,
      aileron,
      rudder: 0.27,
      flap: 1,
      rho: SEA_LEVEL * Math.exp(-1860 / 9000),
    })
  const p = s.points.find((p) => p.x === -31)!
  near(p.values[0], read(-0.31).yawMoment - read(0).yawMoment)
  near(p.values[1], read(-0.31).rollMoment - read(0).rollMoment)
  const flap = bench(cirrus, { ...opts, derivative: 'CLdf' })
  assert.equal(flap.points[0].x, 0)
  assert.equal(flap.points.at(-1)!.x, 100)
})

test('power-off glides solve both weight components and zero moment before selecting range and endurance', () => {
  for (const f of wings) {
    for (const [flaps, gear, elevation, energy] of [
      [false, false, 0, 100],
      [true, true, 3150, 27],
    ] as const) {
      const s = bench(f, { study: 'glide', flaps, gear, elevation, energy })
      const mass = f.engine === 'jet' ? jetMass(f, energy / 100) : f.mass
      near(s.glide!.mass, mass)
      const a = s.points[s.glide!.bestGlide],
        b = s.points[s.glide!.minSink]
      assert.ok(!a.untrimmed && !b.untrimmed && b.x <= a.x)
      assert.ok(s.points[0].untrimmed)
      for (const p of s.points) {
        if (p.untrimmed) continue
        const [sink, glide, alpha, elevator] = p.values
        const force = wingForces(f, {
          speed: p.x,
          alpha: alpha * DEG,
          elevator: elevator / 100,
          rho: SEA_LEVEL * Math.exp(-elevation / 9000),
          gear: +gear,
          flap: +flaps,
          extraDrag: idleDrag(f, false, 0),
        })
        const gamma = p.dial * DEG
        near(force.lift / (mass * G), Math.cos(gamma), 0.00011)
        near(force.drag / (mass * G), Math.sin(gamma), 0.00011)
        near(force.pitchMoment / ((mass * G * f.area) / f.span), 0, 0.001)
        near(sink, p.x * Math.sin(gamma))
        near(glide, force.lift / force.drag)
        assert.ok(elevator >= -100 && elevator <= 100 && glide <= a.values[1] && sink >= b.values[0])
      }
    }
  }
})

test('steep jet descent, drag-limited upper envelope and tuned polar compare on identical speeds', () => {
  const base = bench(jet, { study: 'glide' })
  const steep = base.points.find((p) => p.x === 78)!
  assert.ok(!steep.untrimmed && steep.dial > 45)
  assert.equal(base.points.at(-1)!.untrimmed, 'drag')
  const heavier = applyAirframeTune(cirrus, { mass: 1750 }) as Wing
  const stock = bench(cirrus, { study: 'glide' }),
    loaded = bench(heavier, { study: 'glide' })
  assert.deepEqual(
    stock.points.map((p) => p.x),
    loaded.points.map((p) => p.x),
  )
  const max = (s: typeof stock) => s.points[s.glide!.bestGlide]
  assert.ok(max(loaded).x > max(stock).x)
  const high = bench(cirrus, { study: 'glide', elevation: 3000 })
  near(max(high).x / max(stock).x, Math.exp(3000 / 18000), 0.018)
  const gear = bench(jet, { study: 'glide', gear: true })
  assert.ok(max(gear).values[1] < max(base).values[1])
})

test('all six physical edits change the plotted loads without changing the stock airframe', () => {
  const keys = ['Cmq', 'Clp', 'Cnr', 'Clbeta', 'Cnbeta', 'Cnda'] as const
  for (const f of wings) {
    const stock = wingDerivatives(f)
    for (const key of keys) {
      const target = stock[key] * 0.85
      const tuned = applyAirframeTune(f, { [key]: target })
      assert.ok(tuned.kind === 'wing')
      const base = bench(f, { derivative: key }),
        changed = bench(tuned, { derivative: key })
      near(changed.derivative!.design[key], target)
      near(wingDerivatives(f)[key], stock[key])
      const before = base.points.at(-2)!,
        after = changed.points.at(-2)!
      assert.equal(before.x, after.x)
      assert.ok(Math.abs(before.values[0] - after.values[0]) > 1e-7, f.id + ' ' + key)
      const j = changed.points.findIndex((p) => p.x === 0)
      near(changed.points[j].values[2] - base.points[j].values[2], target - stock[key])
    }
  }
})
