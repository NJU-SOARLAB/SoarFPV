import { FrameHistory } from '../frame-queue'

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
  window: ReturnType<FrameHistory['report']>
}
export class XRStats {
  private intervals = 0
  private rendered = 0
  private reprojected = 0
  private active = 0
  private previous?: number
  private previousRender?: number
  private history = new FrameHistory()
  measure(now: number, redraw: boolean, paused: boolean) {
    if (paused) {
      this.previous = this.previousRender = undefined
      return
    }
    if (this.previous !== undefined && now > this.previous) this.active += now - this.previous
    this.previous = now
    if (!redraw) {
      this.reprojected++
      return
    }
    this.rendered++
    if (this.previousRender !== undefined && now > this.previousRender) {
      this.history.push(now - this.previousRender)
      this.intervals++
    }
    this.previousRender = now
  }
  report(): Pick<StereoSummary, 'fps' | 'seconds' | 'p95' | 'renders' | 'warps' | 'window'> {
    const window = this.history.report()
    return {
      fps: this.active ? Math.round((this.intervals * 10000) / this.active) / 10 : 0,
      seconds: Math.round(this.active / 100) / 10,
      p95: Math.round((window?.p95Ms ?? 0) * 10) / 10,
      window,
      renders: this.rendered,
      warps: this.reprojected,
    }
  }
}
