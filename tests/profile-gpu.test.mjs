import assert from 'node:assert/strict'
import test from 'node:test'
import { GPUTimer, WebGPUBackend } from 'three/webgpu'
import Backend from 'three/src/renderers/common/Backend.js'
import Info from 'three/src/renderers/common/Info.js'
import RenderContext from 'three/src/renderers/common/RenderContext.js'
import TimestampQueryPool from 'three/src/renderers/common/TimestampQueryPool.js'
import WebGPUTimestampQueryPool from 'three/src/renderers/webgpu/utils/WebGPUTimestampQueryPool.js'
import { profileGPU } from '../tools/profile-gpu.mjs'

// Exercise r188's real timer retention, descriptor allocation and nanosecond
// conversion. Only the timestamp hardware and asynchronous readback are mocked.
class Pool extends TimestampQueryPool {
  querySet = {}
  queryTimers = new Map()
  currentQueryIndex = 0
  readings = []
  readbacks = 0
  allocateQueries = WebGPUTimestampQueryPool.prototype.allocateQueries
  getDuration = WebGPUTimestampQueryPool.prototype.getDuration
  resolveQueries() {
    this.readbacks++
    for (const [offset, timers] of this.queryTimers) {
      const reading = this.readings[offset / 2]
      if (reading) {
        const [start, end] = reading.map((ms) => BigInt(Math.round(1e6 * ms)))
        for (const t of timers) {
          if (t.begin === null || t.begin > start) t.begin = start
          if (t.finish === null || t.finish < end) t.finish = end
        }
      }
      this._releaseTimers(timers, !reading)
    }
    this.queryTimers.clear()
    this.readings.length = this.currentQueryIndex = 0
  }
}

class TestBackend extends Backend {
  isWebGPUBackend = true
  supported = true
  get hasTimestamp() {
    return this.supported
  }
  createTimestampQueryPool() {
    return new Pool()
  }
  initTimestampQuery(context, descriptor) {
    return WebGPUBackend.prototype.initTimestampQuery.call(this, context, descriptor)
  }
}

function fixture(supported = true) {
  const backend = new TestBackend()
  backend.supported = supported
  const info = new Info()
  const game = { renderer: { backend, info, frameAutoUpdate: true, samples: 0, _initialized: true }, scene: {} }
  const passes = profileGPU(game)
  const submit = (context, reading, scene = game.scene) => {
    if (context.isRenderContext) info.beginRender(scene, context.camera, context.renderTarget, 0, 0)
    else info.beginCompute(context)
    const descriptor = { label: context.isRenderContext ? '' : 'computeGroup_undefined' }
    backend.initTimestampQuery(context, descriptor)
    const writes = descriptor.timestampWrites
    if (supported) {
      const pool = backend.timestampQueryPool
      assert.equal(writes.querySet, pool.querySet)
      assert.equal(writes.beginningOfPassWriteIndex, pool.readings.length * 2)
      assert.equal(writes.endOfPassWriteIndex, writes.beginningOfPassWriteIndex + 1)
      pool.readings.push(reading)
    } else assert.equal(writes, undefined)
    if (context.isRenderContext) info.finishRender()
    else info.finishCompute()
  }
  return { game, backend, passes, submit }
}

function target(width, height, name, sampleCount = 1) {
  return Object.assign(new RenderContext(), { width, height, sampleCount, textures: name ? [{ name }] : null })
}

test('pass timestamps share the outer query pairs even when nested shadow work executes first', async () => {
  const { game, backend, passes, submit } = fixture()
  const timer = new GPUTimer(game.renderer)
  const draw = new GPUTimer(game.renderer)
  const original = backend.initTimestampQuery
  const compute = [{ name: 'Reset indirect draws' }, { name: 'Compact visible instances' }]
  timer.begin()
  passes.begin()
  submit([...compute, ...compute], [1, 1.35])
  draw.begin()
  submit(target(1920, 1080, 'output', 4), [3, 6.5])
  const shadow = target(2048, 2048, '')
  shadow.textures = []
  shadow.depthTexture = { name: 'Shadow / Depth' }
  submit(shadow, [1.7, 2.7], { name: 'Shadow Map / ID 12' })
  const done = passes.end()
  const pool = backend.timestampQueryPool
  assert.equal(backend.initTimestampQuery, original)
  assert.ok(!Object.hasOwn(backend, 'initTimestampQuery'))
  assert.equal(pool.currentQueryIndex, 6)
  assert.equal(pool.timers.size, 2)
  assert.equal(pool.readbacks, 0)
  const outer = timer.end(),
    drawing = draw.end()
  backend.resolveTimestamps()
  await done
  assert.equal((await outer).delta, 5.5)
  assert.equal((await drawing).delta, 4.8)
  const result = passes.result()
  assert.equal(result.completeFrames, 1)
  assert.equal(result.frameSumMs.p50, 4.85)
  const [c, main, sun] = result.passes
  assert.equal(c.name, 'Reset indirect draws + Compact visible instances')
  assert.equal(c.nodes, 4)
  assert.equal(c.ms.p50, 0.35)
  assert.equal(main.name, 'Scene')
  assert.equal(main.samples, 4)
  assert.equal(main.pixels, 1920 * 1080)
  assert.equal(main.ms.p50, 3.5)
  assert.equal(sun.target, 'Shadow / Depth')
  assert.equal(sun.ms.p50, 1)
  assert.equal(pool.readbacks, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result)
  passes.dispose()
  assert.deepEqual(passes.result(), result)
})

