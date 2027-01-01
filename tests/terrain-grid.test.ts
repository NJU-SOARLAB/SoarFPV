import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3, BufferGeometry, Float32BufferAttribute } from 'three'
import { TerrainPins, triangleHeight } from '../src/view/terrain-pins'
import { Frustum, InstancedBufferAttribute, MeshLambertNodeMaterial } from 'three/webgpu'
import { quadtree, samplePatch, TilePool } from '../src/view/terrain-grid'

test('resident terrain capacity covers the apron, boundaries and moving LOD transitions', () => {
  const p = new Vector3()
  for (let i = -2400; i <= 2400; i += 23)
    for (let j = -2400; j <= 2400; j += 37) {
      let near = 0,
        far = 0
      quadtree(p.set(i, 7, j), 4950, (_x, _z, size) => (size >= 320 ? far++ : near++))
      assert.ok(near < 160 && far < 96 && near + far <= 256)
    }
})

test('streamed terrain uses the original heights, border skirts and area-weighted triangle normals', () => {
  const n = 17,
    side = n + 1,
    vertices: number[] = [],
    indices: number[] = []
  const data = new Float32Array(4 * (side * side + 2))
  const height = (x: number, z: number) => 37 * Math.sin(x * 0.21) + 18 * Math.sin(3 * z + x * 0.31)
  const tile = { x: -100, z: 130, size: 40, slot: 0, bounds: new Box3() }
  samplePatch(height, n, [0, n], tile, data, 0)
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const x = tile.x + (tile.size * i) / n,
        z = tile.z + (tile.size * j) / n,
        k = j * side + i
      assert.ok(Math.abs(data[4 * k] - height(x, z)) < 1e-5)
      vertices.push(x, height(x, z), z)
      if (i < n && j < n) indices.push(k, k + side, k + 1, k + 1, k + side, k + side + 1)
    }
  const geometry = new BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.computeVertexNormals()
  for (let j = 1; j < n; j++)
    for (let i = 1; i < n; i++) {
      const k = j * side + i
      const expected = new Vector3().fromBufferAttribute(geometry.attributes.normal, k)
      assert.ok(expected.distanceTo(new Vector3().fromArray(data, 4 * k + 1)) < 0.00002)
    }
  for (let i = 0; i < 2; i++) {
    const top = i * n * 4,
      bottom = (side * side + i) * 4
    assert.ok(Math.abs(data[top] - data[bottom] - (2.7 * tile.size) / n) < 0.00001)
    assert.deepEqual(data.slice(top + 1, top + 4), data.slice(bottom + 1, bottom + 4))
  }
})

test('surface attachment reads the two drawn triangles, including a nonzero slot and a shared diagonal', () => {
  const data = new Float32Array(28)
  data.set([0, 0, 0, 0, 4, 0, 0, 0, 8, 0, 0, 0, 32, 0, 0, 0], 12)
  assert.equal(triangleHeight(data, 12, 1, 0.25, 0.25), 3)
  assert.equal(triangleHeight(data, 12, 1, 0.75, 0.75), 19)
  assert.equal(triangleHeight(data, 12, 1, 0.75, 0.25), 5)
  assert.equal(triangleHeight(data, 12, 1, 1, 1), 32)
})

test('cached coarse and fine grids keep a tree rooted without moving the flight model', () => {
  const prop = Object.freeze({ kind: 'tree' as const, x: 40, y: 39, z: 20, h: 20, d: 10, w: 10, seed: 0.7 })
  const site = {
    props: [prop, { ...prop, kind: 'house' as const }],
    height: (x: number, _z: number) => 0.02 * x * x,
  }
  const pins = new TerrainPins(site)
  function patch(x: number, size: number) {
    const n = 2
    const data = new Float32Array(36)
    const tile = { x, z: 0, size, bounds: new Box3(), slot: 0 }
    samplePatch(site.height, n, [], tile, data, 0)
    return () => {
      pins.apply(tile, n, data, 0)
      pins.flush()
    }
  }
  const coarse = patch(0, 160),
    fine = patch(40, 40),
    adjacent = patch(0, 40)
  coarse()
  // On the coarse triangle the tree sits halfway to the 128 m corner.
  assert.equal(pins.shifts.array[1] + pins.ground[0], 64)
  const v = pins.shifts.version
  adjacent()
  coarse()
  assert.equal(pins.shifts.version, v)
  fine()
  assert.equal(pins.shifts.array[1], 0)
  assert.equal(pins.shifts.version, v + 1)
  coarse()
  assert.equal(pins.shifts.version, v + 2)
  assert.equal(pins.shifts.array[0], 0)
  assert.equal(pins.shifts.array[2], 0)
  assert.equal(prop.y, 39)
  pins.shifts.dispose()
})

test('terrain strip traversal preserves every triangle and diagonal, including partial blocks', () => {
  for (const n of [14, 24, 40, 41, 80]) {
    const tile = new TilePool({ height: () => 0 }, new MeshLambertNodeMaterial(), n, 1)
    const indices = tile.geometry.index!.array
    assert.equal(indices.length, n * n * 6 + n * 4 * 6)
    const side = n + 1
    const visited = new Set<number>()
    for (let i = 0; i < n * n * 6; i += 6) {
      const k = indices[i]
      assert.ok(k % side < n && Math.floor(k / side) < n)
      assert.ok(!visited.has(k))
      visited.add(k)
      assert.deepEqual(Array.from(indices.slice(i, i + 6)), [k, k + side, k + 1, k + 1, k + side, k + side + 1])
    }
    assert.equal(visited.size, n * n)
    tile.geometry.dispose()
    tile.material.dispose()
  }
})

test('terrain submits the nearest bounds first and reorders resident slots without resampling', () => {
  let samples = 0
  const site = {
    props: [],
    height: () => {
      samples++
      return 0
    },
  }
  const pins = new TerrainPins(site)
  const tile = new TilePool(site, new MeshLambertNodeMaterial(), 8, 3)
  const visible = new Frustum()
  for (const p of visible.planes) p.setComponents(0, 1, 0, 10000)
  const step = (x: number) => {
    for (const start of [40, 80, 0]) tile.request(start, 0, 40)
    tile.resolve(pins, new Vector3(x, 5, 10))
    tile.cull(visible)
    assert.equal(tile.geometry.instanceCount, 3)
    const draws = tile.geometry.getAttribute('patchInfo')
    return [0, 1, 2].map((i) => [draws.getX(i), draws.getW(i)])
  }
  const forward = step(-1),
    baked = samples
  assert.deepEqual(
    forward.map((t) => t[0]),
    [0, 40, 80],
  )
  assert.ok(baked > 0)
  assert.deepEqual(step(121), [...forward].reverse())
  assert.equal(samples, baked)
  const attribute = tile.geometry.attributes.patchInfo
  assert.ok(attribute instanceof InstancedBufferAttribute)
  const version = attribute.version
  tile.cull(visible)
  assert.equal(attribute.version, version)
  tile.geometry.dispose()
  tile.material.dispose()
  pins.shifts.dispose()
})
