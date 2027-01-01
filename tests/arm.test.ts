import test from 'node:test'
import assert from 'node:assert/strict'
import { Flight, level } from '../src/sim/flight'
import { cold } from '../src/sim/aero'
import { fleet } from '../src/sim/fleet'
import {
  assignSource,
  bindArm,
  detent,
  detectArm,
  reverseArm,
  sourceLabel,
  SwitchBank,
  switchLevel,
} from '../src/sim/switches'
import { defaultMap, validate } from '../src/sim/input'
import type { Action } from '../src/sim/keys'
import type { Prefs } from '../src/ui/common'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'
import { Observer } from '../src/view/camera'

const sticks = new Set([0, 1, 2, 3])
const buttons = (...values: boolean[]) =>
  values.map((pressed) => ({ pressed, touched: pressed, value: Number(pressed) }))
for (const f of fleet) {
  test(f.id + ' arms on the same edge, with no delayed start from a rejected request', () => {
    const a = new Flight(f, new Site(placeById('field')!, f))
    for (const bad of [0.05, 1, NaN, Infinity, -1]) {
      assert.equal(a.quickArm(bad), false)
      a.step(cold())
      assert.equal(a.phase, 'off')
    }
    assert.ok(a.quickArm(0))
    assert.equal(a.phase, 'live')
    assert.ok(a.dyn.running)
    assert.equal(a.time, 5 / 120)
    a.step(cold())
    assert.ok(Number.isFinite(a.dyn.rotor))
    assert.equal(a.dyn.onGround, true)
    a.disarm()
    assert.equal(a.dyn.running, false)
    assert.equal(a.quickArm(0.5), false)
    assert.equal(a.quickArm(0), true)
    assert.ok(a.dyn.running)
    a.crash('test')
    assert.equal(a.quickArm(0), false)
  })
  if (f.kind === 'heli')
    test(f.id + ' camera remains ahead of the canopy under roll, tilt and yaw', () => {
      const site = new Site(placeById('field')!, f)
      const cam = new Observer(site, {} as HTMLCanvasElement)
      const a = site.airborne()
      for (const tilt of [null, 0, -35, 55]) {
        a.q.copy(level(1, -0.26, 2.67))
        cam.follow(a, 0.02, { camera: 'fpv', tilt, fov: 117, fisheye: 45 } as Prefs, false)
        const local = cam.position.clone().sub(a.pos).applyQuaternion(a.q.clone().invert())
        assert.ok(local.z < -0.34 * f.length)
        assert.ok(Math.abs(local.x) < 1e-8)
        assert.ok(Math.abs(local.y / f.length - 0.04) < 1e-8)
      }
    })
}
test('manual power retains the separate check, spool and interlock sequence', () => {
  const f = fleet[0],
    a = new Flight(f, new Site(placeById('field')!, f))
  a.power()
  assert.equal(a.phase, 'check')
  assert.equal(a.quickArm(0.2), false)
  for (let n = 0; n < 155; n++) a.step(cold())
  assert.equal(a.phase, 'ready')
  assert.equal(a.quickArm(0), true)
  assert.equal(a.phase, 'start')
  a.step({ ...cold(), throttle: 0.5 })
  assert.equal(a.phase, 'ready')
  for (let n = 0; n < 400; n++) a.step(cold())
  assert.equal(a.phase, 'ready')
})
test('two observations learn unipolar, reversed and limited-travel AUX endpoints', () => {
  for (const [off, on] of [
    [1, -1],
    [0, 1],
    [0, -0.75],
    [-0.81, -0.17],
    [0.63, 0.13],
  ]) {
    const m = defaultMap(0)
    const gp = { axes: [0, 1, 0, 0, off, 0], buttons: buttons() }
    const sample = detent(gp)
    gp.axes[1] = -1
    gp.axes[4] = on
    gp.axes[5] = -0.01
    const found = detectArm(sample, gp, sticks)
    assert.ok(found)
    bindArm(m, found)
    assert.equal(m.operation.arm, 'latch')
    assert.equal(validate(m, 6, 0), '')
    assert.equal(switchLevel(gp, m, 'arm'), 1)
    const bank = new SwitchBank(),
      log: Action[] = []
    const set = (v: number) => {
      gp.axes[4] = v
      bank.sample(gp, m, true, (c) => log.push(c))
    }
    set(on)
    set(on)
    set(off)
    set(on)
    set(on * 0.71 + off * 0.29)
    set(on * 0.65 + off * 0.35)
    set((on + off) / 2)
    set(off)
    set(on)
    assert.deepEqual(log, ['disarm', 'armOn', 'disarm', 'armOn'])
    reverseArm(m)
    assert.equal(switchLevel(gp, m, 'arm'), -1)
    gp.axes[4] = off
    assert.equal(switchLevel(gp, m, 'arm'), 1)
    gp.axes[4] = NaN
    assert.equal(switchLevel(gp, m, 'arm'), -1)
    if (m.armEnds?.kind === 'axis') m.armEnds.off = m.armEnds.on
    assert.ok(validate(m, 6))
  }
})
test('a maintained button can be active low or active high, missing contacts always disarm', () => {
  for (const inverse of [true, false]) {
    const m = defaultMap(1)
    const gp = { axes: [0, 0, 0, 0], buttons: buttons(inverse) }
    const start = detent(gp)
    gp.buttons = buttons(!inverse)
    const binding = detectArm(start, gp, sticks)
    assert.ok(binding)
    bindArm(m, binding)
    assert.equal(validate(m, 4, 1), '')
    assert.equal(switchLevel(gp, m, 'arm'), 1)
    reverseArm(m)
    assert.equal(switchLevel(gp, m, 'arm'), -1)
    gp.buttons = buttons()
    assert.equal(switchLevel(gp, m, 'arm'), -1)
    assert.ok(validate(m, 4, 0))
  }
})
test('pair of contacts reserves both buttons and cannot backfeed a different action', () => {
  const m = defaultMap(4),
    gp = { axes: [0, 0, 0, 0], buttons: buttons(false, true, false, false) }
  const off = detent(gp)
  gp.buttons = buttons(false, false, false, true)
  bindArm(m, detectArm(off, gp, sticks)!)
  assert.equal(validate(m, 4, 4), '')
  assert.equal(sourceLabel(m, 'arm'), 'B1/B3')
  assert.equal(m.buttons.view, -1)
  assert.equal(m.buttons.reset, -1)
  assert.equal(switchLevel(gp, m, 'arm'), 1)
  gp.buttons[1].pressed = true
  assert.equal(switchLevel(gp, m, 'arm'), -1)
  gp.buttons[3].pressed = false
  assert.equal(switchLevel(gp, m, 'arm'), -1)
  reverseArm(m)
  assert.equal(switchLevel(gp, m, 'arm'), 1)
  m.buttons.power = 3
  assert.ok(validate(m, 4, 4))
  m.buttons.power = -1
  assignSource(m, 'pause', 3)
  assert.equal(sourceLabel(m, 'arm'), '')
  assert.equal(m.armEnds, undefined)
  assert.equal(validate(m, 4, 4), '')
})
test('movement on more than one AUX channel is ambiguous, while stick jitter is ignored', () => {
  const gp = { axes: [0, 0, 0, 0, 0, 0], buttons: buttons(false) }
  const start = detent(gp)
  gp.axes = [1, 1, -1, -1, 0.13, -0.16]
  assert.equal(detectArm(start, gp, sticks), undefined)
  gp.axes[4] = 1
  gp.axes[5] = 1
  assert.equal(detectArm(start, gp, sticks), undefined)
  gp.axes[4] = 0
  gp.buttons[0].pressed = true
  assert.equal(detectArm(start, gp, sticks), undefined)
})
