import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { frameById } from '../src/sim/fleet'
import { Library } from '../src/view/library'
import { Visibility } from '../src/view/visibility'
import { disposeTree } from '../src/view/studio'
import { Grid, modelSolid, type CollisionModel } from '../src/world/collision'
import { collisionData } from '../src/world/collision-data'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'
import { treeProfile } from '../src/world/tree-profile'
import { addColliders } from '../src/world/object-colliders'
import type { Prop, Solid } from '../src/world/objects'

const images = new KTX2Loader()
const loader = new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .setKTX2Loader(images)
  .register((parser) => {
    parser.loadTextureImage = async () => new T.Texture()
    return { name: 'collisionGeometry' }
  })
const load = (name: string) =>
  loader.parseAsync(
    Uint8Array.from(readFileSync(new URL('../public/models/' + name + '.glb', import.meta.url))).buffer,
    '',
  )

async function reference(name: CollisionModel, w: number, h: number, d: number, yaw: number) {
  const { scene } = await load(name)
  scene.updateMatrixWorld(true)
  const bounds = new T.Box3().setFromObject(scene)
  const ext = bounds.getSize(new T.Vector3()),
    center = bounds.getCenter(new T.Vector3())
  const transform = new T.Matrix4()
    .makeRotationY(yaw)
    .scale(new T.Vector3(w / ext.x, h / ext.y, d / ext.z))
    .multiply(new T.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z))
  const meshes: T.Mesh[] = []
  scene.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.material = new T.MeshBasicMaterial({ side: T.DoubleSide })
      o.matrixWorld.premultiply(transform)
      meshes.push(o)
    }
  })
  return { meshes, clear: () => disposeTree(scene) }
}

test('every collision bake covers sampled triangles of its decoded, rotated and non-uniformly scaled source', async (t) => {
  let checked = 0
  for (const id of Object.keys(collisionData) as CollisionModel[]) {
    const yaw = 1.111
    const { meshes, clear } = await reference(id, 6.25, 14.33, 2.15, yaw)
    const g = new Grid([modelSolid(id, 0, 0, 0, 6.25, 14.33, 2.15, yaw)], 4)
    const p = new T.Vector3(),
      vertex = new T.Vector3()
    for (const mesh of meshes) {
      const { index, attributes } = mesh.geometry
      const stride = 3 * Math.max(1, Math.floor(index!.count / 1100))
      for (let i = 0; i < index!.count; i += stride) {
        p.setScalar(0)
        for (let j = 0; j < 3; j++) {
          vertex.fromBufferAttribute(attributes.position, index!.getX(i + j)).applyMatrix4(mesh.matrixWorld)
          p.add(vertex)
        }
        p.divideScalar(3)
        assert.ok(g.test(p, p, 0.00001), id + ' triangle ' + i / 3)
        checked++
      }
    }
    clear()
  }
  t.diagnostic(checked + ' surface points checked')
})

test('shots hit the same tower, open shed and two cargo ends as the full resolution triangles', async () => {
  async function check(name: CollisionModel, w: number, h: number, d: number, yaw: number, paths: number[][]) {
    const { meshes, clear } = await reference(name, w, h, d, yaw)
    const grid = new Grid([modelSolid(name, 0, 0, 0, w, h, d, yaw)], 4)
    for (const [x, y, z, X, Y, Z, hit] of paths) {
      const a = new T.Vector3(x, y, z),
        b = new T.Vector3(X, Y, Z)
      const ray = new T.Raycaster(a, b.clone().sub(a).normalize(), 0, a.distanceTo(b))
      const visible = ray.intersectObjects(meshes, false).length > 0
      assert.equal(visible, !!hit, name + ' triangle reference')
      assert.equal(grid.test(a, b, 0), visible, name)
      assert.equal(grid.test(b, a, 0), visible, name)
    }
    clear()
  }
  await check('mesh-tower', 7.6, 18, 7.6, 0, [
    [3.4, 6, -9, 3.4, 6, 9, 0],
    [0, 6, -9, 0, 6, 9, 1],
    [3.4, 6, 0, 3.4, 12, 0, 1],
  ])
  await check('shed', 23, 6.4, 11, Math.PI / 2, [
    [-10, 2, 0, 2, 2, 0, 0],
    [2, 2, 0, 8, 2, 0, 1],
    [2, 2, 0, 2, 8, 0, 1],
  ])
  await check('mesh-cargo', 68, 10, 16, Math.PI / 2, [
    [-10, 6, 33.9, 10, 6, 33.9, 0],
    [-10, 6, -33.9, 10, 6, -33.9, 0],
    [-10, 6, -29, 10, 6, -29, 1],
    [-10, 6, 29, 10, 6, 29, 1],
    [-10, 4, 31, 10, 4, 31, 1],
    [-10, 3, -33.9, 10, 3, -33.9, 1],
  ])
})

