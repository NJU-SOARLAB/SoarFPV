// Reduce only triangle indices. Each LOD keeps the original packed scan's
// vertex coordinates, UVs, material and transformation.
import { readFile, writeFile } from 'node:fs/promises'
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import { strict as assert } from 'node:assert'
await MeshoptSimplifier.ready
const models = ['stone', 'lichen', 'sandstone', 'mesh-rock', 'duplex', 'talus', 'reef', 'escarpment']
const records = {}
for (const id of models) {
  const data = await readFile('public/models/' + id + '.glb')
  const length = data.readUInt32LE(12)
  const gltf = JSON.parse(data.subarray(20, 20 + length))
  const start = 28 + length
  function unpack(index, dimensions) {
    const a = gltf.accessors[index]
    assert.equal(a.componentType, 5123)
    const v = gltf.bufferViews[a.bufferView]
    const base = start + (v.byteOffset ?? 0) + (a.byteOffset ?? 0)
    const stride = v.byteStride ?? dimensions * 2
    const numbers = new Float32Array(a.count * dimensions)
    for (let i = 0; i < a.count; i++)
      for (let j = 0; j < dimensions; j++) {
        numbers[dimensions * i + j] = data.readUInt16LE(base + i * stride + j * 2)
      }
    return numbers
  }
  assert.equal(gltf.meshes.length, 1)
  assert.equal(gltf.meshes[0].primitives.length, 1)
  const m = gltf.meshes[0].primitives[0]
  const indices = Uint32Array.from(unpack(m.indices, 1))
  const points = unpack(m.attributes.POSITION, 3)
  const uv = unpack(m.attributes.TEXCOORD_0, 2).map((x) => x / 65535)
  const lod = (target, error) => {
    const [result] = MeshoptSimplifier.simplifyWithAttributes(
      indices,
      points,
      3,
      uv,
      2,
      [0.024, 0.024],
      null,
      target * 3,
      error,
      ['Permissive', 'Prune'],
    )
    assert.ok(result.length > 0 && result.length % 3 === 0 && result.length < indices.length)
    return Array.from(result)
  }
  const medium = lod(416, 0.073),
    distant = lod(91, 0.23)
  console.log(id, indices.length / 3, medium.length / 3, distant.length / 3)
  records[id] = [medium, distant]
}
await writeFile('public/models/rock-indices.json', JSON.stringify(records) + '\n')
