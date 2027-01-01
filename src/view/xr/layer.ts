import { tr } from '../../ui/i18n'
import { canPresentXR } from '../gpu'

// The WebXR/WebGPU binding is still missing from @types/webxr. Keep this
// declaration local until its upstream Web IDL catches up with the runtime.
type Slice = { colorTexture: GPUTexture; viewport: XRViewport; getViewDescriptor(): GPUTextureViewDescriptor }
type Binding = {
  getPreferredColorFormat(): GPUTextureFormat
  createProjectionLayer(init: {
    colorFormat: GPUTextureFormat
    textureUsage: GPUTextureUsageFlags
    scaleFactor: number
  }): XRProjectionLayer
  getViewSubImage(layer: XRProjectionLayer, view: XRView): Slice
}
type BindingType = new (session: XRSession, device: GPUDevice) => Binding
type Output = { target: GPUTextureView; x: number; y: number; w: number; h: number }

export interface StereoOutput {
  readonly format: GPUTextureFormat
  readonly label: 'XRGPUBinding' | 'XRWebGLLayer'
  /** Acquire both views within the session's active animation callback. */
  acquire(view: XRView): Output | null
  present(): void
  release(): void
}

class Projection implements StereoOutput {
  readonly label = 'XRGPUBinding'
  readonly format: GPUTextureFormat
  private readonly layer: XRProjectionLayer
  private readonly binding: Binding
  constructor(session: XRSession, device: GPUDevice, near: number, far: number) {
    const GPU = (globalThis as typeof globalThis & { XRGPUBinding: BindingType }).XRGPUBinding
    this.binding = new GPU(session, device)
    this.format = this.binding.getPreferredColorFormat()
    this.layer = this.binding.createProjectionLayer({
      colorFormat: this.format,
      textureUsage: GPUTextureUsage.RENDER_ATTACHMENT,
      scaleFactor: 1,
    })
    session.updateRenderState({ layers: [this.layer], depthNear: near, depthFar: far })
  }
  acquire(view: XRView) {
    const slice = this.binding.getViewSubImage(this.layer, view)
    const { x, y, width: w, height: h } = slice.viewport
    if (w < 1 || h < 1) return null
    return { target: slice.colorTexture.createView(slice.getViewDescriptor()), x, y, w, h }
  }
  present() {}
  release() {
    this.layer.destroy?.()
  }
}

// PICO OS 6 exposes WebGPU outside WebXR, but its compositor currently
// accepts XRWebGLLayer. WebGPU draws and tone maps both views. This bridge
// only transfers the finished stereo canvas into the compositor framebuffer.
// No GL shaders, scene renderer, pixel readbacks or JS pixel copies.
class CompositorBridge implements StereoOutput {
  readonly label = 'XRWebGLLayer'
  readonly format: GPUTextureFormat
  private readonly gl: WebGL2RenderingContext
  private readonly layer: XRWebGLLayer
  private readonly canvas = document.createElement('canvas')
  private readonly output: GPUCanvasContext
  private readonly source: WebGLTexture
  private readonly read: WebGLFramebuffer
  private view?: GPUTextureView
  private w = 0
  private h = 0
  constructor(session: XRSession, device: GPUDevice, near: number, far: number) {
    const sink = document.createElement('canvas')
    sink.width = window.innerWidth
    sink.height = window.innerHeight
    const gl = sink.getContext('webgl2', {
      xrCompatible: true,
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    })
    const output = this.canvas.getContext('webgpu')
    if (!gl || !output) throw new Error(tr('头显无法接收双眼画面'))
    this.gl = gl
    this.output = output
    this.format = navigator.gpu.getPreferredCanvasFormat()
    this.layer = new XRWebGLLayer(session, gl, {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      ignoreDepthValues: true,
      framebufferScaleFactor: 1,
    })
    this.source = gl.createTexture()
    this.read = gl.createFramebuffer()
    gl.bindTexture(gl.TEXTURE_2D, this.source)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    this.output.configure({
      device,
      format: this.format,
      alphaMode: 'opaque',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    })
    session.updateRenderState({ baseLayer: this.layer, depthNear: near, depthFar: far })
  }
  acquire(view: XRView) {
    const v = this.layer.getViewport(view)
    if (!v?.width || !v.height) return null
    const w = this.layer.framebufferWidth,
      h = this.layer.framebufferHeight
    if (!w || !h) return null
    if (this.w !== w || this.h !== h) {
      this.canvas.width = this.w = w
      this.canvas.height = this.h = h
      const gl = this.gl
      gl.bindTexture(gl.TEXTURE_2D, this.source)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.read)
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.source, 0)
      if (gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error(tr('头显无法接收双眼画面'))
    }
    this.view ??= this.output.getCurrentTexture().createView()
    // WebXR layer viewports start at the lower left. WebGPU starts at the top.
    return { target: this.view, x: v.x, y: h - v.y - v.height, w: v.width, h: v.height }
  }
  present() {
    const gl = this.gl
    const w = this.w,
      h = this.h
    this.view = undefined
    if (gl.isContextLost()) throw new Error(tr('头显连接已断开'))
    gl.bindTexture(gl.TEXTURE_2D, this.source)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.read)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.layer.framebuffer)
    gl.blitFramebuffer(0, h, w, 0, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
  }
  release() {
    this.output.unconfigure()
    this.gl.deleteTexture(this.source)
    this.gl.deleteFramebuffer(this.read)
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

export function beginImmersion(device: GPUDevice) {
  if (!navigator.xr) throw new Error(tr('当前浏览器未提供沉浸式 VR'))
  const optionalFeatures = ['local-floor']
  if (canPresentXR(device)) optionalFeatures.push('webgpu')
  // Called directly from a user gesture, before awaiting any imports.
  return navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local'], optionalFeatures })
}

export function createOutput(session: XRSession, device: GPUDevice, near: number, far: number): StereoOutput {
  return session.enabledFeatures?.includes('webgpu')
    ? new Projection(session, device, near, far)
    : new CompositorBridge(session, device, near, far)
}
