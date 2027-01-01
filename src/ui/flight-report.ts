import type { FrameQueue } from '../view/frame-queue'
import type { StereoSummary } from '../view/xr/stats'
import { tr } from './i18n'

type Source = {
  site: { place: { id: string }; frame: { id: string } }
  scene: { quality: string }
  canvas: { width: number; height: number }
  renderer: { sceneSamples: number; info: { memory: { total: number } } }
  frames: Pick<FrameQueue, 'report' | 'internal' | 'gpuMs'>
  xrStats?: StereoSummary
}

// Freeze the menu's snapshot even if an online match keeps running. List
// fields explicitly. Never serialize a Game, preferences, XRSession or device.
export function performanceReport(g: Source, enabled: boolean) {
  const window = enabled ? g.frames.report() : null
  const xr = g.xrStats
  if (!window && !xr?.renders) return
  const desktop = window
    ? {
        window,
        output: { width: g.canvas.width, height: g.canvas.height },
        lastRenderSize: g.frames.internal || null,
        samples: Math.max(1, g.renderer.sceneSamples),
        gpuDrawSmoothedMs: g.frames.gpuMs > 0 ? +g.frames.gpuMs.toFixed(3) : null,
        estimatedRendererMiB:
          g.renderer.info.memory.total > 0 ? +(g.renderer.info.memory.total / 1048576).toFixed(2) : null,
        note: tr('桌面统计取本段飞行最近的提交间隔。GPU 耗时是近期绘制采样的平滑值，资源占用是渲染器的当前估算。'),
      }
    : null
  return {
    schema: 'soarfpv.performance.v1',
    scene: g.site.place.id,
    aircraft: g.site.frame.id,
    quality: g.scene.quality,
    reference: { hz: 120, intervalMs: 1000 / 120 },
    note: tr('帧间隔按实际提交绘制的回调时间计算，包含跳帧。未测量显示器扫描时间。'),
    desktop,
    xr: xr?.renders
      ? {
          layer: xr.layer,
          perEye: { width: xr.width, height: xr.height },
          nominalHz: xr.hz > 0 ? xr.hz : null,
          activeSeconds: xr.seconds,
          stereoRenders: xr.renders,
          rotationReprojections: xr.warps,
          fps: xr.fps,
          window: xr.window,
          note: tr('VR 统计取上次会话，排除菜单时间。帧率仅计双眼重绘，间隔窗口只保留最近的重绘。'),
        }
      : null,
  }
}

export function downloadPerformance(report: NonNullable<ReturnType<typeof performanceReport>>) {
  try {
    const link = document.createElement('a')
    if (!('download' in link) || !URL.createObjectURL || !URL.revokeObjectURL) return false
    const file = new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' })
    const url = URL.createObjectURL(file)
    try {
      link.download = 'soarfpv-performance.json'
      link.href = url
      link.hidden = true
      const host = document.querySelector('dialog[open]') ?? document.body
      host.append(link)
      link.click()
      return true
    } finally {
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    }
  } catch {
    return false
  }
}
