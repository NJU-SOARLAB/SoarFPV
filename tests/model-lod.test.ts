import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import * as T from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { frameById } from '../src/sim/fleet'
import { Library } from '../src/view/library'
import {
  modelGeometries,
  modelLevel,
  modelPixelScale,
  readModelIndices,
  shadowPixelScale,
  type ModelIndices,
} from '../src/view/model-lod'
import { ModelDraws, type Placement } from '../src/view/model-lod-draw'
import { batchPaint } from '../src/view/models/palette'
import { Occlusion } from '../src/view/occlusion'
import { RegionStream } from '../src/view/streaming'
import { disposeTree } from '../src/view/studio'
import { Visibility } from '../src/view/visibility'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'

// Use the real glTF parser and meshopt decoder. Only image decoding needs
// a browser, so return a fresh texture for each requested image here.
const models = new URL('../public/models/', import.meta.url)
function loader(decoder: KTX2Loader) {
  return new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .setKTX2Loader(decoder)
    .register((parser) => {
      parser.loadTextureImage = async () => new T.Texture()
      return { name: 'testImages' }
    })
}
function load(glb: GLTFLoader, id: string) {
  const bytes = readFileSync(new URL(id + '.glb', models))
  return glb.parseAsync(Uint8Array.from(bytes).buffer, '')
}

test('packed scene GLBs use their own meshopt indices and share all vertex channels after material batching', async (t) => {
  const decoder = new KTX2Loader()
  const glb = loader(decoder)
  const totals = [0, 0, 0]
  let reduced = 0,
    streamed = 0,
    merged = 0
  for (const file of readdirSync(models).filter((f) => f.endsWith('.glb'))) {
    const id = file.slice(0, -4)
    const { scene, parser } = await load(glb, id)
    const levels = await readModelIndices(scene, parser)
    if (!levels.size) {
      disposeTree(scene)
      continue
    }
    reduced++
    const expected = [0, 0, 0]
    const parts: T.Mesh[] = []
    scene.traverse((o) => {
      if (o instanceof T.Mesh) parts.push(o)
    })
    for (const part of parts) {
      const g = part.geometry
      let index = g.index!
      expected[0] += index.count
      for (let l = 0; l < 2; l++) {
        const raw = g.userData.soarLod?.[l]
        if (raw) index = await parser.getDependency('accessor', raw.accessor)
        assert.equal(levels.get(g)?.[l].index ?? g.index, index, id)
        expected[l + 1] += index.count
      }
      if (part.material instanceof T.MeshStandardMaterial && part.material.userData.soarResolution) streamed++
    }
    const paint = ['lift', 'racking', 'shed', 'bench', 'barn', 'lodge'].includes(id)
    if (paint) batchPaint(scene, levels)
    const actual = [0, 0, 0]
    scene.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const variants = modelGeometries(o.geometry, levels)
      if (paint) {
        assert.ok(o.geometry.hasAttribute('paintColor'))
        merged++
      }
      for (const [l, g] of variants.entries()) {
        const index = g.index!
        actual[l] += index.count
        for (const key in o.geometry.attributes) assert.equal(g.attributes[key], o.geometry.attributes[key], id)
        if (paint) {
          // Check each triangle index, even on null levels where a tiny
          // colour primitive borrows its previous level.
          let start = 0,
            offset = 0
          for (const part of parts) {
            const src =
              l === 0 ? part.geometry.index! : (levels.get(part.geometry)?.[l - 1].index ?? part.geometry.index!)
            for (let i = 0; i < src.count; i++) assert.equal(index.getX(start++), src.getX(i) + offset, id)
            offset += part.geometry.attributes.position.count
          }
        }
      }
      for (const extra of new Set(variants.slice(1))) if (extra !== o.geometry) extra.dispose()
    })
    assert.deepEqual(actual, expected, id)
    assert.ok(actual[0] > actual[1] && actual[1] > actual[2], id)
    for (let l = 0; l < 3; l++) totals[l] += actual[l] / 3
    disposeTree(scene)
  }
  decoder.dispose()
  assert.equal(reduced, 52)
  assert.equal(merged, 6)
  assert.equal(streamed, 14)
  t.diagnostic(JSON.stringify({ reduced, streamed, merged, triangles: totals }))
})

