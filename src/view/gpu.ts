import { ACESFilmicToneMapping, PCFShadowMap, Renderer, StandardNodeLibrary, WebGPUBackend } from 'three/webgpu'
import type { Quality } from './landscape'
import { tr } from '../ui/i18n'

import { GpuError } from '../ui/errors'

export function checkGpu() {
  if (!window.isSecureContext) throw new GpuError(tr('请在 HTTPS 或 localhost 下使用 WebGPU。'))
  if (!navigator.gpu) throw new GpuError(tr('当前浏览器不支持 WebGPU，请更新浏览器并开启硬件加速。'))
}

const xrDevices = new WeakSet<GPUDevice>()
export const canPresentXR = (device: GPUDevice) => xrDevices.has(device)
export async function requestGpu() {
  checkGpu()
  // Ask only for capabilities the simulator actually uses. Some adapters
  // advertise optional format tiers that cannot be used for presentation.
  try {
    const dual =
      !!navigator.xr && 'XRGPUBinding' in globalThis && typeof Reflect.get(globalThis, 'XRGPUBinding') === 'function'
    const compatible = dual
      ? await navigator.gpu
          .requestAdapter({ powerPreference: 'high-performance', xrCompatible: true } as GPURequestAdapterOptions & {
            xrCompatible: true
          })
          .catch(() => null)
      : null
    const adapter = compatible ?? (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }))
    if (!adapter) throw new Error('No adapter')
    const requiredFeatures: GPUFeatureName[] = []
    if (adapter.features.has('float32-filterable')) requiredFeatures.push('float32-filterable')
    if (adapter.features.has('timestamp-query')) requiredFeatures.push('timestamp-query')
    // Request one native block format. The Basis transcoder can also
    // supply ordinary RGBA texels to a core WebGPU device.
    for (const feature of [
      'texture-compression-bc',
      'texture-compression-astc',
      'texture-compression-etc2',
    ] as const) {
      if (adapter.features.has(feature)) {
        requiredFeatures.push(feature)
        break
      }
    }
    const device = await adapter.requestDevice({ requiredFeatures })
    if (compatible) xrDevices.add(device)
    return device
  } catch (cause) {
    throw new GpuError(tr('没有可用的 WebGPU 适配器，请检查显卡驱动和浏览器设置。'), { cause })
  }
}

// Use the native backend directly. Unsupported devices must fail explicitly,
// before we load a terrain or enter a multiplayer room.
export class FlightRenderer extends Renderer {
  readonly isWebGPURenderer = true
  readonly sceneSamples: number
  constructor(
    readonly device: GPUDevice,
    canvas: HTMLCanvasElement,
    quality: Quality,
    alpha = false,
  ) {
    checkGpu()
    // Both layers must receive the same depth mode. The backend sets the
    // compare operation, while Renderer sets the clear value and projection.
    // Flights resolve MSAA in their scene pass. Repeating MSAA on a
    // screen-sized triangle only adds a second colour buffer and resolve.
    // The transparent hangar renderer draws directly to its canvas.
    const options = { canvas, alpha, device, antialias: alpha && quality !== 'low', reversedDepthBuffer: true }
    super(new WebGPUBackend(options), options)
    this.sceneSamples = quality === 'low' ? 0 : 4
    this.library = new StandardNodeLibrary()
    this.shadowMap.enabled = quality !== 'low'
    this.shadowMap.type = PCFShadowMap
    this.toneMapping = ACESFilmicToneMapping
    this.toneMappingExposure = 1.04
  }
  private display?: GPUCanvasContext
  // Let the compositor acquire the next image while we sample the controls
  // and build command buffers. The final colour pass gets the same texture
  // until presentation. XR owns its own targets and never enters this path.
  acquireSurface() {
    if (!this.display) {
      const display = this.domElement.getContext('webgpu')!
      // This canvas receives a full-screen pass with alpha one. All sampling
      // and copies use private targets. Preserve the selected device, format
      // and colour space while dropping the extra swapchain usage.
      const config = display.getConfiguration?.()
      const render = GPUTextureUsage.RENDER_ATTACHMENT
      if (config?.alphaMode === 'opaque' && config.usage === (render | GPUTextureUsage.COPY_SRC))
        display.configure({ ...config, alphaMode: 'premultiplied', usage: render })
      this.display = display
    }
    this.display.getCurrentTexture()
  }
  // PassNode.compileAsync supplies the HDR target but omits the optional
  // progress argument. Forward the renderer's actual material counts only
  // while the flight is compiling.
  compilationProgress?: (event: ProgressEvent) => void
  override compileAsync(...args: Parameters<Renderer['compileAsync']>) {
    return super.compileAsync(args[0], args[1], args[2], args[3] ?? this.compilationProgress)
  }
  private released = false
  override async dispose() {
    if (this.released) return
    this.released = true
    try {
      await super.dispose()
    } finally {
      this.device.destroy()
    }
  }
  async prepare() {
    try {
      await this.init()
    } catch (cause) {
      throw new GpuError(tr('没有可用的 WebGPU 适配器，请检查显卡驱动和浏览器设置。'), { cause })
    }
  }
}
