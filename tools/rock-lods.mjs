// Reduce only triangle indices. The Meshopt triangle codec may rotate a
// triangle's first vertex, which changes ties in the simplifier. Regenerate
// from the editable source GLBs, before tools/pack-geometry.mjs runs.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import { source, values } from './geometry-codec.mjs'

const [directory, output] = process.argv.slice(2)
if (!directory || !output)
  throw Error('Usage: npm run rock-lods -- source-models rock-indices.json (or - for stdout)')
await MeshoptSimplifier.ready
const models = ['stone', 'lichen', 'sandstone', 'mesh-rock', 'duplex', 'talus', 'reef', 'escarpment']
const records = {}
for (const id of models) {
  const doc = await source(join(directory, id + '.glb'))
  const { g } = doc
  assert.equal(g.meshes.length, 1)
  assert.equal(g.meshes[0].primitives.length, 1)
  const m = g.meshes[0].primitives[0]
  for (const i of [m.indices, m.attributes.POSITION, m.attributes.TEXCOORD_0])
    assert.equal(g.accessors[i].componentType, 5123)
  assert.equal(g.accessors[m.attributes.TEXCOORD_0].normalized, true)
  const indices = values(doc, m.indices, 1)
  const points = values(doc, m.attributes.POSITION, 3)
  const uv = values(doc, m.attributes.TEXCOORD_0, 2)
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
  assert.ok(distant.length < medium.length)
  console.error(id, indices.length / 3, medium.length / 3, distant.length / 3)
  records[id] = [medium, distant]
}
const json = JSON.stringify(records) + '\n'
if (output === '-') process.stdout.write(json)
else await writeFile(output, json)
