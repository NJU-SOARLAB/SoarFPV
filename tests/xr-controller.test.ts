import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cold } from '../src/sim/aero'
import { frameById } from '../src/sim/fleet'
import { Flight, STEP } from '../src/sim/flight'
import { XRControllers, type XRControlSource, type XRInputContext } from '../src/view/xr/controllers'

function controller(handedness: 'left' | 'right') {
  return {
    handedness,
    targetRayMode: 'tracked-pointer',
    profiles: ['pico-4u', 'generic-trigger-squeeze-thumbstick'],
    gamepad: {
      mapping: 'xr-standard' as const,
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 6 }, () => ({ pressed: false, touched: false, value: 0 })),
    },
  }
}
function rig(id = 'spark5', air = false) {
  const xr = new XRControllers()
  const left = controller('left'),
    right = controller('right')
  const sources = [right, left]
  const ctx: XRInputContext = {
    frame: frameById(id)!,
    phase: air ? 'live' : 'off',
    onGround: !air,
    stick: { ...cold(), throttle: air ? 0.5 : 0 },
  }
  const sample = (dt = 1 / 90) => xr.sample(sources, dt, ctx)
  const enable = () => {
    xr.setEnabled(true)
    return sample()
  }
  const leftPad = left.gamepad,
    rightPad = right.gamepad
  return { xr, ctx, sources, sample, enable, left, right, l: leftPad, r: rightPad }
}

test('XR is opt-in and gaze confirmation never drives the sticks or generates ARM', () => {
  const { xr, sample, r, l, ctx } = rig()
  const initial = structuredClone(ctx.stick)
  r.buttons[4].pressed = true
  l.axes[3] = 1
  assert.equal(sample().sticks, null)
  assert.deepEqual(sample().actions, [])
  assert.ok(xr.select({ targetRayMode: 'gaze' }))
  assert.ok(xr.select({ targetRayMode: 'transient-pointer' }))
  assert.ok(!xr.select({ targetRayMode: 'tracked-pointer' }))
  assert.ok(!xr.select({ targetRayMode: 'screen' }))
  xr.setEnabled(true)
  assert.deepEqual(sample().actions, [])
  xr.setEnabled(false)
  assert.equal(sample().sticks, null)
  assert.deepEqual(ctx.stick, initial)
})

test('XR mode 2 follows handedness and uses only the two thumbstick axes per hand', () => {
  const { enable, sample, l, r, sources } = rig('spark5', true)
  enable()
  l.axes = [-1, 1, 0.54, -1]
  r.axes = [1, -1, -0.54, -1]
  const input = sample().sticks!
  assert.ok(Math.abs(input.yaw - 0.5) < 1e-6 && Math.abs(input.roll + 0.5) < 1e-6)
  assert.equal(input.pitch, -1)
  assert.equal(input.throttle, 1)
  sources.reverse()
  r.axes = [1, -1, 0.04, 1]
  l.axes = [-1, 1, -0.02, 0.02]
  const aft = sample().sticks!
  assert.deepEqual([aft.yaw, aft.roll, aft.pitch, aft.throttle], [0, 0, 1, 0.5])
})

test('XR arming requires a fresh A press at actual low throttle and live A always cuts', () => {
  const { enable, sample, ctx, l, r } = rig()
  enable()
  r.buttons[4].pressed = true
  assert.deepEqual(sample().actions, [])
  l.axes[3] = 1
  assert.deepEqual(sample().actions, [])
  r.buttons[4].pressed = false
  sample()
  r.buttons[4].pressed = true
  const arm = sample()
  assert.deepEqual(arm.actions, ['arm'])
  assert.equal(arm.armThrottle, 0)
  ctx.phase = 'live'
  l.axes[3] = -1
  assert.deepEqual(sample().actions, [])
  r.buttons[4].pressed = false
  sample()
  r.buttons[4].pressed = true
  assert.deepEqual(sample().actions, ['disarm'])
})

