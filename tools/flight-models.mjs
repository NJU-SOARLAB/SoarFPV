import { MeshoptDecoder } from 'meshoptimizer/decoder'
// Browser-only export helper. The game never includes this module.
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Aircraft } from '../src/view/models/index.ts'
import { quadBodies, separateBells } from '../src/view/models/quad.ts'
import { fleet } from '../src/sim/fleet.ts'

export async function exportFleet(ids, comparisons) {
  const exporter = new GLTFExporter()
  const out = []
  for (const frame of fleet) {
    if (ids.length && !ids.includes(frame.id)) continue
    const model = new Aircraft(frame)
    await model.ready
    model.name = frame.name
    if (frame.kind === 'quad') {
      // Use the same packed hull before the renderer combines material
      // constants into custom vertex attributes. glTF understands its PBR
      // materials directly. Keep the four animated motor stations intact.
      const asset = quadBodies[frame.id]
      const body = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('./models/' + asset + '.glb'))
        .scene
      body.name = 'Airframe'
      const bells = separateBells(body)
      for (const [i, bell] of bells.entries()) model.spins[i].hub.add(bell)
      for (const group of [body, ...bells])
        group.traverse((mesh) => {
          if (mesh.material?.name === 'Lime') mesh.material.color.set(frame.paint)
        })
      if (model.children.length !== 5) throw Error('Unexpected motor layout')
      model.remove(model.children[4])
      model.add(body)
    }
    for (const [i, { hub, blades }] of model.spins.entries()) {
      hub.name ||= 'Rotor ' + (i + 1)
      blades.name = 'Blades ' + (i + 1)
    }
    for (const [i, { pivot, control }] of model.surfaces.entries()) {
      const part = { x: 'Elevator', y: 'Rudder', z: 'Aileron', flap: 'Flap' }[control]
      pivot.name = (pivot.name || part) + ' ' + (i + 1)
    }
    for (const [i, { moving, tyre }] of model.wheels.entries()) {
      moving.name = 'Gear ' + (i + 1)
      tyre.name = 'Wheel ' + (i + 1)
    }
    model.updateMatrixWorld(true)
    async function emit(name) {
      const file = await exporter.parseAsync(model, { binary: true, onlyVisible: true, trs: true })
      const raw = new Uint8Array(file)
      let s = ''
      for (let i = 0; i < raw.length; i += 32768) s += String.fromCharCode(...raw.subarray(i, i + 32768))
      await window.saveModel(name, btoa(s))
      out.push(name)
    }
    model.move(0, 0)
    await emit(frame.id)
    if (comparisons && ['trainer', 'zen700', 'turbine'].includes(frame.id)) {
      // Match the requested Meshy configuration, with no prop/rotor
      // blades on the trainer and helicopter, and the jet gear stowed.
      model.move(0, 0, undefined, undefined, 0, frame.id === 'turbine' ? 0 : 1)
      for (const { blades } of model.spins) blades.visible = false
      await emit(frame.id + '-comparison')
    }
  }
  return out
}
