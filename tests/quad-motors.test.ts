import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { fleet, motorArms } from '../src/sim/fleet'
import { instanceBells, quadBodies, separateBells, spinBells } from '../src/view/models/quad'
import { disposeTree } from '../src/view/studio'

const names = ['BellFL', 'BellFR', 'BellRL', 'BellRR']
const diameters: Record<string, number> = { whoop3: 19, spark5: 27.8, atlas7: 34, aura3s: 27, omninxt: 21.8 }

// Only image decoding is stubbed. Inspect the same GLB and quantized
// transforms used in the hangar, in flight and in the fleet exports.
async function load(id: string) {
  const bytes = readFileSync(new URL('../public/models/' + quadBodies[id] + '.glb', import.meta.url))
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register((p) => {
    p.loadTextureImage = async () => new T.Texture()
    return { name: 'motorImages' }
  })
  const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
  scene.updateMatrixWorld(true)
  return scene
}

function vertices(root: T.Object3D, material: string, visit: (p: T.Vector3) => void) {
  let count = 0
  root.traverse((m) => {
    if (!(m instanceof T.Mesh) || m.material.name !== material) return
    const p = new T.Vector3()
    for (const i of m.geometry.index.array) {
      visit(p.fromBufferAttribute(m.geometry.attributes.position, i).applyMatrix4(m.matrixWorld))
      count++
    }
  })
  assert.ok(count > 0, material)
}

for (const frame of fleet) {
  if (frame.kind !== 'quad') continue
  test(frame.id + ' has a closed rotating barrel around each fixed winding pack', async () => {
    const scene = await load(frame.id)
    const fixed = scene.getObjectByName('Chassis')!
    const { x, z } = motorArms(frame)
    const y = frame.hubY ?? 0.016
    const up = frame.cameraRig === 'array' ? -1 : 1
    const radius = diameters[frame.id] * 0.0005
    assert.ok(Math.abs(2 * Math.hypot(x, z) - frame.span) < 1e-8)
    assert.ok(Math.abs(new T.Box3().setFromObject(scene, true).min.y + frame.clearance) < 0.00005)
    let paint = false
    fixed.traverse((m) => {
      if (m instanceof T.Mesh && m.material.name === 'Lime') paint = true
    })
    assert.ok(paint)
    const centers = names.map((name, i) => {
      const p = new T.Vector3(i & 1 ? x : -x, y, i < 2 ? -z : z)
      const bell = scene.getObjectByName(name)!
      assert.ok(bell.position.distanceTo(p) < 1e-6, name)
      // Inspect cap hardware itself, independently of the authored pivot.
      const cap = new T.Box3()
      vertices(bell, 'Titanium', (v) => cap.expandByPoint(v))
      const c = cap.getCenter(new T.Vector3())
      assert.ok(Math.hypot(c.x - p.x, c.z - p.z) < 0.00002)
      assert.ok((c.y - p.y) * up > 0 && (c.y - p.y) * up < 0.008)
      return p
    })
    const stators = centers.map(() => new T.Box3())
    vertices(fixed, frame.cameraRig === 'gimbal' ? 'Hub' : 'Copper', (p) => {
      const i = Number(p.x > 0) + 2 * Number(p.z > 0)
      stators[i].expandByPoint(p)
      assert.ok(Math.hypot(p.x - centers[i].x, p.z - centers[i].z) < radius * 0.75)
    })
    const bells = separateBells(scene)
    const spinners = centers.map((center) => {
      const station = new T.Group(),
        hub = new T.Group()
      station.position.copy(center)
      station.add(hub)
      return { hub, blades: new T.Group() }
    })
    const instances = instanceBells(bells[0], frame.paint, spinners)
    assert.equal(instances.count, 4)
    assert.ok(instances.geometry.hasAttribute('paintColor'))
    assert.equal(
      instances.geometry.getAttribute('paintColor').count,
      instances.geometry.getAttribute('position').count,
    )
    const ray = new T.Raycaster()
    const dir = new T.Vector3(),
      origin = new T.Vector3()
    const result = new T.Matrix4(),
      expected = new T.Matrix4()
    for (const [i, { hub }] of spinners.entries()) {
      assert.ok(stators[i].getSize(new T.Vector3()).y > 0.002)
      hub.rotation.y = [0.329, -0.917, -1.451, 2.491][i]
    }
    const parked = instances.geometry.index!.count
    for (const s of spinners) s.blades.visible = false
    spinBells(instances, spinners)
    const spinning = instances.geometry.drawRange.count
    assert.ok(spinning < parked && spinning > parked * 0.8)
    for (const [i, { hub }] of spinners.entries()) {
      instances.getMatrixAt(i, result)
      expected.makeRotationFromQuaternion(hub.quaternion).setPosition(centers[i])
      expected.elements.forEach((v, j) => assert.ok(Math.abs(result.elements[j] - v) < 1e-6))
      // Probe the entire barrel, including both ends of the winding.
      // A top and bottom rim separated by ribs would fail these rays.
      ray.far = radius * 0.6
      for (let j = 0; j < 72; j++) {
        const a = ((j + 0.33) * Math.PI) / 36
        dir.set(-Math.sin(a), 0, -Math.cos(a))
        for (const h of [stators[i].min.y, stators[i].max.y, (stators[i].max.y + stators[i].min.y) / 2]) {
          origin.copy(centers[i]).addScaledVector(dir, -radius * 1.2)
          origin.y = h
          ray.set(origin, dir)
          const hits = ray.intersectObject(instances, false)
          assert.ok(hits.length >= 2, names[i] + ' open at ' + j)
          assert.equal(hits[0].instanceId, i)
          assert.ok(hits[0].distance < 0.23 * radius && hits.at(-1)!.distance < 0.41 * radius)
        }
      }
    }
    // The barrel must be closed even at speed. Its end cap, however,
    // must have real vents, with the correct face towards the prop.
    ray.far = 0.009
    dir.set(0, -up, 0)
    const openings: boolean[] = []
    for (let i = 0; i < 180; i++) {
      const phase = (i * Math.PI) / 90
      origin
        .copy(centers[0])
        .add(new T.Vector3(radius * 0.68 * Math.cos(phase), 0.001 * up, radius * 0.68 * Math.sin(phase)))
      ray.set(origin, dir)
      openings.push(!ray.intersectObject(instances, false).length)
    }
    const count = openings.filter((o, i) => o && !openings.at(i - 1)).length
    assert.equal(count, frame.cameraRig === 'gimbal' ? 8 : frame.prop === 7 ? 7 : 6)
    for (const s of spinners) s.blades.visible = true
    spinBells(instances, spinners)
    assert.equal(instances.geometry.drawRange.count, parked)
    disposeTree(instances)
    disposeTree(scene)
  })
}
