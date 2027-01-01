import * as T from 'three/webgpu'
import { normalWorldGeometry, positionWorld, texture3D, vec3 } from 'three/tsl'
import { irradianceInput, irradianceScale, type IrradianceVolume } from './irradiance-bake'
import type { Site } from '../world/site'
import { AssetError } from '../ui/errors'

export function irradianceTexture({ data, size }: IrradianceVolume) {
  if (data.length !== size[0] * size[1] * size[2] * 4) throw Error('Invalid light volume dimensions')
  const map = new T.Data3DTexture(data, ...size)
  map.name = 'One-bounce diffuse irradiance'
  map.minFilter = map.magFilter = T.LinearFilter
  map.generateMipmaps = false
  map.flipY = false
  map.needsUpdate = true
  return map
}

// Keep the standard hemispheric specular lobe and scene environment.
// Only the diffuse irradiance accumulator receives visibility and bounce.
// Direct sun, lamps, film bloom and the OSD are independent of this term.
class ProbeNode extends T.HemisphereLightNode {
  declare light: SiteLight
  override setup(builder: T.NodeBuilder): undefined {
    super.setup(builder)
    const { volume, map } = this.light
    if (!volume || !map) return
    const { min, span, size } = volume
    // A small displacement in world space favours probes in front of
    // the receiver. Use the geometric normal, never normal-map scratches.
    const bias = Math.min(0.53, (0.23 * span[1]) / size[1])
    const uvw = positionWorld
      .add(normalWorldGeometry.mul(bias))
      .sub(vec3(...min))
      .div(vec3(...span))
    const incident = texture3D(map, uvw).toVar()
    const { irradiance } = builder.context as { irradiance: T.Node<'vec3'> }
    irradiance.mulAssign(incident.a)
    irradiance.addAssign(incident.rgb.mul(irradianceScale))
  }
}

export class SiteLight extends T.HemisphereLight {
  volume?: IrradianceVolume
  map?: T.Data3DTexture
  private cancel?: () => void
  async prepare(site: Site) {
    const input = irradianceInput(site)
    const worker = new Worker(new URL('./irradiance-worker.ts', import.meta.url), { type: 'module' })
    try {
      const volume = await new Promise<IrradianceVolume | undefined>((resolve, reject) => {
        this.cancel = () => resolve(undefined)
        worker.onmessage = ({ data }: MessageEvent<IrradianceVolume>) => resolve(data)
        worker.onerror = (e) => reject(new AssetError(e.message))
        worker.onmessageerror = () => reject(new AssetError('Unreadable light volume'))
        worker.postMessage(input, [input.heights.buffer])
      })
      if (volume && this.cancel) {
        this.volume = volume
        this.map = irradianceTexture(volume)
      }
    } finally {
      worker.terminate()
      this.cancel = undefined
    }
  }
  release() {
    this.cancel?.()
    this.cancel = undefined
    this.map?.dispose()
    this.map = this.volume = undefined
  }
}
SiteLight.registerNode(ProbeNode)
