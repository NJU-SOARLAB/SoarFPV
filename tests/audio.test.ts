import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bladeFrequency, doppler } from '../src/view/sound'
import { fleet } from '../src/sim/fleet'

test('rotor pulses follow blades × rev/s rather than animation framerate', () => {
  assert.equal(bladeFrequency(fleet[0], 12000), 600)
  assert.equal(bladeFrequency(fleet[3], 9000), 300)
  assert.equal(bladeFrequency(fleet[7], 1800), 60)
  assert.equal(bladeFrequency(fleet[4], 30000), 6000)
})

test('ground observer hears a higher pitch on approach and a lower pitch after the pass', () => {
  assert.equal(doppler(0), 1)
  assert.ok(doppler(-45) > 1 && doppler(45) < 1)
  assert.equal(doppler(-9999), doppler(-125))
})
