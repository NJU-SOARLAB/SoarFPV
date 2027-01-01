import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import * as T from 'three/webgpu'
import { context } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import {
  appendTreeFoliage,
  canopyMaterial,
  canopyShape,
  crownGeometry,
  registerCanopy,
  syncCanopy,
  type Species,
} from '../src/view/canopy'
import type { ModelPart } from '../src/view/model-lod-draw'
import { Visibility } from '../src/view/visibility'
import { disposeTree } from '../src/view/studio'
import { placeById } from '../src/world/terrain'

const species: Species[] = ['pine', 'fir', 'island_tree_01', 'island_tree_02']
const field = placeById('field')!

test('all four cutouts retain eight triangles, an overhead silhouette and a stem-free UV range', () => {
  for (const image of species) {
    const g = crownGeometry(image)
    const { position, uv } = g.attributes
    assert.equal(g.index!.count, 24)
    assert.equal(position.count, 16)
    const bounds = new T.Box3().setFromBufferAttribute(position as T.BufferAttribute)
    assert.equal(bounds.min.y, -0.5)
    assert.equal(bounds.max.y, 0.5)
    const floor = { fir: 0.4, pine: 0.26, island_tree_01: 0.18, island_tree_02: 0.35 }[image]
    for (let i = 0; i < uv.count; i++) assert.ok(uv.getY(i) > floor && uv.getY(i) < 1)
    const faces: T.Vector3[] = []
    for (let i = 0; i < 24; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => new T.Vector3().fromBufferAttribute(position, g.index!.getX(i + j)))
      faces.push(b.sub(a).cross(c.sub(a)).multiplyScalar(0.5))
    }
    const coverage = (axis: T.Vector3) => faces.reduce((sum, n) => sum + Math.abs(n.dot(axis)), 0)
    assert.ok(coverage(new T.Vector3(0, 1, 0)) > 0.8)
    for (let i = 0; i < 32; i++) {
      const angle = (i * Math.PI) / 32
      const side = coverage(new T.Vector3(Math.cos(angle), 0, Math.sin(angle)))
      assert.ok(side > 1.45 && side < 2.5)
    }
    g.dispose()
  }
})

test('crown height, stem overlap and yaw match the placement across mature trees, saplings and coastal trees', () => {
  for (const id of ['field', 'sierra', 'metro', 'islands'])
    for (const seed of [0.001, 0.25, 0.876, 0.999])
      for (const h of [6, 19, 27]) {
        const w = h * (id === 'islands' ? 0.91 : 0.45)
        const p = { kind: 'tree' as const, x: 23, y: 7, z: 18, w, h, d: w, seed }
        const a = canopyShape(p, placeById(id)!)
        assert.equal(a.yaw, seed * 6.28)
        assert.ok(a.stemHeight < h * 0.66 && a.stemHeight + a.crownHeight > 1.17 * h)
        // The two island scans have broader, forked lower trunks.
        const stem = a.stemWidth / w
        assert.ok(id === 'islands' ? stem >= 0.119 && stem <= 0.152 : stem >= 0.035 && stem <= 0.048)
        assert.ok(a.treeWidth > w && a.treeWidth < 1.23 * w)
        if (id === 'islands') assert.ok(a.image.startsWith('island_tree_'))
        else if (h < 8) assert.equal(a.image, 'pine')
      }
})

