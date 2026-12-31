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
  assert.ok(Math.abs(low.yaw) === 0)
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
