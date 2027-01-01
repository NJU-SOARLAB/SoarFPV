import test from 'node:test'
import assert from 'node:assert/strict'
import { fleet, frameById, type Wing, type StabilityKey } from '../src/sim/fleet'
import { wingDerivatives, wingForces } from '../src/sim/wing-model'
import { airframeSpecs, applyAirframeTune } from '../src/sim/airframe-tuning'
import { Flight, type Airspace } from '../src/sim/flight'
import { neutral } from '../src/sim/aero'

const fields: StabilityKey[] = ['Cmq', 'Clp', 'Cnr', 'Clbeta', 'Cnbeta', 'Cnda']
const flat: Airspace = {
  elevation: 0,
  height: () => 0,
  indoor: false,
  collision: () => null,
  windAt: (_p, _t, out) => out.setScalar(0),
}
test('all six lateral and longitudinal adjustments reach the solve while preserving the stock fleet', () => {
  for (const original of fleet) {
    const specs = airframeSpecs(original)
    const before = structuredClone(original)
    for (const name of fields) {
      const spec = specs.find((k) => k.field === name)
      if (original.kind !== 'wing') {
        assert.equal(spec, undefined)
        continue
      }
      assert.ok(spec)
      assert.ok(spec.min < spec.stock && spec.max > spec.stock)
      assert.equal(Math.sign(spec.min), Math.sign(spec.max))
      assert.strictEqual(applyAirframeTune(original, { [name]: -spec.stock }), original)
      const edit = applyAirframeTune(original, { [name]: spec.max }) as Wing
      const d = wingDerivatives(edit)
      assert.equal(d[name], spec.max)
      const flow = { speed: original.cruise, alpha: 0.03, beta: 0.08, q: 0.22, p: -0.69, r: 0.31, aileron: 0.41 }
      const a = wingForces(original, flow)
      const b = wingForces(edit, flow)
      const key = name === 'Cmq' ? 'pitchMoment' : name === 'Clp' || name === 'Clbeta' ? 'rollMoment' : 'yawMoment'
      assert.ok(Math.abs(a[key] - b[key]) > 1e-6, original.id + ' ' + name)
    }
    assert.deepEqual(original, before)
  }
})
test('changing roll damping changes a manual turn without changing aileron effectiveness', () => {
  const f = frameById('trainer') as Wing
  const s = airframeSpecs(f).find((k) => k.field === 'Clp')!
  const probe = (value: number) => {
    const edit = applyAirframeTune(f, { Clp: value }) as Wing
    assert.equal(wingDerivatives(edit).Clda, wingDerivatives(f).Clda)
    const flight = new Flight(edit, flat).launch(80, edit.cruise)
    for (let i = 0; i < 48; i++) flight.step({ ...neutral(edit), assist: false, roll: 0.33 })
    return -flight.dyn.omega.z
  }
  assert.ok(probe(s.max) > 1.18 * probe(s.min))
})