test('XR assisted hover and autorotation use collective around midpoint, while bailout preserves pitch', () => {
  const { enable, sample, ctx, r, l } = rig('zen550', true)
  enable()
  for (const phase of ['live', 'hold', 'cut'] as const) {
    ctx.phase = phase
    l.axes[3] = -1
    assert.equal(sample().sticks!.throttle, 1)
    l.axes[3] = 0
    assert.equal(sample().sticks!.throttle, 0.5)
  }
  r.buttons[4].pressed = true
  assert.deepEqual(sample().actions, [])
  r.buttons[4].pressed = false
  ctx.phase = 'hold'
  sample()
  r.buttons[4].pressed = true
  const input = sample()
  assert.deepEqual(input.actions, ['arm'])
  assert.equal(input.armThrottle, 0.5)
  assert.equal(input.sticks!.throttle, 0.5)
})

test('XR incremental throttle holds on release and seeds from an airborne manual handoff', () => {
  const { enable, sample, ctx, xr, l } = rig('spark5', true)
  enable()
  ctx.stick = { ...ctx.stick, assist: false, throttle: 0.36 }
  assert.equal(sample().sticks!.throttle, 0.36)
  l.axes[3] = -1
  for (let i = 0; i < 90; i++) sample()
  l.axes[3] = 0
  assert.ok(Math.abs(sample().sticks!.throttle - 0.76) < 1e-6)
  l.axes[3] = 1
  assert.ok(sample(100).sticks!.throttle > 0.7)
  assert.ok(Number.isFinite(sample(NaN).sticks!.throttle))
  xr.setThrottleMode('absolute')
  assert.equal(sample().sticks!.throttle, 0)
  l.axes[3] = 0
  assert.equal(sample().sticks!.throttle, 0.5)
})

test('XR fixed-wing throttle starts at idle and tiltrotor switches between hover and cruise', () => {
  const { enable, sample, l, ctx } = rig('turbine')
  enable()
  ctx.phase = 'live'
  assert.equal(sample().sticks!.throttle, 0)
  l.axes[3] = -1
  for (let i = 0; i < 90; i++) sample()
  l.axes[3] = 0
  assert.ok(Math.abs(sample().sticks!.throttle - 0.6) < 1e-6)
  const zmo = rig('zmo', true)
  zmo.enable()
  zmo.ctx.stick = { ...zmo.ctx.stick, cruise: true }
  zmo.l.axes[3] = -1
  zmo.sample(0.1)
  zmo.l.axes[3] = 0
  assert.ok(zmo.sample().sticks!.throttle > 0.5)
  zmo.ctx.stick = { ...zmo.ctx.stick, cruise: false }
  assert.equal(zmo.sample().sticks!.throttle, 0.5)
})

test('XR PICO face buttons emit one action per press using the airframe capabilities', () => {
  for (const [id, action] of [
    ['zmo', 'transition'],
    ['turbine', 'gear'],
    ['trainer', 'flaps'],
    ['omninxt', 'sensor'],
  ]) {
    const { enable, sample, l, r } = rig(id, true)
    enable()
    for (const [button, expected] of [
      [l.buttons[4], 'view'],
      [r.buttons[5], 'assist'],
      [l.buttons[5], action],
    ] as const) {
      button.pressed = true
      assert.deepEqual(sample().actions, [expected])
      assert.deepEqual(sample().actions, [])
      button.pressed = false
      sample()
    }
  }
})

