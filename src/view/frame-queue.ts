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
  private cursor = 0
  private samples = 0
  private readonly intervals = new Float32Array(120)
  private readonly sorted = new Float32Array(this.intervals.length)
  get size() {
    return this.samples
  }
  interval(index: number) {
    return this.intervals[(this.cursor - this.samples + index + this.intervals.length) % this.intervals.length]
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
    this.fps = this.p95 = this.cursor = this.samples = 0
    this.last = undefined
  }
  submit(queue: Pick<GPUQueue, 'onSubmittedWorkDone'>, now: number, timing = false) {
    if (timing) {
      if (this.last !== undefined) {
        this.intervals[this.cursor] = now - this.last
        this.cursor = (this.cursor + 1) % this.intervals.length
        this.samples = Math.min(this.intervals.length, this.samples + 1)
      }
      this.last = now
    } else if (this.last !== undefined) {
      this.last = undefined
      this.samples = this.p95 = this.cursor = 0
    }
    if (!this.frames) this.start = now
    this.frames++
    if (now - this.start >= 500) {
      this.fps = ((this.frames - 1) * 1000) / (now - this.start)
      if (this.samples) {
        const recent = this.sorted.subarray(0, this.samples)
        recent.set(this.intervals.subarray(0, this.samples))
        recent.sort()
        this.p95 = recent[Math.floor((this.samples - 1) * 0.95)]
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