test('selection has hysteresis, follows native resolution and zoom, and protects the more detailed XR eye', () => {
  const pick = (px: number, previous = 0) => modelLevel(px, 0.003, 0.01, previous)
  assert.equal(pick(200), 0)
  assert.equal(pick(180), 1)
  assert.equal(pick(220, 1), 1)
  assert.equal(pick(240, 1), 0)
  assert.equal(pick(60), 1)
  assert.equal(pick(54), 2)
  assert.equal(pick(68, 2), 2)
  assert.equal(pick(72, 2), 1)
  const left = new T.PerspectiveCamera(90, 1, 0.05, 1000)
  const bounds = new T.Sphere(new T.Vector3(0, 0, -20), 1)
  const px = modelPixelScale(left, 1440, bounds)
  assert.ok(px > 37 && px < 39)
  assert.equal(pick(px), 2)
  assert.equal(pick(modelPixelScale(left, 2160, bounds)), 1)
  const right = left.clone()
  right.zoom = 2
  right.updateProjectionMatrix()
  right.viewport = new T.Vector4(1440, 0, 1440, 1440)
  const stereo = new T.ArrayCamera([left, right])
  assert.ok(Math.abs(modelPixelScale(stereo, 1440, bounds) - 2 * px) < 1e-6)
  right.viewport.z = 2160
  assert.ok(Math.abs(modelPixelScale(stereo, 1440, bounds) - 3 * px) < 1e-6)
  bounds.center.x = 18
  assert.ok(modelPixelScale(left, 1440, bounds) > px)
  bounds.center.set(0, 0, -1)
  assert.equal(modelPixelScale(left, 1440, bounds), Infinity)
  assert.equal(modelPixelScale(undefined, 1440, bounds), Infinity)
})

function spot(x: number, z: number, pin = 0): Placement {
  return {
    x,
    y: -0.5,
    z,
    w: 1,
    h: 1,
    d: 1,
    span: 1,
    radius: 0.87,
    range: 0,
    distance: 1e6,
    shade: 0.8,
    tilt: undefined,
    pin,
    yaw: 0,
    eyeLevel: 0,
    sunLevel: 0,
  }
}
const view = new T.PerspectiveCamera(90, 1, 0.05, 1000)
const sun = new T.OrthographicCamera(-83, 83, 83, -83, 0.1, 500)
function frustum(camera: T.Camera) {
  camera.updateMatrixWorld()
  return new T.Frustum().setFromProjectionMatrix(
    new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  )
}
const main = frustum(view),
  light = frustum(sun)
const shadowScale = shadowPixelScale(light, 2048)
function draws() {
  const group = new T.Group()
  const base = new T.BoxGeometry()
  const levels: ModelIndices = new Map([
    [
      base,
      [
        { index: new T.Uint16BufferAttribute(base.index!.array.slice(0, 24), 1), error: 0.003 },
        { index: new T.Uint16BufferAttribute(base.index!.array.slice(0, 12), 1), error: 0.015 },
      ],
    ],
  ])
  const parts = [0xffffff, 0x8f4223].map((color) => ({
    source: new T.Mesh(base, new T.MeshStandardMaterial({ color })),
    normalize: new T.Matrix4(),
  }))
  const lists = new ModelDraws(group, parts, levels, 6, true)
  const meshes = group.children as T.InstancedMesh[]
  const active = (shadow: boolean) => meshes.filter((o) => o.castShadow === shadow && o.count > 0)
  return { group, lists, active }
}

