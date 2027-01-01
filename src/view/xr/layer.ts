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
export type EyeOutput = { target: GPUTextureView; x: number; y: number; w: number; h: number }
type Pair = [EyeOutput, EyeOutput]

function valid(v: XRViewport | null | undefined, width: number, height: number): v is XRViewport {
  return (
    !!v &&
    Number.isInteger(v.x) &&
    Number.isInteger(v.y) &&
    Number.isInteger(v.width) &&
    Number.isInteger(v.height) &&
    v.x >= 0 &&
    v.y >= 0 &&
    v.width > 0 &&
    v.height > 0 &&
    v.x + v.width <= width &&
    v.y + v.height <= height
  )
}

function overlap(a: XRViewport, b: XRViewport) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function eye(target: GPUTextureView, v: XRViewport, framebufferHeight?: number): EyeOutput {
  // XRWebGLLayer uses a lower-left origin. WebGPU starts at the top.
  return {
    target,
    x: v.x,
    y: framebufferHeight === undefined ? v.y : framebufferHeight - v.y - v.height,
    w: v.width,
    h: v.height,
  }
}

export interface StereoOutput {
  readonly format: GPUTextureFormat
  readonly label: 'XRGPUBinding' | 'XRWebGLLayer'
  /** Acquire both views within the session's active animation callback. */
  acquire(left: XRView, right: XRView): Pair | null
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
  acquire(left: XRView, right: XRView): Pair | null {
    const a = this.binding.getViewSubImage(this.layer, left)
    const b = this.binding.getViewSubImage(this.layer, right)
    if (!a?.colorTexture || !b?.colorTexture) return null
    const da = a.getViewDescriptor(),
      db = b.getViewDescriptor()
    if (!validSlice(a, da) || !validSlice(b, db)) return null
    // Two GPUTextureViews can refer to the same attachment. Load the left
    // eye on the second pass only when the subresource really is shared.
    const shared =
      a.colorTexture === b.colorTexture &&
      (da.baseArrayLayer ?? 0) === (db.baseArrayLayer ?? 0) &&
      (da.baseMipLevel ?? 0) === (db.baseMipLevel ?? 0)
    if (shared && overlap(a.viewport, b.viewport)) return null
    const l = a.colorTexture.createView(da)
    const r = shared ? l : b.colorTexture.createView(db)
    return [eye(l, a.viewport), eye(r, b.viewport)]
  }
  present() {}
  release() {
    this.layer.destroy?.()
  }
}

function validSlice(slice: Slice, desc: GPUTextureViewDescriptor) {
  const t = slice.colorTexture,
    layer = desc.baseArrayLayer ?? 0,
    mip = desc.baseMipLevel ?? 0
  if (
    !Number.isInteger(layer) ||
    layer < 0 ||
    layer >= t.depthOrArrayLayers ||
    !Number.isInteger(mip) ||
    mip < 0 ||
    mip >= t.mipLevelCount
  )
    return false
  return valid(slice.viewport, Math.max(1, t.width >> mip), Math.max(1, t.height >> mip))
}

function bridgeCanvas() {
  if (
    typeof OffscreenCanvas !== 'undefined' &&
    typeof OffscreenCanvas.prototype.transferToImageBitmap === 'function'
  ) {
    const surface = new OffscreenCanvas(1, 1)
    const context = surface.getContext('webgpu')
    if (context) return { surface, context }
  }
  const surface = document.createElement('canvas')
  return { surface, context: surface.getContext('webgpu') }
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
  private readonly canvas: OffscreenCanvas | HTMLCanvasElement
  private readonly output: GPUCanvasContext
  private readonly source: WebGLTexture
  private readonly read: WebGLFramebuffer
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
    const { surface, context: output } = bridgeCanvas()
    this.canvas = surface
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
      // Clear and resolve both write alpha one. Preserve it when handing
      // off the finished frame, avoiding a second pass to force opacity.
      alphaMode: 'premultiplied',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    })
    session.updateRenderState({ baseLayer: this.layer, depthNear: near, depthFar: far })
  }
  acquire(left: XRView, right: XRView): Pair | null {
    const a = this.layer.getViewport(left),
      b = this.layer.getViewport(right)
    const w = this.layer.framebufferWidth,
      h = this.layer.framebufferHeight
    if (!valid(a, w, h) || !valid(b, w, h) || overlap(a, b)) return null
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
    // Never carry a canvas view across frame callbacks, even after a skip.
    const target = this.output.getCurrentTexture().createView()
    return [eye(target, a, h), eye(target, b, h)]
  }
  present() {
    const gl = this.gl
    const w = this.w,
      h = this.h
    if (gl.isContextLost()) throw new Error(tr('头显连接已断开'))
    gl.bindTexture(gl.TEXTURE_2D, this.source)
    // Hand over the completed image, not the mutable draw buffer. The
    // WebGL upload does not consume it, so release our handle immediately.
    if ('transferToImageBitmap' in this.canvas) {
      const bitmap = this.canvas.transferToImageBitmap()
      try {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
      } finally {
        bitmap.close()
      }
    } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas)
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
