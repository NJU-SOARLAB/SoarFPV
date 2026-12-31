import { ACESFilmicToneMapping, PCFShadowMap, Renderer, StandardNodeLibrary, WebGPUBackend } from 'three/webgpu'
import type { Quality } from './landscape'
import { tr } from '../ui/i18n'

export class GpuError extends Error {}

export function checkGpu(){
  if(!window.isSecureContext)throw new GpuError(tr('请在 HTTPS 或 localhost 下使用 WebGPU。'))
  if(!navigator.gpu)throw new GpuError(tr('当前浏览器不支持 WebGPU，请更新浏览器并开启硬件加速。'))
}

export async function requestGpu() {
  checkGpu()
  // Ask only for capabilities the simulator actually uses. Some adapters
  // advertise optional format tiers that cannot be used for presentation.
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})
  if(!adapter)throw new GpuError(tr('没有可用的 WebGPU 适配器，请检查显卡驱动和浏览器设置。'))
  return adapter.requestDevice({requiredFeatures:adapter.features.has('timestamp-query')?['timestamp-query']:[]})
}

// Use the native backend directly. Unsupported devices must fail explicitly,
// before we load a terrain or enter a multiplayer room.
export class FlightRenderer extends Renderer {
  readonly isWebGPURenderer=true
  constructor(readonly device:GPUDevice,canvas:HTMLCanvasElement,quality:Quality,alpha=false) {
    checkGpu()
    // Both layers must receive the same depth mode. The backend sets the
    // compare operation, while Renderer sets the clear value and projection.
    const options={canvas,alpha,device,antialias:quality!=='low',reversedDepthBuffer:true}
    super(new WebGPUBackend(options),options)
    this.library=new StandardNodeLibrary()
    this.shadowMap.enabled=quality!=='low'
    this.shadowMap.type=PCFShadowMap
    this.toneMapping=ACESFilmicToneMapping
    this.toneMappingExposure=1.04
  }
  override async dispose(){await super.dispose();this.device.destroy()}
  async prepare(){
    try{await this.init()}
    catch (cause) {throw new GpuError(tr('没有可用的 WebGPU 适配器，请检查显卡驱动和浏览器设置。'),{cause})}
  }
}
