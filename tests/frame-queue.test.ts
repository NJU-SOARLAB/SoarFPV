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