test('the generated shader lights instanced crowns at vertices and samples the cutout just once per fragment', () => {
  // Build the WGSL on the CPU. This renderer stub supplies feature flags only.
  const renderer = {
    backend: {
      isWebGPUBackend: true,
      utils: { getTextureSampleData: () => ({ primarySamples: 1 }) },
      capabilities: { getUniformBufferLimit: () => 65536 },
    },
    debug: { diagnostics: {} },
    getRenderTarget: () => null,
    getMRT: () => null,
    contextNode: context(),
    library: { fromMaterial: (m: T.Material) => m },
    samples: 4,
    depth: true,
    lighting: { enabled: false },
    hasFeature: () => false,
    getOutputRenderTarget: () => null,
    coordinateSystem: T.WebGPUCoordinateSystem,
  } as unknown as T.Renderer
  const map = new T.Texture()
  const mat = canopyMaterial('fir', map, field)
  assert.ok(!mat.map && mat.alphaToCoverage && mat.alphaTest < 0.22)
  const mesh = new T.InstancedMesh(crownGeometry('fir'), mat, 12)
  mesh.instanceColor = new T.StorageInstancedBufferAttribute(12, 3)
  mesh.instanceMatrix = new T.StorageInstancedBufferAttribute(12, 16)
  const builder = new T.WGSLNodeBuilder(mesh, renderer) as T.WGSLNodeBuilder & {
    build(): void
    vertexShader: string
    fragmentShader: string
  }
  builder.scene = new T.Scene()
  builder.camera = new T.PerspectiveCamera()
  builder.build()
  assert.match(builder.vertexShader, /foliageLight\s*\(\s*positionLocal, normalLocal/)
  assert.doesNotMatch(builder.fragmentShader, /foliageLight/)
  assert.equal(builder.fragmentShader.match(/textureSample\s*\(/g)?.length, 1)
  assert.match(builder.fragmentShader, /discard/)
  disposeTree(mesh)
  map.dispose()
})

test('only the selected near models replace their stems, with exact restoration on budget changes', () => {
  for (const pinned of [true, false]) {
    const visibility = new Visibility()
    const items = Array.from({ length: 19 }, (_, i) => ({
      pin: pinned ? i + 1 : 0,
      transform: new T.Matrix4().makeScale(2, 6, 2).setPosition(18.15, 4, -87.1 + i * 4),
    }))
    const material = new T.MeshBasicMaterial()
    const make = (crown: boolean) => {
      const attr = pinned
        ? new T.StorageBufferAttribute(items.length, 16)
        : new T.InstancedBufferAttribute(new Float32Array(16 * items.length), 16)
      items.forEach(({ transform }, i) => transform.toArray(attr.array, i * 16))
      registerCanopy(visibility, attr, items, crown ? { image: 'fir', material } : undefined)
      return attr
    }
    const stems = make(false),
      crowns = make(true)
    const original = stems.array.slice()
    const spots = items.map(({ pin, transform: { elements: e } }) => ({
      x: e[12],
      z: e[14],
      pin,
      range: 18 ** 2,
      distance: 47 ** 2,
    }))
    const select = (start: number) =>
      syncCanopy(
        visibility,
        new Map([
          ['fir', { nearby: spots.slice(start, start + 8) }],
          ['mesh-cargo', { nearby: spots }],
        ]),
      )
    select(0)
    const version = stems.version
    select(0)
    assert.equal(stems.version, version)
    const inner = crowns.array[5]
    spots[0].range = 46.95 ** 2
    select(0)
    assert.ok(crowns.array[5] > inner && crowns.array[5] > 5.91)
    assert.equal(stems.version, version)
    select(1)
    assert.equal(stems.version, version + 2)
    for (let i = 0; i < items.length; i++) {
      const active = i > 0 && i <= 8
      const k = 16 * i
      assert.equal(stems.array[k + 5] < 0.001, active)
      assert.equal(crowns.array[k + 5] < 6, active)
      assert.ok(crowns.array[k + 5] > 4.2)
      for (const a of [stems, crowns])
        assert.deepEqual(a.array.slice(k + 12, k + 16), original.slice(k + 12, k + 16))
    }
    syncCanopy(visibility, new Map())
    assert.deepEqual(stems.array, original)
    assert.deepEqual(crowns.array, original)
    material.dispose()
  }
})

test('near foliage follows all five real meshopt scans within their bounds and adds at most 80 instanced triangles', async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register((parser) => {
    parser.loadTextureImage = async () => new T.Texture()
    return { name: 'canopyTestImages' }
  })
  for (const id of ['fir', 'pine', 'sapling', 'coastal', 'coastal2']) {
    const bytes = readFileSync(new URL('../public/models/' + id + '.glb', import.meta.url))
    const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
    scene.updateMatrixWorld(true)
    const box = new T.Box3().setFromObject(scene),
      size = box.getSize(new T.Vector3()),
      center = box.getCenter(new T.Vector3())
    const normalize = new T.Matrix4()
      .makeScale(1 / size.x, 1 / size.y, 1 / size.z)
      .multiply(new T.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z))
    const parts: ModelPart[] = []
    scene.traverse((o) => {
      if (o instanceof T.Mesh) parts.push({ source: o, normalize: normalize.clone().multiply(o.matrixWorld) })
    })
    const visibility = new Visibility()
    const material = new T.MeshBasicMaterial()
    for (const image of species)
      registerCanopy(visibility, new T.StorageBufferAttribute(1, 16), [], { image, material })
    const count = parts.length
    appendTreeFoliage('mesh-cargo', parts, visibility)
    assert.equal(parts.length, count)
    appendTreeFoliage(id, parts, visibility)
    assert.equal(parts.length, count + 1, id)
    const extra = parts.at(-1)!
    assert.equal(extra.source.material, material)
    const g = extra.source.geometry
    assert.ok(g.index!.count >= 3 * 34 && g.index!.count <= 3 * 80, id)
    g.computeBoundingBox()
    const b = g.boundingBox!.clone().applyMatrix4(extra.normalize)
    assert.ok(b.min.x >= -0.5 && b.max.x <= 0.5 && b.min.z >= -0.5 && b.max.z <= 0.5)
    assert.ok(b.min.y >= 0 && b.max.y <= 1 && b.max.y > 0.83, id)
    assert.ok(b.max.x - b.min.x > 0.55 && b.max.z - b.min.z > 0.55, id)
    disposeTree(extra.source)
    disposeTree(scene)
  }
})
