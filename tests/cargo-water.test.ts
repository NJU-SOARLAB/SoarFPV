import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { frameById } from '../src/sim/fleet'
import { cargoHull, cargoPlacement, moorings } from '../src/view/cargo-water'
import { Library } from '../src/view/library'
import { RegionStream } from '../src/view/streaming'
import { Visibility } from '../src/view/visibility'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'

const site = (id: 'docks' | 'islands', frame = 'spark5') => new Site(placeById(id)!, frameById(frame)!)

test('draft follows the paint boundary and keeps the obstacle top and both quay headings', () => {
  const headings = new Set<number>()
  for (const id of ['docks', 'islands'] as const)
    for (const frame of ['spark5', 'trainer']) {
      const s = site(id, frame)
      const water = s.water!
      for (const p of s.props.filter((o) => o.kind === 'ship')) {
        const original = { ...p }
        const { h, y, stern } = cargoPlacement(p, water)
        assert.ok(Math.abs((water - y) / h - (id === 'docks' ? 0.185 : 0.2)) < 1e-9)
        assert.equal(y + h, p.y + 0.5 * p.h)
        assert.deepEqual(p, original)
        headings.add(stern)
        const { distance } = cargoHull(p, water)
        assert.ok(distance(p.x, p.z) < -0.46 * p.w)
        assert.ok(distance(p.x, p.z - 0.47 * stern * p.d) > 0)
        assert.ok(distance(p.x, p.z + 0.47 * stern * p.d) < 0)
      }
    }
  assert.equal(headings.size, 2)
})

test('the waterline tracks actual packed hull triangles along each side, the bow and the transom', async (t) => {
  const decoder = new KTX2Loader()
  t.after(() => decoder.dispose())
  const loader = new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .setKTX2Loader(decoder)
    .register((parser) => {
      parser.loadTextureImage = async () => new T.Texture()
      return { name: 'testImages' }
    })
  const bytes = readFileSync(new URL('../public/models/mesh-cargo.glb', import.meta.url))
  const source = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
  const { scene } = source
  scene.updateMatrixWorld(true)
  const bounds = new T.Box3().setFromObject(scene)
  const extent = bounds.getSize(new T.Vector3())
  for (const id of ['docks', 'islands'] as const) {
    const s = site(id)
    const p = s.props.find((o) => o.kind === 'ship')!
    const water = s.water!
    const { h, y, stern } = cargoPlacement(p, water)
    const { distance } = cargoHull(p, water)
    let samples = 0
    let peak = 0
    let sum = 0
    scene.traverse((mesh) => {
      if (!(mesh instanceof T.Mesh)) return
      const g: T.BufferGeometry = mesh.geometry
      const i = g.index!
      const position = g.attributes.position
      // Library normalizes the entire glTF scene before the quarter turn.
      const vertices = Array.from({ length: position.count }, (_, j) => {
        const v = new T.Vector3().fromBufferAttribute(position, j).applyMatrix4(mesh.matrixWorld)
        v.sub(bounds.min).divide(extent)
        return new T.Vector3(p.x - stern * (v.z - 0.5) * p.w, y + h * v.y, p.z + stern * (v.x - 0.5) * p.d)
      })
      const v = new T.Vector3()
      const cut: T.Vector3[] = []
      for (let k = 0; k < i.count; k += 3) {
        cut.length = 0
        for (let e = 0; e < 3; e++) {
          const a = vertices[i.getX(k + e)]
          const b = vertices[i.getX(k + ((e + 1) % 3))]
          const below = a.y < water
          if (below !== b.y < water) cut.push(a.clone().lerp(b, (water - a.y) / (b.y - a.y)))
        }
        if (cut.length !== 2) continue
        const steps = Math.max(1, Math.ceil(cut[0].distanceTo(cut[1]) / 0.12))
        for (let j = 0; j <= steps; j++) {
          v.lerpVectors(cut[0], cut[1], j / steps)
          const error = Math.abs(distance(v.x, v.z))
          samples++
          sum += error
          peak = Math.max(peak, error)
        }
      }
    })
    t.diagnostic(JSON.stringify({ id, samples, mean: sum / samples, peak }))
    assert.ok(samples > 1000)
    assert.ok(sum / samples < 0.045)
    assert.ok(peak < 0.2)
  }
  // Check the same transform reaches the real draw and streaming bounds.
  const s = site('docks')
  const ships = s.props.filter((p) => p.kind === 'ship')
  s.props.splice(0, s.props.length, ...ships)
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async () => source)
  const register = t.mock.method(RegionStream.prototype, 'register')
  const jobs: Promise<void>[] = []
  const library = new Library(s, 'high', new Visibility(), {
    decoder,
    add: (p) => jobs.push(p),
    sunlight: () => 1,
  })
  await Promise.all(jobs)
  const [id, , spots] = register.mock.calls[0].arguments
  assert.equal(id, 'mesh-cargo')
  assert.equal(spots.length, ships.length)
  for (const [i, spot] of spots.entries()) {
    const { y, h } = cargoPlacement(ships[i], s.water!)
    assert.equal(spot.y, y)
    assert.equal(spot.h, h)
    assert.equal(spot.distance, 2200 ** 2)
  }
  library.dispose()
})

