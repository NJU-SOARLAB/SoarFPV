// At 120 Hz the optional history holds 30 seconds in 14 KiB. The HUD
// continues to use just its latest 120 intervals.
const capacity = 3600
const milliseconds = (n: number) => Math.round(n * 1000) / 1000

export class FrameHistory {
  private values?: Float32Array
  private cursor = 0
  count = 0
  reset() {
    this.cursor = this.count = 0
  }
  push(ms: number) {
    if (!(ms > 0 && Number.isFinite(ms))) return
    this.values ??= new Float32Array(capacity)
    this.values[this.cursor] = ms
    this.cursor = (this.cursor + 1) % capacity
    this.count = Math.min(this.count + 1, capacity)
  }
  at(index: number) {
    return this.values![(this.cursor - this.count + index + capacity) % capacity]
  }
  // Build a chronological copy only on pause or XR exit. Skipped callbacks
  // stay in the duration between consecutive submissions.
  report() {
    if (!this.count) return null
    const sorted = this.values!.slice(0, this.count).sort()
    const percentile = (p: number) => milliseconds(sorted[Math.floor((this.count - 1) * p)])
    let total = 0,
      over = 0
    const intervalsMs = Array.from({ length: this.count }, (_, i) => {
      const dt = this.at(i)
      total += dt
      if (dt > 1000 / 120) over++
      return milliseconds(dt)
    })
    return {
      capacity,
      count: this.count,
      durationMs: milliseconds(total),
      fps: Math.round((this.count * 100000) / total) / 100,
      p50Ms: percentile(0.5),
      p95Ms: percentile(0.95),
      maxMs: percentile(1),
      over120HzBudget: over,
      intervalsMs,
    }
  }
}

// Keep submitted work bounded when display pacing is disabled, e.g. high
// refresh VRR and headless Chromium. Queuing stale input for seconds can look
// fast to a requestAnimationFrame counter while making the aircraft unflyable.
export class FrameQueue {
  private work: Promise<void>[] = []
  private start = 0
  private frames = 0
  fps = 0
  p95 = 0
  internal = ''
  gpuMs = 0
  private generation = 0
  private lastProbe = -Infinity
  private measuring = false
  beginProbe(now: number) {
    if (this.measuring || now - this.lastProbe < 190) return false
    this.lastProbe = now
    this.measuring = true
    return true
  }
  endProbe(result: Promise<{ delta: number } | null>) {
    const epoch = this.generation
    const finish = (ms: number) => {
      if (epoch !== this.generation) return
      this.measuring = false
      if (Number.isFinite(ms) && ms > 0) this.gpuMs = this.gpuMs ? this.gpuMs * 0.73 + ms * 0.27 : ms
    }
    void result.then(
      (value) => finish(value?.delta ?? 0),
      () => finish(0),
    )
  }
  private last?: number
  private readonly history = new FrameHistory()
  private readonly sorted = new Float32Array(120)
  get size() {
    return Math.min(this.history.count, this.sorted.length)
  }
  interval(index: number) {
    return this.history.at(this.history.count - this.size + index)
  }
  report() {
    return this.history.report()
  }
  get busy() {
    return this.work.length >= 2
  }
  get next() {
    return this.work[0]
  }
  reset() {
    this.generation++
    this.lastProbe = -Infinity
    this.measuring = false
    this.gpuMs = 0
    this.internal = ''
    this.start = 0
    this.frames = 0
    this.fps = this.p95 = 0
    this.history.reset()
    this.last = undefined
  }
  submit(queue: Pick<GPUQueue, 'onSubmittedWorkDone'>, now: number, timing = false) {
    if (timing) {
      if (this.last !== undefined) this.history.push(now - this.last)
      this.last = now
    } else if (this.last !== undefined) {
      this.reset()
    }
    if (!this.frames) this.start = now
    this.frames++
    if (now - this.start >= 500) {
      this.fps = ((this.frames - 1) * 1000) / (now - this.start)
      if (this.size) {
        const recent = this.sorted.subarray(0, this.size)
        for (let i = 0; i < recent.length; i++) recent[i] = this.interval(i)
        recent.sort()
        this.p95 = recent[Math.floor((recent.length - 1) * 0.95)]
      }
      this.start = now
      this.frames = 1
    }
    const finish = () => {
      const index = this.work.indexOf(done)
      if (index >= 0) this.work.splice(index, 1)
    }
    // A lost device can reject outstanding fences. onDeviceLost on the
    // renderer owns the visible error and navigation.
    const done = queue.onSubmittedWorkDone().then(finish, finish)
    this.work.push(done)
  }
}
