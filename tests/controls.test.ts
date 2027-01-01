import { AxisGuide } from '../src/sim/axis-guide'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Calibration, defaultMap, normalized, readSticks, validate } from '../src/sim/input'

test('USB transmitter with non-centered throttle and asymmetric limits', () => {
  const m = defaultMap()
  m.spring = false
  m.channels.throttle.reverse = false
  const cal = new Calibration([0.07, -0.97, -0.12, 0.11])
  cal.sample([-0.72, -0.97, -0.79, -0.88])
  cal.sample([0.94, 0.85, 0.87, 0.73])
  cal.apply(m)
  assert.equal(validate(m, 4), '')
  const low = readSticks({ axes: [0.05, -0.97, -0.12, 0.11] }, m)
  assert.equal(low.throttle, 0)
  assert.ok(Math.abs(low.yaw + 0.02 / 0.79) < 1e-9)
  const high = readSticks({ axes: [-0.72, 0.85, 0.87, 0.73] }, m)
  assert.deepEqual(high, { throttle: 1, yaw: -1, roll: 1, pitch: 1 })
})
test('incomplete ranges, repeated axes and disconnected controls cannot calibrate', () => {
  const m = defaultMap()
  const c = new Calibration([0, 0, 0, 0])
  c.sample([0, 1, 1, 1])
  c.sample([0, -1, -1, -1])
  c.apply(m)
  assert.match(validate(m, 4), /行程/)
  m.channels.yaw.axis = 1
  assert.match(validate(m, 4), /不同/)
  assert.match(validate(defaultMap(), 3), /有效/)
})
test('remap, reverse and expo preserve endpoints', () => {
  const m = defaultMap()
  m.channels.roll = { axis: 6, reverse: true, center: 0, high: 1, low: -1 }
  assert.equal(readSticks({ axes: [0, 0, 0, 0, 0, 0, -1] }, m).roll, 1)
  assert.ok(normalized(0.4, m.channels.pitch, 0.08, 0.5) < 0.4)
  assert.equal(normalized(1.4, m.channels.pitch, 0.08, 0.5), 1)
})
test('the guided radio mapping learns arbitrary axis order, sign and a non-returning throttle', () => {
  const m = defaultMap(4)
  m.spring = false
  const rest = [0.02, 0, 0.04, 0, 0.97, -0.03]
  const wizard = new AxisGuide(rest, m)
  function pair(raw: number[]) {
    assert.equal(wizard.sample(raw), false)
    assert.ok(wizard.sample(raw))
  }
  for (const [axis, value] of [
    [4, -0.92],
    [5, 0.78],
    [2, -0.96],
    [0, -0.98],
  ]) {
    const raw = rest.slice()
    raw[axis] = value
    pair(raw)
    assert.ok(wizard.releasing)
    pair(rest)
  }
  assert.ok(wizard.done)
  assert.notEqual(wizard.draft.channels.throttle.axis, m.channels.throttle.axis)
  assert.equal(wizard.draft.channels.throttle.axis, 4)
  assert.equal(wizard.draft.channels.throttle.reverse, true)
  assert.equal(wizard.draft.channels.pitch.axis, 2)
  assert.equal(wizard.draft.channels.yaw.axis, 5)
  assert.equal(wizard.draft.channels.roll.axis, 0)
  wizard.travel.sample([0.99, 0, 0.91, 0, 0.97, -0.94])
  wizard.travel.apply(wizard.draft)
  assert.equal(validate(wizard.draft, 6), '')
  assert.equal(readSticks({ axes: rest }, wizard.draft).throttle, 0)
  assert.deepEqual(readSticks({ axes: [-0.98, 0, -0.96, 0, -0.92, 0.78] }, wizard.draft), {
    throttle: 1,
    yaw: 1,
    pitch: 1,
    roll: 1,
  })
})

test('axis identification ignores brief spikes, simultaneous deflections, repeated channels and broken signals', () => {
  const rest = [0, 0, 0, 0]
  const r = new AxisGuide(rest, defaultMap())
  assert.equal(r.sample([0, 1, 0, 0]), false)
  assert.equal(r.sample(rest), false)
  for (let i = 0; i < 5; i++) {
    assert.equal(r.sample([0.12, 0.08, 0, 0]), false)
    assert.equal(r.sample([1, 1, 0, 0]), false)
    assert.equal(r.sample([1, NaN, 0, 0]), false)
    assert.equal(r.sample([1, 0, 0]), false)
  }
  assert.equal(r.step, 0)
  r.sample([0, -0.84, 0, 0])
  assert.ok(r.sample([0, -0.86, 0, 0]))
  assert.equal(r.sample([0, -0.86, 0, 0]), false)
  r.sample(rest)
  r.sample(rest)
  assert.equal(r.step, 1)
  for (let i = 0; i < 5; i++) assert.equal(r.sample([0, 1, 0, 0]), false)
  assert.equal(r.step, 1)
  assert.equal(r.releasing, false)
})
test('absent buttons remain unbound, conflicting bindings and damaged stick ranges are refused', () => {
  const map = defaultMap(2)
  assert.equal(map.buttons.arm, 0)
  assert.equal(map.buttons.view, 1)
  assert.equal(map.buttons.fire, -1)
  assert.equal(validate(map, 4), '')
  map.buttons.fire = 0
  assert.match(validate(map, 4), /同一个按键/)
  map.buttons.fire = -1
  map.channels.yaw.high = Infinity
  assert.match(validate(map, 4), /标定值/)
})

test('raw transmitter preserves even tiny motion and ignores legacy gamepad response', () => {
  const map = defaultMap()
  assert.equal(map.dead, 0)
  assert.equal(map.expo, 0)
  map.spring = false
  map.dead = 0.06
  map.expo = 0.24
  const p = readSticks({ axes: [0.012, -0.34, -0.008, 0.55] }, map)
  assert.equal(p.roll, -0.008)
  assert.equal(p.yaw, 0.012)
  assert.equal(p.pitch, 0.55)
  assert.equal(p.throttle, 0.67)
})
