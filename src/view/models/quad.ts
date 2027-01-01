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
      .loadAsync('./models/' + name + '.glb?bell=1')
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

// Blender +Y forward maps to glTF -Z. Keep the same order as the ESCs,
// regardless of how a particular GLB serializer orders its nodes.
export function separateBells(chassis: T.Group) {
  return ['BellFL', 'BellFR', 'BellRL', 'BellRR'].map((name) => {
    const part = chassis.getObjectByName(name)
    if (!part || part.parent !== chassis || !(part.userData.soarHubRadius > 0)) {
      throw new AssetError(new Error('Missing rotor pivot ' + name))
    }
    part.removeFromParent()
    part.position.set(0, 0, 0)
    return part
  })
}

// The Blender hull uses metres and glTF +Y up. The unmodified source stays
// off the GPU. Local and remote aircraft each own their visual resources.
function finish(model: T.Object3D, color: string) {
  model.traverse((o) => {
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
  batchPaint(model)
}

type Shafts = readonly Pick<Spin, 'hub' | 'blades'>[]
const pose = new T.Matrix4()

export function spinBells(bells: T.InstancedMesh, spinners: Shafts) {
  let blurred = true
  for (let i = 0; i < spinners.length; i++) {
    const { hub, blades } = spinners[i]
    if (blades.visible) blurred = false
    pose.makeRotationFromQuaternion(hub.quaternion).setPosition(hub.parent!.position)
    bells.setMatrixAt(i, pose)
  }
  // A stationary, legible name at thousands of RPM would strobe. The
  // index prefix keeps the entire can and all four sets of fasteners.
  bells.geometry.setDrawRange(0, blurred ? bells.geometry.userData.spinningCount : bells.geometry.index!.count)
  bells.instanceMatrix.needsUpdate = true
}

export async function quad(frame: Quad, main: T.Group, color: string, spinners: Spin[]) {
  const chassis = (await body(quadBodies[frame.id])).clone()
  const [bell] = separateBells(chassis)
  const hub = bell.userData.soarHubRadius
  const prop = paint(frame.cameraRig ? '#323a43' : color, 0.19, 0.24)
  prop.transparent = true
  prop.opacity = frame.guarded ? 0.83 : 0.74
  const { x, z } = motorArms(frame)
  const radius = frame.prop * 0.0127
  for (const fore of [-1, 1])
    for (const side of [-1, 1]) {
      const head = group(main, x * side, frame.hubY ?? 0.016, z * fore)
      spinners.push(rotor(head, prop, radius, frame.propCount ?? 3, radius * 0.222, side * fore, 1, 0.47, hub))
    }
  finish(chassis, color)
  const bells = instanceBells(bell, color, spinners)
  chassis.add(bells)
  main.add(chassis)
  return bells
}

export function instanceBells(bell: T.Object3D, color: string, spinners: Shafts) {
  // Batch the side lettering (AURA has two index marks on its hub)
  // last so motion blur can mask it without a second draw call.
  const marks: T.Mesh[] = []
  bell.traverse((m) => {
    if (m instanceof T.Mesh && m.material.name === 'Etched') marks.push(m)
  })
  let letters = 0
  for (const m of marks) {
    letters += m.geometry.index!.count
    m.parent!.add(m)
  }
  finish(bell, color)
  // Bake just the decode transform and pusher orientation into a single
  // copy. Four independent shaft angles then cost one instanced draw.
  bell.updateMatrixWorld(true)
  const meshes = bell.getObjectsByProperty('isMesh', true)
  const part = meshes[0]
  if (meshes.length !== 1 || !(part instanceof T.Mesh) || !part.geometry.hasAttribute('paintColor')) {
    throw new AssetError(new Error('Expected one batched bell'))
  }
  part.geometry.userData.spinningCount = part.geometry.index.count - letters
  const bells = new T.InstancedMesh(part.geometry.applyMatrix4(part.matrixWorld), part.material, spinners.length)
  bells.name = 'Motor bells'
  bells.castShadow = bells.receiveShadow = true
  bells.instanceMatrix.setUsage(T.DynamicDrawUsage)
  spinBells(bells, spinners)
  return bells
}
