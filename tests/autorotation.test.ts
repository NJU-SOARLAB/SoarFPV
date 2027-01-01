import assert from 'node:assert/strict'
import test from 'node:test'
import { attitude, cold, Dynamics, G, neutral } from '../src/sim/aero'
import { rotorEnergy } from '../src/sim/autorotation'
import { fleet } from '../src/sim/fleet'
import { Flight, level, STEP, type Airspace, type Controls } from '../src/sim/flight'
import { track } from '../src/sim/math'
import { collectivePosition, preset, tuneSticks } from '../src/sim/rates'

const flat: Airspace = {
  height: () => 0,
  windAt: (_p, _t, v) => v.setScalar(0),
  collision: () => null,
  elevation: 0,
  indoor: false,
}

function fly(a: Flight, s: Controls, seconds: number) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) a.step(s)
}

for (const f of fleet.filter((f) => f.kind === 'heli')) {
  const hover = () => new Flight(f, flat).launch(40 + f.clearance, 0)
  const center = neutral(f)
  const flareHeight = f.id === 'zen700' ? 6 : 5

  test(f.id + ' exchanges energy with airflow through the disk, including in an aft cyclic flare', () => {
    const sample = (vertical: number, forward: number, cyclic = 0) => {
      const d = new Dynamics(f)
      d.onGround = false
      d.clearance = 40
      d.rotor = 0.65
      d.surfaces.x = cyclic
      d.bodyAir.set(0, vertical, -forward)
      d.update({ ...center, assist: false, collective: 0, pitch: cyclic ? 1 : 0 }, STEP)
      assert.equal(d.power, 0)
      return d
    }
    const still = sample(0, 0)
    const sink = sample(-11, 0)
    const fast = sample(0, 35)
    const flare = sample(0, 35, 0.22)
    assert.ok(still.rotor < 0.65 && fast.rotor < 0.65)
    assert.ok(sink.rotor > 0.65 && sink.thrust > 0)
    assert.ok(flare.rotor > 0.65 && flare.force.z > fast.force.z)
  })

  test(f.id + ' hold and battery cutoff support a pilot-timed power-off landing', () => {
    for (const height of [30, 40, 50]) {
      const a = new Flight(f, flat).launch(height + f.clearance, 0)
      if (height === 50) a.dyn.energy = 0
      else a.disarm()
      const s = neutral(f)
      const mechanical = () => f.mass * (G * a.agl + 0.5 * a.vel.lengthSq()) + rotorEnergy(f, a.dyn.rotor)
      let rpmAtPull = 0
      for (let i = 0; i < 15 / STEP && !a.dyn.onGround && !a.fault; i++) {
        if (!rpmAtPull && a.agl < flareHeight) {
          assert.ok(a.vel.y < -5 && a.vel.y > -10)
          rpmAtPull = a.dyn.rotor
        }
        // W from a centered keyboard stick, including the input lag.
        s.throttle = track(s.throttle, rpmAtPull ? 0.726 : 0.5, STEP, 0.098)
        const battery = a.dyn.energy
        const energy = mechanical()
        a.step(s)
        assert.equal(a.dyn.power, 0)
        assert.ok(a.dyn.energy <= battery)
        assert.ok(mechanical() < energy)
      }
      assert.equal(a.fault, '')
      assert.equal(a.phase, height === 50 ? 'cut' : 'hold')
      assert.ok(a.dyn.onGround && a.touchdown > 0 && a.touchdown < 2)
      assert.ok(rpmAtPull > 0.75 && rpmAtPull < 1)
      assert.ok(a.dyn.rotor > 0.4 && a.dyn.rotor < rpmAtPull)
      const touchdown = a.dyn.rotor
      fly(a, center, 1)
      assert.ok(a.dyn.onGround && a.dyn.rotor > 0 && a.dyn.rotor < touchdown)
    }
  })

  test(f.id + ' neither centered controls nor an early pull can arrest the descent indefinitely', () => {
    for (const throttle of [0.5, 0.726]) {
      const a = hover()
      a.disarm()
      fly(a, { ...center, throttle }, 15)
      assert.equal(a.fault, '着陆下沉过快')
      assert.ok(a.touchdown > 2.7)
    }
  })

  test(f.id + ' hold retains cyclic and tail control and the governor restarts without a speed step', () => {
    const a = hover()
    a.disarm()
    fly(a, { ...center, pitch: 0.35, roll: 0.45, yaw: 0.22 }, 0.75)
    const { pitch, roll, heading } = attitude(a.q)
    assert.ok(pitch > 0.08 && roll > 0.1 && heading > 0.1)
    fly(a, center, 2)
    const r = a.dyn.rotor
    assert.ok(r < 0.95 && a.vel.y < -5)
    assert.ok(a.quickArm(0.62))
    assert.equal(a.dyn.rotor, r)
    for (let i = 0; i < 5 / STEP; i++) {
      const before = a.dyn.rotor
      a.step({ ...center, throttle: 0.62 })
      assert.ok(Math.abs(a.dyn.rotor - before) < 0.01)
      assert.ok(a.dyn.power >= 0 && a.dyn.power <= f.power + 1e-8)
    }
    assert.equal(a.phase, 'live')
    assert.ok(a.dyn.rotor > 0.98 && a.dyn.power > 0 && a.vel.y > 1)
  })

  test(f.id + ' a ground shutdown coasts to rest and cannot spin up without power', () => {
    const a = new Flight(f, flat)
    assert.ok(a.quickArm(0))
    const low = cold()
    fly(a, low, 6)
    assert.ok(a.dyn.rotor > 0.97)
    a.disarm()
    for (let i = 0; i < 60 / STEP && a.dyn.rotor; i++) {
      const before = a.dyn.rotor
      a.step(low)
      assert.ok(a.dyn.onGround && a.dyn.rotor < before && a.dyn.rotor >= 0)
      assert.equal(a.dyn.power, 0)
    }
    assert.equal(a.dyn.rotor, 0)
    fly(a, { ...center, throttle: 1 }, 1)
    assert.equal(a.dyn.rotor, 0)
    assert.equal(a.dyn.thrust, 0)
    assert.equal(a.agl, 0)
  })

  test(f.id + ' manual pitch curve remains active through hold and the final collective pull', () => {
    const a = hover()
    const tune = preset(f)
    const low = collectivePosition(2, tune.collective)
    a.disarm()
    const startPull = f.aerobatic ? 7.5 : f.id === 'zen700' ? 11.5 : 9
    let throttle = low
    for (let i = 0; i < 15 / STEP && !a.dyn.onGround && !a.fault; i++) {
      // Manual W advances the transmitter at 40% travel per second.
      if (a.agl < startPull) throttle = Math.min(1, throttle + 0.4 * STEP)
      a.step(tuneSticks({ ...center, assist: false, throttle }, f, tune))
    }
    assert.equal(a.fault, '')
    assert.ok(a.dyn.onGround && a.touchdown > 0 && a.touchdown < 2.7)
    assert.ok(a.dyn.collective > 0.8 && a.dyn.power === 0)
  })

  if (f.aerobatic)
    test(f.id + ' windmills inverted and can arrest sink with negative pitch', () => {
      const a = hover()
      a.q.copy(level(0, 0, Math.PI))
      a.dyn.collective *= -1
      a.disarm()
      const t = preset(f)
      const manual = (throttle: number) => tuneSticks({ ...center, assist: false, throttle }, f, t)
      fly(a, manual(0.5), 3)
      const r = a.dyn.rotor
      const descent = a.vel.y
      assert.ok(descent < -6 && a.dyn.thrust < 0)
      fly(a, manual(0), 0.75)
      assert.ok(a.dyn.collective < -0.8 && a.vel.y > descent + 4)
      assert.ok(a.dyn.power === 0 && a.dyn.rotor < r)
      assert.ok(Math.abs(attitude(a.q).roll) > 3.1)
    })
}
