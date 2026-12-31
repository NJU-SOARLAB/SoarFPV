import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3, BufferGeometry, Float32BufferAttribute } from 'three'
import { quadtree, samplePatch } from '../src/view/terrain-grid'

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
