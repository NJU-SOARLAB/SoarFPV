import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera } from 'three'
import { XRRig } from '../src/view/xr/rig.ts'
import { checkPixels, measure, settings, viewer } from '../tools/benchmark-xr.mjs'

test('XR dimensions describe each eye and the queue never exceeds the game limit', () => {
  const defaults = settings({}, [])
  assert.equal(defaults.width, 2160)
  assert.equal(defaults.height, 2160)
  assert.equal(defaults.inFlight, 2)
  const config = settings({ WIDTH: '1800', HEIGHT: '1920', IN_FLIGHT: '1' }, ['metro'])
  assert.deepEqual(config.sites, ['metro'])
  assert.equal(config.width, 1800)
  assert.equal(config.height, 1920)
  assert.equal(config.inFlight, 1)
  for (const [key, value] of Object.entries({ WIDTH: 0, HEIGHT: -1, WARMUP: 0, FRAMES: 2.5, IN_FLIGHT: 3 }))
    assert.throws(() => settings({ [key]: value }, []), new RegExp(key))
})

test('controlled poses drive the production stereo rig and turn while maintaining a 64 mm baseline', () => {
  const camera = new PerspectiveCamera(90, 1, 0.025, 3200)
  const rig = new XRRig()
  const at = viewer(1800, 1920, camera.near, camera.far)
  const left = [0, 0, 1800, 1920],
    right = [1800, 0, 1800, 1920]
  let turn = 0
  for (let i = 0; i < 240; i++) {
    assert.ok(rig.update(camera, at(i / 120), left, right, 0.08))
    assert.ok(Math.abs(rig.left.position.distanceTo(rig.right.position) - 0.064) < 1e-6)
    assert.ok(Math.abs(rig.left.aspect - 1800 / 1920) < 1e-6)
    assert.ok(Math.abs(rig.right.near - camera.near) < 1e-6)
    turn = Math.max(turn, rig.head.quaternion.angleTo(camera.quaternion))
  }
  assert.ok(turn > 0.44)
})

test('stereo probe ignores pitch padding and rejects duplicate, blank and missing eye images', () => {
  const row = 256
  const data = new Uint8Array(4 * row)
  for (let i = 0; i < 4; i++) {
    data.set([20, 20, 20, 255, 180, 180, 180, 255], i * row)
    data.fill(i * 78, i * row + 8, (i + 1) * row)
  }
  const probe = () => checkPixels(data, 2, row, 2)
  assert.throws(probe, /disparity/)
  data.set([50, 50, 50], 3 * row)
  const measured = probe()
  assert.equal(measured.pixelsPerEye, 4)
  assert.equal(measured.changedPixels, 1)
  assert.equal(measured.meanAbsRgb, 7.5)
  for (let i = 1; i < 4; i += 2) data.set([0, 0, 0, 255, 0, 0, 0, 255], i * row)
  assert.throws(probe, /blank/)
  data[row + 3] = 0
  assert.throws(probe, /Incomplete/)
})

test('wall throughput excludes warmup and includes the last outstanding GPU pair', async () => {
  for (const inFlight of [1, 2]) {
    let now = 0,
      peak = 0
    const completions = [100] // warmup is deliberately slow
    const retire = () => {
      now = Math.max(now, completions.shift())
    }
    const slots = {
      get busy() {
        return completions.length === 2
      },
      get next() {
        retire()
        return Promise.resolve()
      },
    }
    const queue = {
      async onSubmittedWorkDone() {
        while (completions.length) retire()
      },
    }
    const draw = () => {
      now += 2 // CPU cost
      completions.push(Math.max(completions.at(-1) ?? 0, now) + 6) // serial GPU cost
      peak = Math.max(peak, completions.length)
    }
    const result = await measure({ frames: 5, inFlight }, queue, slots, draw, () => now)
    assert.equal(completions.length, 0)
    assert.equal(peak, inFlight)
    assert.equal(result.cpuMs.p50, 2)
    assert.equal(result.frameMs.p50, inFlight === 1 ? 8 : 6)
    assert.equal(result.frameMs.p95, inFlight === 1 ? 8 : 6)
    assert.equal(result.wallMs, inFlight === 1 ? 40 : 32)
    assert.equal(result.drainMs, inFlight === 1 ? 6 : 10)
    assert.equal(result.completedPairsPerSecond, 5000 / result.wallMs)
  }
})