test('eye and sun select independent levels and camera occlusion never removes a shadow caster', () => {
  assert.ok(Math.abs(shadowScale - 2048 / 166) < 1e-6)
  const { group, lists, active } = draws()
  const near = spot(0, -3)
  lists.submit([near], main, light, view, 1440, shadowScale)
  assert.equal(active(false)[0].geometry.index!.count, 36)
  assert.equal(active(true)[0].geometry.index!.count, 12)
  const middle = spot(0, -10),
    outside = spot(40, -10)
  lists.submit([middle, outside], main, light, view, 1440, shadowScale)
  assert.equal(active(false)[0].geometry.index!.count, 24)
  assert.equal(active(false)[0].count, 1)
  assert.equal(active(true)[0].count, 2)
  assert.equal(active(true)[0].layers.mask, 2)
  const hidden = new Occlusion({
    place: placeById('metro')!,
    props: [{ kind: 'office', x: 0, y: 0, z: -5, w: 4, h: 4, d: 2, seed: 0.1 }],
  })
  hidden.update(view)
  lists.submit([middle, outside], main, light, view, 1440, shadowScale, undefined, hidden)
  assert.equal(active(false).length, 0)
  assert.equal(active(true)[0].count, 2)
  const far = spot(0, -90)
  lists.submit([far], main, undefined, view, 1440, Infinity)
  assert.equal(active(false)[0].geometry.index!.count, 12)
  assert.equal(active(true).length, 0)
  disposeTree(group)
})

test('material siblings share matrices and only changing rows are marked for upload', () => {
  const { group, lists, active } = draws()
  const spots = [spot(0, -4), spot(1, -4, 1), spot(-1, -4, 2)]
  const shifts = { array: new Float32Array(3) }
  const submit = () => lists.submit(spots, main, light, view, 1440, shadowScale, shifts)
  submit()
  const [a, b] = active(false)
  assert.equal(a.instanceMatrix, b.instanceMatrix)
  assert.equal(a.instanceColor, b.instanceColor)
  assert.notEqual(a.instanceMatrix, active(true)[0].instanceMatrix)
  const matrix = a.instanceMatrix
  const version = matrix.version
  const colorVersion = a.instanceColor!.version
  matrix.clearUpdateRanges()
  submit()
  assert.equal(matrix.version, version)
  shifts.array[1] = 0.25
  submit()
  assert.equal(matrix.version, version + 1)
  assert.deepEqual(matrix.updateRanges, [{ start: 16, count: 16 }])
  assert.equal(matrix.array[16 + 13], -0.25)
  shifts.array[2] = 0.125
  submit()
  assert.deepEqual(matrix.updateRanges, [{ start: 16, count: 32 }])
  submit()
  assert.equal(matrix.version, version + 2)
  assert.equal(a.instanceColor!.version, colorVersion)
  disposeTree(group)
})

test('a tiny second batch is drawn at higher detail without duplicating the instance', () => {
  const { group, lists, active } = draws()
  const near = spot(0, -3),
    far = spot(0, -80)
  lists.submit([near, far], main, undefined, view, 1440, Infinity)
  assert.equal(far.eyeLevel, 2)
  assert.equal(active(false).length, 2)
  assert.ok(active(false).every((m) => m.count === 2 && m.geometry.index!.count === 36))
  lists.submit([far], main, undefined, view, 1440, Infinity)
  assert.ok(active(false).every((m) => m.count === 1 && m.geometry.index!.count === 12))
  disposeTree(group)
})

function library(decoder: KTX2Loader) {
  const jobs: Promise<void>[] = []
  const assets = { decoder, add: (p: Promise<void>) => jobs.push(p), sunlight: () => 1 }
  const site = new Site(placeById('metro')!, frameById('spark5')!)
  site.props.length = 0
  site.props.push({ kind: 'car', x: 0, y: 1, z: -180, w: 1.8, h: 2, d: 4.2, seed: 0.001 })
  const lib = new Library(site, 'high', new Visibility(), assets)
  return { lib, ready: Promise.all(jobs) }
}

