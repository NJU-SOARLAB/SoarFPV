// An on-device record. Count actually redrawn stereo pairs and separate
// lightweight rotational presentations. No headset poses or serials leave
// the XR callback, and no telemetry is sent anywhere.
export type StereoSummary = {
  scene: string
  aircraft: string
  layer: string
  hz: number
  width: number
  height: number
  seconds: number
  renders: number
  warps: number
  fps: number
  p95: number
}
export class XRStats {
  private intervals = 0
  private rendered = 0
  private reprojected = 0
  private active = 0
  private previous = 0
  private previousRender = 0
  private durations = new Float32Array(3600)
  private count = 0
  private head = 0
  measure(now: number, redraw: boolean, paused: boolean) {
    if (paused) {
      this.previous = this.previousRender = 0
      return
    }
    if (this.previous && now > this.previous) this.active += now - this.previous
    this.previous = now
    if (!redraw) {
      this.reprojected++
      return
    }
    this.rendered++
    if (this.previousRender && now > this.previousRender) {
      this.durations[this.head] = now - this.previousRender
      this.head = (this.head + 1) % this.durations.length
      this.count = Math.min(this.count + 1, this.durations.length)
      this.intervals++
    }
    this.previousRender = now
  }
  report(): Pick<StereoSummary, 'fps' | 'seconds' | 'p95' | 'renders' | 'warps'> {
    const sorted = this.durations.slice(0, this.count).sort()
    return {
      fps: this.active ? Math.round((this.intervals * 10000) / this.active) / 10 : 0,
      seconds: Math.round(this.active / 100) / 10,
      p95: Math.round((sorted[Math.floor(0.95 * (this.count - 1))] ?? 0) * 10) / 10,
      renders: this.rendered,
      warps: this.reprojected,
    }
  }
}
