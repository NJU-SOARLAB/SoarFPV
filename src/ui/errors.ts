// Keep these classes independent of the large WebGPU module so the lobby
// can handle startup failures without downloading the renderer.
export class GpuError extends Error {}
export class AssetError extends Error {
  constructor(cause?: unknown) {
    super('部分场景资源下载失败，请检查网络连接后重试。', { cause })
  }
}