test('Library registers the baked material once, submits real GLB index levels and releases shared resources', async (t) => {
  const decoder = new KTX2Loader()
  const glb = loader(decoder)
  const src = await load(glb, 'mesh-coupe')
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => src)
  const registration = t.mock.method(RegionStream.prototype, 'register')
  const { lib, ready } = library(decoder)
  await ready
  const motion = new T.Vector3(0, 0, -12)
  const updates = t.mock.method(lib.stream, 'update', () => {})
  const stopping = t.mock.method(lib.stream, 'dispose')
  lib.focus(view.position, main, light, view, 1440, motion, 0.016)
  assert.equal(updates.mock.callCount(), 1)
  assert.equal(updates.mock.calls[0].arguments[3], motion)
  assert.equal(registration.mock.callCount(), 1)
  const [id, mat] = registration.mock.calls[0].arguments
  assert.equal(id, 'mesh-coupe')
  assert.equal(mat.userData.soarResolution, 1024)
  assert.equal(mat.map!.anisotropy, 4)
  assert.equal(mat.aoMap, mat.metalnessMap)
  assert.equal(mat.aoMapIntensity, 0.54)
  const instances = lib.children as T.InstancedMesh[]
  assert.equal(instances.length, 6)
  const current = instances.find((m) => !m.castShadow && m.count)!
  assert.equal(current.material, mat)
  const primitive = src.parser.json.meshes[0].primitives[0]
  const counts = [primitive.indices, ...primitive.extras.soarLod.map((l: { accessor: number }) => l.accessor)].map(
    (index) => src.parser.json.accessors[index].count,
  )
  assert.equal(current.geometry.index!.count, counts[2])
  const moving = view.clone()
  const active = () => instances.find((m) => !m.castShadow && m.count)!.geometry.index!.count
  for (const [z, level] of [
    [-100, 1],
    [-170, 0],
    [0, 2],
  ]) {
    moving.position.z = z
    lib.focus(moving.position, frustum(moving), light, moving, 1440)
    assert.equal(active(), counts[level])
  }
  lib.focus(view.position, main, light)
  assert.equal(active(), counts[0])
  assert.equal(instances.find((m) => m.castShadow && m.count)!.geometry.index!.count, counts[0])
  const released = new Set<unknown>()
  const resources = new Set<{ addEventListener(type: 'dispose', callback: () => void): void }>([
    mat,
    mat.map!,
    mat.aoMap!,
    mat.normalMap!,
  ])
  for (const mesh of instances) {
    resources.add(mesh)
    resources.add(mesh.geometry)
    resources.add(mesh.instanceMatrix)
    if (mesh.instanceColor) resources.add(mesh.instanceColor)
  }
  for (const resource of resources) resource.addEventListener('dispose', () => released.add(resource))
  lib.release()
  lib.release()
  assert.equal(stopping.mock.callCount(), 1)
  disposeTree(lib)
  assert.equal(released.size, resources.size)
  decoder.dispose()
})

test('a GLB that completes after scene teardown disposes its original resources', async (t) => {
  const decoder = new KTX2Loader()
  const src = await load(loader(decoder), 'mesh-coupe')
  let finish!: (src: GLTF) => void
  const pending = new Promise<GLTF>((resolve) => {
    finish = resolve
  })
  t.mock.method(GLTFLoader.prototype, 'loadAsync', () => pending)
  let disposed = false
  src.scene.traverse((o) => {
    if (o instanceof T.Mesh)
      o.geometry.addEventListener('dispose', () => {
        disposed = true
      })
  })
  const { lib, ready } = library(decoder)
  lib.release()
  finish(src)
  await ready
  assert.ok(disposed)
  assert.equal(lib.children.length, 0)
  decoder.dispose()
})
