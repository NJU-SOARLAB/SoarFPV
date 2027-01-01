import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultMap, validate } from '../src/sim/input'
import { assignKey, defaultKeys, keyFor, type Action } from '../src/sim/keys'
import { switchLevel, SwitchBank, SwitchLearn, assignSource, sourceLabel } from '../src/sim/switches'
import { actual, travel, throttleCurve, throttlePosition, preset, tuneSticks, validTune } from '../src/sim/rates'
import { fleet } from '../src/sim/fleet'
import { cold } from '../src/sim/aero'
import { Flight, level, type Airspace, STEP } from '../src/sim/flight'
import { parseCommand } from '../src/net/commands'

const flat: Airspace = {
  height: () => 0,
  windAt: (_p, _t, out) => {
    out.setScalar(0)
  },
  collision: () => null,
  elevation: 0,
  indoor: false,
}
test('a two-position latch needs an edge and tolerates switch jitter, including when inverted', () => {
  const m = defaultMap(0),
    pad = { buttons: [], axes: [0, 1, 0, 0, -1, -1] }
  assignSource(m, 'arm', -1, { axis: 4, reverse: true })
  assignSource(m, 'assist', -1, { axis: 5, reverse: false })
  m.operation.assist = 'three'
  assert.equal(validate(m, 6), '')
  const b = new SwitchBank(),
    got: Action[] = []
  const step = () => b.sample(pad, m, true, (q) => got.push(q))
  step()
  step()
  assert.deepEqual(got, ['angle'])
  pad.axes[4] = 1
  step()
  pad.axes[4] = -1
  step()
  step()
  pad.axes[5] = 0
  step()
  pad.axes[5] = 0.78
  step()
  pad.axes[5] = 0.42
  step()
  pad.axes[4] = 0
  step()
  assert.deepEqual(got, ['angle', 'disarm', 'armOn', 'horizon', 'acro', 'disarm'])
  assert.equal(switchLevel(pad, m, 'arm'), 0)
  assert.equal(sourceLabel(m, 'arm'), 'A4↓')
  b.clear()
  pad.axes[4] = -1
  pad.axes[5] = 1
  step()
  assert.equal(got.at(-1), 'acro')
  assert.equal(got.filter((k) => k === 'armOn').length, 1)
})
test('a latch released in the pause menu disarms on resume, even if raised again', () => {
  const m = defaultMap(0),
    pad = { buttons: [], axes: [0, 1, 0, 0, -1] }
  assignSource(m, 'arm', -1, { axis: 4, reverse: false })
  const b = new SwitchBank(),
    got: Action[] = []
  const step = (value: number, on = true) => {
    pad.axes[4] = value
    b.sample(pad, m, on, (q) => got.push(q))
  }
  step(-1)
  step(1)
  b.suspend()
  step(-1, false)
  step(1, false)
  assert.deepEqual(got, ['armOn'])
  b.suspend()
  step(1)
  step(1)
  assert.deepEqual(got, ['armOn', 'disarm'])
  // A disconnect can leave a gap with no disabled samples.
  b.suspend()
  step(-1)
  step(1)
  assert.deepEqual(got, ['armOn', 'disarm', 'disarm', 'armOn'])
  b.clear()
  step(-1)
  assert.equal(got.at(-1), 'armOn')
})
test('learn ignores primary axes, spikes and held buttons, then takes the selected AUX direction', () => {
  const pad = { buttons: [{ pressed: true, value: 1, touched: true }], axes: [0, 1, 0, 0, 1, 0] }
  const l = new SwitchLearn(pad, 'assist', new Set([0, 1, 2, 3]))
  pad.axes[1] = -1
  assert.equal(l.sample(pad), undefined)
  assert.equal(l.sample(pad), undefined)
  pad.axes[4] = -1
  assert.equal(l.sample(pad), undefined)
  pad.axes[4] = 1
  l.sample(pad)
  pad.axes[4] = -1
  assert.equal(l.sample(pad), undefined)
  assert.deepEqual(l.sample(pad), { button: -1, aux: { axis: 4, reverse: true } })
  const m = defaultMap(1)
  assignSource(m, 'arm', -1, { axis: 1, reverse: false })
  assert.match(validate(m, 6), /辅助开关/)
  assignSource(m, 'assist', 0)
  assert.equal(m.buttons.arm, -1)
})
test('keyboard rebindings swap, preserving all defaults and the unbindable Escape safety key', () => {
  const map = { ...defaultKeys }
  assert.equal(assignKey(map, 'arm', 'Escape'), false)
  assert.ok(assignKey(map, 'arm', 'KeyW'))
  assert.equal(keyFor(map, 'KeyW'), 'arm')
  assert.equal(keyFor(map, 'KeyE'), 'more')
  assert.equal(keyFor(map, 'Escape'), 'pause')
  assert.equal(new Set(Object.values(map)).size, Object.keys(map).length)
})
test('Actual Rates centre slope, endpoint, intermediate value and radio expo remain independent', () => {
  const t = preset(fleet[0]),
    a = t.roll
  Object.assign(a, { center: 100, max: 800, expo: 50 })
  assert.ok(Math.abs(actual(0.000001, a) / 0.000001 - 100) < 0.001)
  assert.equal(actual(0.5, a), 142.96875)
  assert.equal(actual(-1, a), -800)
  a.stickExpo = 50
  assert.equal(travel(0.5, a), 0.3125)
  const s = tuneSticks({ ...cold(), assist: false, roll: 0.5 }, fleet[0], t)
  assert.equal(s.rates?.[0], actual(0.3125, a))
  t.mid = 36
  t.throttleExpo = 90
  for (const x of [0, 0.36, 1]) assert.ok(Math.abs(throttleCurve(x, t) - x) < 1e-9)
  assert.ok(validTune(t))
  t.roll.center = 810
  assert.ok(!validTune(t))
})
test('keyboard handoff to manual throttle preserves current power with expo', () => {
  const t = preset(fleet[0])
  for (const mid of [10, 36, 50, 90])
    for (const throttleExpo of [0, 38, 95]) {
      Object.assign(t, { mid, throttleExpo })
      for (let i = 0; i <= 100; i++) {
        const output = i / 100
        assert.ok(Math.abs(throttleCurve(throttlePosition(output, t), t) - output) < 0.000001)
      }
    }
})
test('disarm interrupts automatic checks and spin-up without an implicit restart', () => {
  const a = new Flight(fleet[0], flat)
  a.arm(0)
  for (let i = 0; i < 55; i++) a.step(cold())
  a.disarm()
  for (let i = 0; i < 360; i++) a.step(cold())
  assert.equal(a.phase, 'ready')
  a.arm(0)
  a.step(cold())
  a.disarm()
  for (let i = 0; i < 300; i++) a.step(cold())
  assert.equal(a.phase, 'ready')
  assert.equal(a.dyn.running, false)
  assert.equal(a.pos.y, a.f.clearance)
})
test('Horizon self levels at centre, ACRO holds a bank and a full-stick roll goes inverted', () => {
  const f = fleet[0],
    t = preset(f, 'freestyle')
  function run(horizon: boolean, roll: number) {
    const a = new Flight(f, flat).launch(45, 0)
    a.q.copy(level(0, 0, roll ? 0 : 0.55))
    let inverted = false
    const s = tuneSticks({ ...cold(), assist: false, horizon, roll, throttle: 0.35 }, f, t)
    for (let i = 0; i < 120; i++) {
      a.step(s, STEP)
      if (Math.abs(a.dyn.roll) > 2.9) inverted = true
    }
    return { bank: Math.abs(a.dyn.roll), inverted }
  }
  assert.ok(run(true, 0).bank < 0.06)
  assert.ok(run(false, 0).bank > 0.4)
  assert.ok(run(false, 1).inverted)
  assert.ok(run(true, 1).inverted)
})
test('only bounded rate commands travel to the server, never pilot poses', () => {
  const sticks = { ...cold(), assist: false, horizon: true, rates: [500, 0, -80] }
  const parse = (changes: object) => parseCommand({ type: 'input', sticks: { ...sticks, ...changes }, fire: false })
  assert.equal(typeof parse({}), 'object')
  for (const bad of [
    { rates: [Infinity, 2, 3] },
    { rates: [2000, 0, 1] },
    { rates: [0] },
    { rates: [1, '2', 3] },
    { assist: true },
    { horizon: 1 },
    { pose: {} },
  ])
    assert.equal(typeof parse(bad), 'string')
})
