import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { fleet } from '../src/sim/fleet'
import { packReading, climbText, Variometer, varioCue } from '../src/sim/telemetry'
import { fmtTime } from '../src/sim/mission'
import { level } from '../src/sim/flight'
import { DEG } from '../src/sim/math'
import { ladder, projectTrack } from '../src/view/navigation'
test('power, voltage drop and usable pack energy are coherent across the electric fleet', () => {
  for (const f of fleet) {
    if (!f.cells) {
      assert.equal(packReading(f, 1, 0), null)
      continue
    }
    let previous = 0
    for (let t = 0; t <= 10; t++) {
      const rest = packReading(f, t / 10, 0, false)!
      const load = packReading(f, t / 10, f.power)!
      assert.ok(rest.voltage > previous && rest.voltage <= f.cells * 4.201)
      assert.ok(load.voltage <= rest.voltage && load.voltage > 0)
      assert.equal(rest.current, 0)
      if (t) assert.ok(Math.abs(load.voltage * load.current - (f.power + 4)) < 1e-7)
      else assert.equal(load.current, 0)
      assert.ok(Math.abs(load.usedWh - (1 - t / 10) * f.capacity) < 1e-6)
      previous = rest.voltage
    }
  }
})
test('FPV attitude ladder stays on the projected horizon and hides behind the camera', () => {
  const cam = new PerspectiveCamera(70, 1.8, 0.02, 8000)
  cam.position.set(122, 5, 78)
  for (const bank of [-157, -37, 0, 28, 165]) {
    cam.quaternion.copy(level(0.38, 0.21, bank * DEG))
    cam.updateMatrixWorld()
    const a = ladder(bank * DEG, 0.21, cam.fov, 800)
    for (const side of [-0.33, 0.33]) {
      const p = new Vector3(Math.sin(0.38 + side), 0, -Math.cos(0.38 + side))
      p.addVectors(cam.position, p).project(cam)
      const cross = -p.x * 720 * Math.sin(a.rotation) - p.y * 400 * Math.cos(a.rotation)
      assert.ok(Math.abs(cross - a.at(0)!) < 0.001)
    }
  }
  assert.equal(ladder(0, 88 * DEG, 70, 800).at(0), undefined)
})
test('FPV vector responds to mount tilt and drift, independent of lens position', () => {
  const cam = new PerspectiveCamera(80, 1.6, 0.01, 5000)
  const scratch = new Vector3()
  cam.quaternion.copy(level(0, 20 * DEG))
  cam.position.set(1704, 228, -902)
  cam.updateMatrixWorld()
  assert.ok(projectTrack(new Vector3(1, 0, -10), cam, scratch))
  assert.ok(scratch.x > 0 && scratch.y < 0)
  assert.equal(projectTrack(new Vector3(0, 0, 4), cam, scratch), false)
  assert.equal(projectTrack(new Vector3(0, 0, -0.3), cam, scratch), false)
})
test('stopwatch rolls over minutes and neutral vertical rate has no negative zero', () => {
  assert.equal(fmtTime(59.9999), '01:00.00')
  assert.equal(fmtTime(120.012), '02:00.01')
  assert.equal(climbText(-0.009), '0.0 m/s')
  assert.equal(climbText(0.22), '+0.2 m/s')
})

test('total energy removes a speed-for-height pull-up, tracks climb and suppresses quiet glide tones', () => {
  const vario = new Variometer()
  const g = 9.80665
  for (let n = 0; n <= 600; n++) {
    const h = n / 120
    assert.ok(Math.abs(vario.sample(h, 14 ** 2 - 2 * g * h, 1 / 120)) < 1e-6)
  }
  vario.reset()
  for (let n = 0; n <= 600; n++) vario.sample(n / 60, 81, 1 / 120)
  assert.ok(Math.abs(vario.rate - 2) < 0.01)
  assert.ok(varioCue(3)!.frequency > varioCue(0.5)!.frequency)
  assert.ok(varioCue(3)!.period < varioCue(0.5)!.period)
  assert.ok(varioCue(-2)!.frequency < varioCue(0.5)!.frequency)
  assert.equal(varioCue(-0.35), undefined)
  assert.equal(varioCue(0.04), undefined)
})