test('overlapping readbacks snapshot reused fullscreen labels, dimensions and repeated occurrences', async () => {
  const { backend, passes, submit } = fixture()
  const quad = { name: '' }
  const rt = target(480, 270, 'Unreal Bloom / Horizontal 0')
  rt.fullscreenPass = true
  const jobs = []
  for (let i = 0; i <= 20; i++) {
    passes.begin()
    quad.name = 'Bloom / Blur / Mip 0 / Horizontal'
    submit(rt, [0, i], quad)
    quad.name = 'Bloom / Composite'
    submit(rt, [0, 0.07], quad)
    submit(rt, [0, 0.01], quad)
    quad.name = 'Render Pipeline'
    submit(target(1920, 1080, ''), [21, 23], quad)
    jobs.push(passes.end())
  }
  rt.width = 1
  rt.textures[0].name = 'mutated'
  quad.name = 'later call'
  assert.equal(backend.timestampQueryPool.readbacks, 0)
  backend.resolveTimestamps()
  await Promise.all(jobs)
  const { frames, completeFrames, passes: rows } = passes.result()
  assert.equal(frames, 21)
  assert.equal(completeFrames, 21)
  assert.equal(rows.length, 4)
  assert.equal(rows[0].name, 'Bloom / Blur / Mip 0 / Horizontal')
  assert.equal(rows[0].width, 480)
  assert.equal(rows[0].target, 'Unreal Bloom / Horizontal 0')
  assert.deepEqual(rows[0].ms, { p50: 10, p95: 19, max: 20 })
  assert.equal(rows[1].name, 'Bloom / Composite')
  assert.equal(rows[2].occurrence, 2)
  assert.equal(rows[2].ms.p50, 0.01)
  assert.equal(rows[3].target, 'Canvas')
  assert.equal(rows[3].samples, 1)
  passes.dispose()
})

test('frame sums include zero durations, exclude incomplete frames, and use per-frame totals', async () => {
  const { game, backend, passes, submit } = fixture()
  game.renderer.frameAutoUpdate = false
  for (const [a, b] of [
    [4, 1],
    [2, 5],
    [3, 0],
    [100, null],
  ]) {
    passes.begin()
    submit({ name: 'Cull' }, [1, a + 1])
    submit(target(100, 100, 'output'), b === null ? null : [102, b + 102])
    await passes.end()
  }
  const result = passes.result()
  assert.equal(backend.timestampQueryPool.readbacks, 4)
  assert.equal(result.frames, 4)
  assert.equal(result.completeFrames, 3)
  assert.equal(result.missing, 1)
  assert.deepEqual(result.frameSumMs, { p50: 5, p95: 5, max: 7 })
  assert.equal(result.passes[1].count, 4)
  assert.equal(result.passes[1].timed, 3)
  passes.dispose()
})

test('a device without timestamp-query keeps pass inventory with null timings', async () => {
  const { backend, passes, submit } = fixture(false)
  passes.begin()
  submit(target(640, 360, 'GTAO / AO'), null, {})
  await passes.end()
  assert.equal(backend.timestampQueryPool, null)
  assert.equal(passes.result().supported, false)
  assert.equal(passes.result().frameSumMs.p50, null)
  assert.equal(passes.result().passes[0].ms.p95, null)
  assert.equal(passes.result().passes[0].name, 'GTAO / AO')
  passes.dispose()
})

test('disposing after a render error restores the exact instance descriptor and leaves the prototype alone', () => {
  const { backend, passes } = fixture()
  const original = TestBackend.prototype.initTimestampQuery
  const fail = function (ctx, descriptor) {
    original.call(this, ctx, descriptor)
    throw Error('renderer failed')
  }
  Object.defineProperty(backend, 'initTimestampQuery', { value: fail, writable: true, configurable: true })
  const descriptor = Object.getOwnPropertyDescriptor(backend, 'initTimestampQuery')
  passes.begin()
  assert.equal(TestBackend.prototype.initTimestampQuery, original)
  assert.throws(() => backend.initTimestampQuery({ name: 'Cull' }, {}), /renderer failed/)
  assert.equal(backend.timestampQueryPool.timers.size, 0)
  passes.dispose()
  passes.dispose()
  assert.deepEqual(Object.getOwnPropertyDescriptor(backend, 'initTimestampQuery'), descriptor)
  backend.resolveTimestamps()
})

test('non-sampled calls pass through unchanged and no queries are allocated for an empty frame', async () => {
  const { backend, passes, submit } = fixture()
  const untouched = backend.initTimestampQuery
  const context = target(1024, 512, 'output')
  const descriptor = {}
  backend.initTimestampQuery(context, descriptor)
  assert.equal(descriptor.timestampWrites, undefined)
  passes.begin()
  await passes.end()
  assert.equal(backend.timestampQueryPool, null)
  assert.equal(backend.initTimestampQuery, untouched)
  passes.begin()
  submit(context, [10, 11])
  const pending = passes.end()
  const after = {}
  backend.initTimestampQuery(context, after)
  assert.equal(after.timestampWrites, undefined)
  backend.resolveTimestamps()
  await pending
  const result = passes.result()
  assert.equal(result.frames, 2)
  assert.equal(result.completeFrames, 1)
  assert.equal(result.frameSumMs.p50, 1)
  assert.equal(result.passes[0].count, 1)
  passes.dispose()
})
