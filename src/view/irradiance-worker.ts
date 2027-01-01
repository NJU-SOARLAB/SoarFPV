import { bakeIrradiance, type IrradianceInput } from './irradiance-bake'

// A worker belongs to one launch. Only the detached input heights and
// the final light volume cross threads. No terrain closures or GPU objects.
self.onmessage = ({ data }: MessageEvent<IrradianceInput>) => {
  const result = bakeIrradiance(data)
  self.postMessage(result, { transfer: [result.data.buffer] })
}