test('all three drawn trunk index levels meet the same physical stem and terrain anchor', async (t) => {
  const names = ['fir', 'pine', 'sapling', 'coastal', 'coastal2']
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async (url: string) => {
    const id = url.split('/').at(-1)!.replace('.glb', '')
    return names.includes(id) ? load(id) : { scene: new T.Group(), parser: {} }
  })
  const frame = frameById('spark5')!
  for (const id of names) {
    const island = id.startsWith('coastal')
    const site = new Site(placeById(island ? 'islands' : 'metro')!, frame)
    const h = island ? 8 : id === 'sapling' ? 6 : 20,
      w = h * (island ? 0.91 : 0.45)
    const p: Prop = {
      kind: 'tree',
      x: 3,
      y: h / 2,
      z: -12,
      w,
      h,
      d: w,
      seed: id === 'fir' || id === 'coastal' ? 0.273 : 0.548,
    }
    site.props.splice(0, site.props.length, p)
    const tree = treeProfile(p, site.place)
    assert.equal(tree.model, id)
    const jobs: Promise<void>[] = []
    const library = new Library(site, 'high', new Visibility(), {
      decoder: images,
      add: (job) => {
        jobs.push(job)
      },
      sunlight: () => 1,
    })
    await Promise.all(jobs)
    const camera = new T.PerspectiveCamera(100, 1, 0.01, 1000)
    camera.position.set(0, h / 2, 0)
    camera.updateMatrixWorld()
    const view = new T.Frustum().setFromProjectionMatrix(
      new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    library.focus(camera.position, view)
    const stems = library.children.filter(
      (m): m is T.InstancedMesh =>
        m instanceof T.InstancedMesh &&
        !!m.instanceColor &&
        /_trunk_|_small_bark|island_tree_0[12]$/.test(m.material.name),
    )
    assert.equal(stems.length, 3)
    const world = new T.Matrix4()
    stems.find((m) => m.count > 0)!.getMatrixAt(0, world)
    // Above the 40 cm city planter with room for a 16 cm aircraft hull.
    const y = 0.1 * h
    const radius = tree.stemWidth * (0.55 - (0.37 * y) / tree.stemHeight)
    const solids: Solid[] = []
    addColliders(solids, p, site.place, () => 0)
    const grid = new Grid(solids, 4)
    for (const part of stems) {
      const { index, attributes } = part.geometry
      const vertices = Array.from({ length: attributes.position.count }, (_, i) =>
        new T.Vector3().fromBufferAttribute(attributes.position, i).applyMatrix4(world),
      )
      const cut = new T.Box3()
      for (let i = 0; i < index!.count; i += 3)
        for (let j = 0; j < 3; j++) {
          const a = vertices[index!.getX(i + j)],
            b = vertices[index!.getX(i + ((j + 1) % 3))]
          if (a.y < y !== b.y < y) cut.expandByPoint(a.clone().lerp(b, (y - a.y) / (b.y - a.y)))
        }
      assert.ok(!cut.isEmpty())
      const c = cut.getCenter(new T.Vector3()),
        size = cut.getSize(new T.Vector3())
      assert.ok(Math.hypot(c.x - p.x, c.z - p.z) < 0.015 * w, id)
      assert.ok(Math.abs(0.5 * Math.max(size.x, size.z) - radius) < 0.012 * w, id)
      assert.ok(grid.test(c, c, 0))
      const outside = new T.Vector3(p.x + radius + 0.18, y, p.z)
      assert.ok(!grid.test(outside, outside, 0.16))
    }
    library.release()
    disposeTree(library)
  }
})
