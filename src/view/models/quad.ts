import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { AssetError } from '../../ui/errors'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { batchPaint } from './palette'
import { group, paint, rotor, type Spin } from './parts'
import { motorArms, type Quad } from '../../sim/fleet'

export const quadBodies: Readonly<Record<string, string>> = {
  spark5: 'volt',
  whoop3: 'mica',
  atlas7: 'atlas',
  aura3s: 'aura',
  omninxt: 'omninxt',
}
const cache = new Map<string, Promise<T.Group>>()

function body(name: string) {
  let pending = cache.get(name)
  if (!pending) {
    pending = new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
      .loadAsync('./models/' + name + '.glb')
      .then(
        (g) => g.scene,
        (cause) => {
          throw new AssetError(cause)
        },
      )
    cache.set(name, pending)
    pending.catch(() => cache.delete(name))
  }
  return pending
}

// The Blender hull uses metres and glTF +Y up. The unmodified source stays
// off the GPU. Local and remote aircraft each own their visual resources.
export async function quad(frame: Quad, main: T.Group, color: string, spinners: Spin[]) {
  const prop = paint(frame.cameraRig ? '#323a43' : color, 0.19, 0.24)
  prop.transparent = true
  prop.opacity = frame.guarded ? 0.83 : 0.74
  const { x, z } = motorArms(frame)
  const radius = frame.prop * 0.0127
  // Same slot order and spin convention as the four independent ESCs.
  for (const fore of [-1, 1])
    for (const side of [-1, 1]) {
      const head = group(main, x * side, frame.hubY ?? 0.016, z * fore)
      spinners.push(rotor(head, prop, radius, frame.propCount ?? 3, radius * 0.222, side * fore))
    }
  const chassis = (await body(quadBodies[frame.id])).clone()
  chassis.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const mat = (o.material = o.material.clone() as T.MeshStandardMaterial)
    o.geometry = o.geometry.clone()
    o.castShadow = o.receiveShadow = true
    if (mat.name === 'Lime') mat.color.set(color)
    if (mat.map) {
      mat.map = mat.map.clone()
      mat.map.anisotropy = 8
      mat.map.needsUpdate = true
    }
  })
  batchPaint(chassis)
  main.add(chassis)
}
