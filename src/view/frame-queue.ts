// Keep submitted work bounded when display pacing is disabled, e.g. high
// refresh VRR and headless Chromium. Queuing stale input for seconds can look
// fast to a requestAnimationFrame counter while making the aircraft unflyable.
export class FrameQueue {
  private work: Promise<void>[] = []
  private start = 0
  private frames = 0
  fps = 0
  get busy() {
    return this.work.length >= 2
  }
  get next() {
    return this.work[0]
  }
  reset() {
    this.start = 0
    this.frames = 0
    this.fps = 0
  }
  submit(queue: Pick<GPUQueue, 'onSubmittedWorkDone'>, now: number) {
    if (!this.frames) this.start = now
    this.frames++
    if (now - this.start >= 500) {
      this.fps = ((this.frames - 1) * 1000) / (now - this.start)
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