test('ships omitted for a course or buried in terrain leave no extra sea geometry', () => {
  const dock = site('docks', 'atlas7')
  assert.equal(
    dock.props.some((p) => p.kind === 'ship'),
    false,
  )
  assert.equal(moorings(dock), undefined)
  const { props, water } = site('islands')
  assert.equal(moorings({ props, water, height: () => 10 }), undefined)
  assert.equal(moorings({ props, water: undefined, height: () => -50 }), undefined)
})

test('adaptive waves share every interior edge and cover the original sea in a single indexed mesh', (t) => {
  for (const s of [site('docks'), site('islands'), site('islands', 'turbine')]) {
    const { geometry } = moorings(s)!
    const { position, cargoDistance, cargoAnchor } = geometry.attributes
    const index = geometry.index!
    assert.ok(index.count / 3 < 21000)
    assert.equal(cargoDistance.count, position.count)
    assert.equal(cargoAnchor.count, position.count)
    assert.equal(geometry.groups.length, 0)
    const use = new Map<number, number>()
    let area = 0
    let crossing = 0
    for (let j = 0; j < index.count; j += 3) {
      const a = index.getX(j)
      const b = index.getX(j + 1)
      const c = index.getX(j + 2)
      const twiceArea =
        (position.getX(b) - position.getX(a)) * (position.getY(c) - position.getY(a)) -
        (position.getY(b) - position.getY(a)) * (position.getX(c) - position.getX(a))
      assert.ok(twiceArea > 0)
      area += 0.5 * twiceArea
      for (let e = 0; e < 3; e++) {
        const x = index.getX(j + e)
        const y = index.getX(j + ((e + 1) % 3))
        const key = Math.min(x, y) * position.count + Math.max(x, y)
        use.set(key, 1 + (use.get(key) ?? 0))
        if (cargoDistance.getX(x) * cargoDistance.getX(y) < 0) {
          const length = Math.hypot(position.getX(x) - position.getX(y), position.getY(x) - position.getY(y))
          assert.ok(length < 1.74)
          crossing++
        }
      }
    }
    assert.ok(crossing > 500)
    assert.ok(Math.abs(area - 10000 ** 2) < 0.1)
    for (const [key, count] of use) {
      if (count === 2) continue
      const x = Math.floor(key / position.count)
      const y = key % position.count
      assert.equal(count, 1)
      const east = Math.abs(position.getX(x)) === 5000 && position.getX(x) === position.getX(y)
      const north = Math.abs(position.getY(x)) === 5000 && position.getY(x) === position.getY(y)
      assert.ok(east || north)
    }
    t.diagnostic(JSON.stringify({ site: s.place.id, frame: s.frame.id, triangles: index.count / 3 }))
    geometry.dispose()
  }
})