test('XR trigger touch, missing pressure and held controls on connect do not fire', () => {
  const { enable, sample, l, r } = rig('spark5', true)
  r.buttons[0].pressed = true
  l.buttons[0].pressed = true
  r.buttons[3].pressed = true
  assert.equal(enable().firing, false)
  for (let i = 0; i < 130; i++) assert.deepEqual(sample().actions, [])
  assert.equal(sample().sticks!.brake, false)
  assert.equal(sample().firing, false)
  r.buttons[0] = { pressed: false, touched: true, value: 0.1 }
  l.buttons[0].pressed = false
  sample()
  r.buttons[0].value = NaN
  assert.equal(sample().firing, false)
  r.buttons[0].value = 0.83
  l.buttons[0].pressed = true
  const live = sample()
  assert.ok(live.firing && live.sticks!.brake)
  r.buttons[0].value = 0.6
  assert.equal(sample().firing, true)
  r.buttons[0].value = 0.29
  assert.equal(sample().firing, false)
})

test('XR two grips recenter once and a short right stick click cannot reset', () => {
  const { enable, sample, l, r } = rig('spark5', true)
  enable()
  l.buttons[1].pressed = true
  assert.deepEqual(sample().actions, [])
  r.buttons[1].pressed = true
  assert.deepEqual(sample().actions, ['recenter'])
  assert.deepEqual(sample().actions, [])
  l.buttons[1].pressed = r.buttons[1].pressed = false
  r.buttons[3].pressed = true
  for (let i = 0; i < 55; i++) assert.deepEqual(sample().actions, [])
  r.buttons[3].pressed = false
  sample()
  r.buttons[3].pressed = true
  const actions = []
  for (let i = 0; i < 200; i++) actions.push(...sample().actions)
  assert.deepEqual(actions, ['reset'])
})

test('XR pause suppresses conflicting arm and held switches on resume', () => {
  const { enable, sample, l, r, ctx } = rig()
  enable()
  l.axes[3] = 1
  r.buttons[4].pressed = l.buttons[3].pressed = true
  assert.deepEqual(sample().actions, ['pause'])
  ctx.paused = true
  r.buttons[5].pressed = true
  l.buttons[3].pressed = false
  assert.deepEqual(sample().actions, [])
  l.buttons[3].pressed = true
  assert.deepEqual(sample().actions, ['pause'])
  ctx.paused = false
  assert.deepEqual(sample().actions, [])
})

test('XR disconnect drops stale input once and the airborne replacement must center and release', () => {
  const { enable, sample, l, r, ctx, xr, left, right } = rig('spark5', true)
  enable()
  l.axes[3] = -1
  r.axes[2] = -1
  assert.equal(sample().sticks!.roll, -1)
  const lost = xr.sample([left], 0.01, ctx)
  assert.ok(lost.lost && !lost.connected)
  assert.equal(lost.armThrottle, 1)
  assert.equal(lost.sticks!.throttle, 0.5)
  assert.equal(lost.sticks!.roll, 0)
  assert.ok(!xr.sample([], 0.01, ctx).lost)
  r.buttons[4].pressed = true
  const replacement = xr.sample([left, right], 0.01, ctx)
  assert.deepEqual(replacement.actions, [])
  assert.equal(replacement.sticks!.roll, 0)
  l.axes[3] = r.axes[2] = 0
  assert.deepEqual(sample().actions, [])
  r.buttons[4].pressed = false
  sample()
  r.buttons[4].pressed = true
  assert.deepEqual(sample().actions, ['disarm'])
})

test('XR ignores hands, gaze, non-XR pads, touchpad-only and malformed sources', () => {
  const { enable, xr, left, right, ctx } = rig()
  enable()
  const invalid: XRControlSource[] = [
    { ...right, gamepad: null },
    { ...right, hand: {} },
    { ...right, targetRayMode: 'gaze' },
    { ...right, gamepad: { ...right.gamepad, mapping: 'standard' } },
    { ...right, gamepad: { ...right.gamepad, connected: false } },
    { ...right, gamepad: { ...right.gamepad, axes: [1, 1] } },
    { ...right, gamepad: { ...right.gamepad, axes: [0, 0, NaN, 0] } },
  ]
  const input = xr.sample([left, ...invalid], 0.01, ctx)
  assert.ok(!input.connected)
  assert.equal(input.sticks?.throttle, 0)
  assert.deepEqual(input.actions, [])
})

