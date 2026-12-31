import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bladeFrequency } from '../src/view/sound'
import { fleet } from '../src/sim/fleet'

test('rotor pulses follow blades × rev/s rather than animation framerate',()=>{
  assert.equal(bladeFrequency(fleet[0],12000),600)
  assert.equal(bladeFrequency(fleet[3],9000),300)
  assert.equal(bladeFrequency(fleet[7],1800),60)
})
