import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fleet, motorArms } from '../src/sim/fleet'

function readGlb(id: string) {
  const glb = readFileSync(new URL('../public/models/' + id + '.glb', import.meta.url))
  assert.equal(glb.subarray(0, 4).toString(), 'glTF')
  assert.equal(glb.readUInt32LE(8), glb.length)
  const end = 20 + glb.readUInt32LE(12)
  return { g: JSON.parse(glb.subarray(20, end).toString()), binary: glb.subarray(end + 8) }
}

for (const frame of fleet)
  if (frame.kind === 'quad')
    test(frame.id + ' rig matches the actual four Blender shaft centres', () => {
      const { x, z } = motorArms(frame)
      assert.ok(Math.abs(2 * Math.hypot(x, z) - frame.span) < 1e-8)
      const { g, binary } = readGlb(frame.name.split(' ')[0].toLowerCase())
      assert.ok(g.materials.some((m: { name: string }) => m.name === 'Lime'))
      const root = g.nodes[0]
      assert.ok(Math.abs(root.translation[1] + frame.clearance) < 0.00005)
      const caps = g.meshes[0].primitives.filter(
        (p: { material: number }) => g.materials[p.material].name === 'Titanium',
      )
      const distances = [1, 1, 1, 1]
      for (const cap of caps) {
        const pos = g.accessors[cap.attributes.POSITION],
          buf = g.bufferViews[pos.bufferView]
        assert.equal(pos.componentType, 5123)
        for (let j = 0; j < pos.count; j++) {
          const coord = (k: number) =>
            root.translation[k] +
            root.scale[k] *
              binary.readUInt16LE((buf.byteOffset || 0) + (pos.byteOffset || 0) + j * (buf.byteStride ?? 6) + 2 * k)
          const xx = coord(0),
            yy = coord(1),
            zz = coord(2)
          if (frame.hubY !== undefined ? Math.abs(yy - frame.hubY) > 0.009 : yy < 0.0225) continue
          const i = Number(xx > 0) + 2 * Number(zz > 0)
          distances[i] = Math.min(distances[i], Math.hypot(Math.abs(xx) - x, Math.abs(zz) - z))
        }
      }
      // No centre vertex is required on the cap, which is a 2.5 mm radius screw.
      assert.ok(
        distances.every((d) => d < 0.0026),
        String(distances),
      )
    })

test('packed rock levels index the original vertex buffers in strict descending order', () => {
  const levels = JSON.parse(readFileSync('public/models/rock-indices.json', 'utf-8')) as Record<string, number[][]>
  assert.equal(Object.keys(levels).length, 8)
  for (const [id, lists] of Object.entries(levels)) {
    const { g } = readGlb(id)
    const prim = g.meshes[0].primitives[0]
    const count = g.accessors[prim.attributes.POSITION].count
    let prior = g.accessors[prim.indices].count
    assert.equal(lists.length, 2)
    for (const list of lists) {
      assert.ok(list.length > 0 && list.length < prior && list.length % 3 === 0)
      assert.ok(list.every((i) => Number.isInteger(i) && i >= 0 && i < count))
      prior = list.length
    }
  }
})

test('all shipped scene models have embedded buffers and textures', async () => {
  const { readdir } = await import('node:fs/promises')
  const models = (await readdir('public/models')).filter((file) => file.endsWith('.glb'))
  assert.ok(models.length >= 60)
  for (const file of models) {
    const { g, binary } = readGlb(file.slice(0, -4))
    assert.equal(g.buffers.length, 1, file)
    assert.ok(!g.buffers[0].uri && g.buffers[0].byteLength <= binary.length, file)
    for (const im of g.images ?? []) assert.ok(im.bufferView !== undefined && !im.uri, file)
  }
})
