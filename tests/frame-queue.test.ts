import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FrameQueue } from '../src/view/frame-queue'

function fence() {
  let resolve!: () => void, reject!: (err: Error) => void
  const promise = new Promise<void>((accept, fail) => {
    resolve = accept
    reject = fail
  })
  return { resolve, reject, promise }
}

test('fences bound queue depth, including device loss and out-of-order callbacks', async () => {
  const q = new FrameQueue(),
    first = fence(),
    second = fence()
  q.submit({ onSubmittedWorkDone: () => first.promise }, 0)
  assert.equal(q.busy, false)
  q.submit({ onSubmittedWorkDone: () => second.promise }, 10)
  assert.equal(q.busy, true)
  second.reject(new Error('lost'))
  await Promise.resolve()
  assert.equal(q.busy, false)
  const next = q.next
  first.resolve()
  await next
  assert.equal(q.next, undefined)
})

test('FPS is a wall-clock ratio and includes the long frames', async () => {
  const q = new FrameQueue()
  for (const t of [0, 1, 2, 3, 4, 500]) {
    q.submit({ onSubmittedWorkDone: () => Promise.resolve() }, t)
    await q.next
  }
  assert.equal(q.fps, 10)
  q.reset()
  assert.equal(q.fps, 0)
})

test('optional frame history wraps and keeps real stalls in its 95th percentile', async () => {
  const q = new FrameQueue()
  let t = 0
  const push = async (dt: number, enabled = true) => {
    q.submit({ onSubmittedWorkDone: () => Promise.resolve() }, (t += dt), enabled)
    await q.next
  }
  await push(1)
  for (let i = 0; i < 160; i++) await push(25)
  for (let i = 0; i < 10; i++) await push(50)
  assert.equal(q.size, 120)
  assert.equal(q.interval(109), 25)
  assert.equal(q.interval(110), 50)
  assert.equal(q.interval(119), 50)
  assert.equal(q.p95, 50)
  await push(50, false)
  assert.equal(q.size, 0)
  assert.equal(q.p95, 0)
  await push(3200)
  await push(10)
  assert.equal(q.interval(0), 10)
  q.reset()
  assert.equal(q.size, 0)
  assert.equal(q.p95, 0)
})

test('GPU diagnostic is asynchronous, throttled and ignores samples that predate a lens change', async () => {
  const q = new FrameQueue()
  assert.ok(q.beginProbe(0))
  assert.equal(q.beginProbe(700), false)
  q.endProbe(Promise.resolve({ delta: 4.5 }))
  await Promise.resolve()
  assert.equal(q.gpuMs, 4.5)
  assert.equal(q.beginProbe(110), false)
  assert.ok(q.beginProbe(200))
  q.endProbe(Promise.resolve({ delta: 22 }))
  q.reset()
  await Promise.resolve()
  assert.equal(q.gpuMs, 0)
  assert.ok(q.beginProbe(205))
  q.endProbe(Promise.reject(new Error('lost')))
  await Promise.resolve()
  assert.equal(q.gpuMs, 0)
  assert.ok(q.beginProbe(400))
  q.endProbe(Promise.resolve(null))
})