test('XR replacement with held A or reset waits for release and a new press', () => {
  const { enable, xr, left, ctx } = rig()
  enable()
  const replacement = controller('right')
  const next = () => xr.sample([left, replacement], 1 / 60, ctx)
  left.gamepad.axes[3] = 1
  replacement.gamepad.buttons[4].pressed = true
  replacement.gamepad.buttons[3].pressed = true
  for (let i = 0; i < 80; i++) assert.deepEqual(next().actions, [])
  replacement.gamepad.buttons[3].pressed = replacement.gamepad.buttons[4].pressed = false
  next()
  replacement.gamepad.buttons[4].pressed = true
  assert.deepEqual(next().actions, ['arm'])
  xr.reset()
  assert.deepEqual(next().actions, [])
})

test('XR excludes held triggers across pause and grip gestures until released', () => {
  const { enable, sample, l, r, ctx } = rig('spark5', true)
  enable()
  r.buttons[0].pressed = true
  ctx.paused = true
  sample()
  ctx.paused = false
  assert.ok(!sample().firing)
  r.buttons[0].pressed = false
  sample()
  r.buttons[0].pressed = true
  l.buttons[1].pressed = r.buttons[1].pressed = true
  assert.deepEqual(sample().actions, ['recenter'])
  l.buttons[1].pressed = r.buttons[1].pressed = false
  assert.ok(!sample().firing)
  r.buttons[0].pressed = false
  sample()
  r.buttons[0].pressed = true
  assert.ok(sample().firing)
})

test('XR rejects asymmetric or out-of-range input and never arms on a chord', () => {
  const { enable, xr, left, right, l, r, sample, ctx } = rig()
  enable()
  assert.equal(xr.sample([left, { ...right, gamepad: l }], 0.01, ctx).connected, false)
  l.axes[3] = 9
  assert.equal(sample().connected, false)
  l.axes[3] = 1
  sample()
  r.buttons[0].pressed = true
  sample()
  r.buttons[4].pressed = true
  assert.deepEqual(sample().actions, [])
  r.buttons[0].pressed = false
  assert.deepEqual(sample().actions, [])
})

test('XR forward stick flies forward and releasing the climb axis restores an assisted hover', () => {
  const { ctx, enable, sample, l, r } = rig('spark5', true)
  const ship = new Flight(ctx.frame, {
    height: () => 0,
    elevation: 0,
    indoor: false,
    windAt: (_p, _t, v) => v.setScalar(0),
    collision: () => null,
  }).launch(30, 0)
  enable()
  l.axes[3] = -0.6
  r.axes[3] = -0.4
  for (let i = 0; i < 1 / STEP; i++) ship.step(sample(STEP).sticks!)
  assert.ok(ship.vel.z < -0.4 && ship.vel.y > 1)
  l.axes[3] = r.axes[3] = 0
  for (let i = 0; i < 2 / STEP; i++) ship.step(sample(STEP).sticks!)
  assert.ok(Math.abs(ship.vel.y) < 0.15)
})

test('airborne replacement reports connection separately from readiness and will not resume before centring', () => {
  const { ctx, enable, sample, xr, left, l, r } = rig('spark5', true)
  assert.ok(enable().ready)
  ctx.paused = true
  assert.ok(!xr.sample([left], 0.01, ctx).ready)
  r.axes[2] = 0.9
  const replacement = sample()
  assert.ok(replacement.connected && !replacement.ready)
  l.buttons[3].pressed = true
  assert.deepEqual(sample().actions, [])
  r.axes[2] = 0
  const centered = sample()
  assert.ok(centered.ready)
  assert.deepEqual(centered.actions, [])
  l.buttons[3].pressed = false
  sample()
  l.buttons[3].pressed = true
  assert.deepEqual(sample().actions, ['pause'])
})
