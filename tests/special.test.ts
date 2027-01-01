import test from 'node:test'
import assert from 'node:assert/strict'
import { Flight, STEP, level, type Airspace } from '../src/sim/flight'
import { neutral, cold, polar } from '../src/sim/aero'
import { frameById } from '../src/sim/fleet'
import { curves, collectiveAngle, collectivePosition, preset, tuneSticks, validTune } from '../src/sim/rates'
import { Mission } from '../src/sim/mission'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'
import { clamp } from '../src/sim/math'
import { parseCommand } from '../src/net/commands'
import { SwitchBank, assignSource } from '../src/sim/switches'
import { defaultMap } from '../src/sim/input'
import type { Action } from '../src/sim/keys'

const flat: Airspace = {
  height: () => 0,
  windAt: (_p, _t, v) => {
    v.setScalar(0)
  },
  collision: () => null,
  elevation: 0,
  indoor: false,
}
test('five-point pitch has independent negative and positive travel, with no throttle expo applied twice', () => {
  const f = frameById('rift580')!
  const tuning = preset(f)
  assert.deepEqual(tuning.collective, curves.threeD)
  tuning.throttleExpo = 95
  for (let i = 0; i <= 8; i++) {
    const throttle = i / 8
    const out = tuneSticks({ ...cold(), assist: false, throttle }, f, tuning)
    assert.ok(Math.abs(out.collective! * 14 - (throttle - 0.5) * 25) < 1e-8)
    assert.equal(out.throttle, throttle)
    assert.equal(tuneSticks(neutral(f), f, tuning).collective, undefined)
  }
  tuning.collective = [-12, 0, 0, 6, 11]
  assert.equal(collectivePosition(0, tuning.collective, 0.41), 0.41)
  assert.equal(collectiveAngle(0.625, tuning.collective), 3)
  assert.ok(validTune(tuning))
  tuning.collective[2] = Infinity
  assert.equal(validTune(tuning), false)
})
test('positive upright and negative inverted pitch both sustain the governed 580', () => {
  const f = frameById('rift580')!
  for (const sign of [1, -1]) {
    const a = new Flight(f, flat).launch(38, 0)
    const t = preset(f)
    a.q.copy(level(0, 0, sign < 0 ? Math.PI : 0))
    a.dyn.collective *= sign
    const throttle = collectivePosition(a.dyn.collective * 14, t.collective)
    const input = tuneSticks({ ...cold(), assist: false, throttle }, f, t)
    for (let i = 0; i < 360; i++) a.step(input)
    assert.ok(a.dyn.collective * sign > 0.3)
    assert.ok(a.dyn.rotor > 0.95)
    assert.ok(Math.abs(a.vel.y) < 0.1)
    assert.ok(Math.abs(a.pos.y - 38) < 0.15)
  }
})
test('ZMO uses the flight-fit polar and transitions through rate-limited hinges with a stopped cruise lift motor', () => {
  const f = frameById('zmo')!
  if (f.kind !== 'wing') throw Error()
  const result = polar(f, (0.345 - f.cl0) / f.slope)
  assert.ok(Math.abs(result.cd - (0.057 + 0.072 * 0.345 ** 2)) < 1e-9)
  const a = new Flight(f, flat)
  a.arm(0)
  const stick = neutral(f)
  for (let i = 0; i < 480; i++) a.step({ ...cold(), cruise: true })
  assert.equal(Number(a.dyn.nacelle), 0)
  assert.equal(a.dyn.onGround, true)
  for (let i = 0; i < 480; i++) a.step({ ...stick, throttle: 0.82 })
  for (let i = 0; i < 360; i++) a.step(stick)
  assert.ok(a.agl > 10 && Math.abs(a.pos.z) < 1)
  assert.ok(Math.abs(a.dyn.power - 298) < 15)
  const y = a.pos.y
  let seen = false
  for (let i = 0; i < 1800; i++) {
    const prior: number = a.dyn.nacelle
    a.step({ ...stick, cruise: true })
    assert.ok(Math.abs(a.dyn.nacelle - prior) < 0.32 * STEP)
    if (a.dyn.nacelle > 0.12 && a.dyn.nacelle < 0.33) seen = true
    assert.ok(Math.abs(y - a.pos.y) < 2)
  }
  assert.ok(seen && Number(a.dyn.nacelle) === 1)
  assert.ok(a.dyn.motors[2] < 0.001)
  assert.ok(Math.abs(a.vel.length() - 16.5) < 1)
  assert.ok(Math.abs(a.dyn.power - 91) < 7)
  assert.equal(a.pose().nacelle, 1)
  for (let i = 0; i < 1900; i++) a.step({ ...stick, cruise: false })
  assert.equal(Number(a.dyn.nacelle), 0)
  assert.ok(a.vel.length() < 0.25)
  assert.ok(Math.abs(a.pos.y - y) < 2)
  assert.ok(a.dyn.motors[2] > 0.55)
})
test('ZMO lesson flies the whole switch sequence, slows, and lands in the runway target', () => {
  const f = frameById('zmo')!,
    site = new Site(placeById('field')!, f)
  const a = site.cold(),
    m = new Mission(site, 'school', a)
  a.arm(0)
  for (let i = 0; i < 60 * 120 && !m.finished && !a.fault; i++) {
    const stick = neutral(f)
    stick.cruise = m.index === 1
    stick.throttle =
      a.phase !== 'live'
        ? 0
        : m.index === 0
          ? clamp(0.5 + 0.13 * (12 - a.pos.y) - 0.06 * a.vel.y, 0.33, 0.86)
          : m.index === 3 && m.guidance!.horizontal < 5
            ? 0.32
            : 0.5
    if (m.index === 3) stick.pitch = clamp((m.task.goal.z - a.pos.z) * 0.073 - a.vel.z * 0.36, -0.64, 0.64)
    a.step(stick)
    m.step(STEP)
  }
  assert.equal(a.fault, '')
  assert.equal(m.finished?.slots, 4)
  assert.ok(a.dyn.onGround)
})
test('transmitter VTOL latch and network packets use requests, never actuator poses', () => {
  const m = defaultMap(0),
    gp = { axes: [0, 0, 0, 0, -1], buttons: [] }
  assignSource(m, 'transition', -1, { axis: 4, reverse: false })
  const b = new SwitchBank(),
    events: Action[] = []
  for (const v of [-1, -1, 1, 0.43, 1, -1]) {
    gp.axes[4] = v
    b.sample(gp, m, true, (k) => events.push(k))
  }
  assert.deepEqual(events, ['hoverMode', 'wingMode', 'hoverMode'])
  const command = (extra: object) => parseCommand({ type: 'input', sticks: { ...cold(), ...extra }, fire: false })
  for (const ok of [{ cruise: true }, { cruise: false }, { collective: -1 }, { collective: 0.2 }])
    assert.equal(typeof command(ok), 'object')
  for (const bad of [{ cruise: 4 }, { nacelle: 1 }, { collective: 1.1 }, { collective: NaN }])
    assert.equal(typeof command(bad), 'string')
})
test('aerial camera drone brakes across a steady wind and OmniNxt fits the indoor course', () => {
  const a = new Flight(frameById('aura3s')!, {
    ...flat,
    windAt: (_p, _t, v) => {
      v.set(3, 0, -1.3)
    },
  }).launch(18, 0)
  for (let i = 0; i < 9 * 120; i++) a.step({ ...neutral(a.f), pitch: i < 365 ? -0.7 : 0 })
  assert.ok(a.vel.length() < 0.3)
  assert.ok(a.pos.z < -18)
  const omni = new Site(placeById('hangar')!, frameById('omninxt')!)
  assert.equal(omni.frame.mass, 0.66)
  assert.equal(omni.cold().fault, '')
})
