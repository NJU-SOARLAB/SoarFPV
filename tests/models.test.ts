import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { Box3, InterleavedBuffer, InterleavedBufferAttribute, Vector3 } from 'three'
import { fleet, motorArms } from '../src/sim/fleet'
import { quadBodies } from '../src/view/models/quad'

const codec = 'EXT_meshopt_compression'
const widths = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }
const components = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
}
type Accessor = {
  bufferView: number
  byteOffset?: number
  type: keyof typeof widths
  componentType: keyof typeof components
  normalized?: boolean
  count: number
}
type Primitive = {
  attributes: Record<string, number>
  indices: number
  material: number
  extras?: { soarLod?: ({ accessor: number; error: number } | null)[] }
}

await MeshoptDecoder.ready

function readGlb(id: string) {
  const glb = readFileSync(new URL('../public/models/' + id + '.glb', import.meta.url))
  assert.equal(glb.subarray(0, 4).toString(), 'glTF')
  assert.equal(glb.readUInt32LE(4), 2)
  assert.equal(glb.readUInt32LE(8), glb.length)
  const end = 20 + glb.readUInt32LE(12)
  assert.equal(glb.toString('ascii', 16, 20), 'JSON')
  assert.equal(glb.readUInt32LE(end + 4), 0x004e4942)
  const g = JSON.parse(glb.toString('utf8', 20, end))
  const binary = glb.subarray(end + 8)
  assert.equal(glb.readUInt32LE(end), binary.length)
  assert.equal(g.buffers.length, 2)
  assert.equal(g.buffers[0].byteLength, binary.length)
  assert.ok(!g.buffers[0].uri && !g.buffers[1].uri)
  assert.ok(g.extensionsRequired.includes(codec) && g.extensionsUsed.includes(codec))
  assert.equal(g.buffers[1].extensions[codec].fallback, true)

  // Buffer 0 is the file payload. Buffer 1 describes the decoded ranges
  // only, so a POSITION accessor cannot be read directly from the GLB.
  const views: Buffer<ArrayBuffer>[] = []
  let fileEnd = 0,
    decodedEnd = 0
  for (const v of g.bufferViews) {
    const c = v.extensions?.[codec]
    const { byteOffset = 0, byteLength, buffer } = c ?? v
    assert.equal(buffer, 0)
    assert.equal(byteOffset, fileEnd)
    assert.ok(byteLength > 0 && byteOffset + byteLength <= binary.length)
    const bytes = binary.subarray(byteOffset, byteOffset + byteLength)
    fileEnd += Math.ceil(byteLength / 4) * 4
    if (!c) {
      assert.equal(v.target, undefined)
      views.push(bytes)
      continue
    }
    assert.equal(v.buffer, 1)
    assert.equal(v.byteOffset, decodedEnd)
    assert.equal(c.count * c.byteStride, v.byteLength)
    if (v.target === 34962) {
      assert.equal(c.mode, 'ATTRIBUTES')
      assert.equal(c.byteStride, v.byteStride)
    } else {
      assert.equal(v.target, 34963)
      assert.equal(c.mode, 'TRIANGLES')
      assert.ok(c.count % 3 === 0 && (c.byteStride === 2 || c.byteStride === 4))
    }
    decodedEnd += Math.ceil(v.byteLength / 4) * 4
    assert.ok(decodedEnd <= g.buffers[1].byteLength)
    const out = Buffer.alloc(v.byteLength)
    MeshoptDecoder.decodeGltfBuffer(out, c.count, c.byteStride, bytes, c.mode, c.filter)
    views.push(out)
  }
  assert.equal(fileEnd, binary.length)
  assert.equal(decodedEnd, g.buffers[1].byteLength)
  for (const im of g.images ?? []) {
    assert.ok(im.bufferView !== undefined && !im.uri)
    assert.equal(g.bufferViews[im.bufferView].buffer, 0)
    const bytes = views[im.bufferView]
    if (im.mimeType === 'image/webp') assert.equal(bytes.toString('ascii', 8, 12), 'WEBP')
    else if (im.mimeType === 'image/png') assert.equal(bytes.toString('ascii', 1, 4), 'PNG')
    else assert.equal(im.mimeType, 'image/ktx2')
  }
  const data = (g.accessors as Accessor[]).map((a) => {
    const v = g.bufferViews[a.bufferView]
    const bytes = views[a.bufferView]
    const Type = components[a.componentType]
    const width = widths[a.type]
    const stride = v.extensions[codec].byteStride
    const offset = a.byteOffset ?? 0
    assert.ok(a.count > 0 && a.count * stride + offset <= bytes.length)
    assert.ok(stride >= width * Type.BYTES_PER_ELEMENT && stride % Type.BYTES_PER_ELEMENT === 0)
    if (a.type === 'SCALAR') {
      assert.equal(v.target, 34963)
      assert.equal(stride, Type.BYTES_PER_ELEMENT)
      assert.ok(!a.normalized && (a.componentType === 5123 || a.componentType === 5125))
    } else assert.equal(v.target, 34962)
    const array = new Type(bytes.buffer, bytes.byteOffset + offset, (a.count * stride) / Type.BYTES_PER_ELEMENT)
    return new InterleavedBufferAttribute(
      new InterleavedBuffer(array, stride / Type.BYTES_PER_ELEMENT),
      width,
      0,
      a.normalized,
    )
  })
  assert.equal(g.meshes.length, 1)
  return { g, data, parts: g.meshes[0].primitives as Primitive[] }
}

for (const frame of fleet)
  if (frame.kind === 'quad')
    test(frame.id + ' rig matches the actual four Blender shaft centres', () => {
      const { x, z } = motorArms(frame)
      assert.ok(Math.abs(2 * Math.hypot(x, z) - frame.span) < 1e-8)
      const { g, data, parts } = readGlb(quadBodies[frame.id])
      assert.ok(g.materials.some((m: { name: string }) => m.name === 'Lime'))
      const root = g.nodes[0]
      assert.ok(Math.abs(root.translation[1] + frame.clearance) < 0.00005)
      const caps = parts.filter((p) => g.materials[p.material].name === 'Titanium')
      const distances = [1, 1, 1, 1]
      for (const cap of caps) {
        const pos = data[cap.attributes.POSITION]
        assert.equal(g.accessors[cap.attributes.POSITION].componentType, 5123)
        for (const j of data[cap.indices].array) {
          const coord = (k: number) => root.translation[k] + root.scale[k] * pos.getComponent(j, k)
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

const rocks = JSON.parse(readFileSync('public/models/rock-indices.json', 'utf-8')) as Record<string, number[][]>
const plants = new Set([
  'bush',
  'coastal',
  'coastal2',
  'fir',
  'grass',
  'pine',
  'sapling',
  'scrub',
  'sorrel',
  'twigs',
])
const buildings = new Set(['bench', 'racking', 'lodge', 'barn', 'shed'])
const aircraft = new Set(Object.values(quadBodies))
const models = readdirSync('public/models')
  .filter((f) => f.endsWith('.glb'))
  .map((f) => f.slice(0, -4))

test('the eight scanned rocks still have their separate medium and distant index lists', () => {
  assert.deepEqual(Object.keys(rocks).sort(), [
    'duplex',
    'escarpment',
    'lichen',
    'mesh-rock',
    'reef',
    'sandstone',
    'stone',
    'talus',
  ])
  for (const [id, lists] of Object.entries(rocks)) {
    assert.ok(models.includes(id))
    assert.equal(lists.length, 2)
  }
})

// Measure the outer extents along the axes and diagonals, independently
// of meshoptimizer's recorded simplification errors. Compare whole models
// because simplification can prune small disconnected parts of a material.
const directions: Vector3[] = []
for (let x = -1; x <= 1; x++)
  for (let y = -1; y <= 1; y++)
    for (let z = -1; z <= 1; z++) if (x || y || z) directions.push(new Vector3(x, y, z).normalize())

function measure() {
  const edge = directions.map(() => -Infinity)
  let count = 0
  return {
    edge,
    get count() {
      return count
    },
    add(pos: InterleavedBufferAttribute, indices: ArrayLike<number>) {
      assert.ok(indices.length > 0 && indices.length % 3 === 0)
      count += indices.length / 3
      const seen = new Uint8Array(pos.count)
      const point = new Vector3()
      for (let i = 0; i < indices.length; i++) {
        const j = indices[i]
        assert.ok(Number.isInteger(j) && j >= 0 && j < pos.count)
        if (i % 3 === 2) assert.ok(j !== indices[i - 1] && j !== indices[i - 2] && indices[i - 1] !== indices[i - 2])
        if (seen[j]) continue
        seen[j] = 1
        point.fromBufferAttribute(pos, j)
        for (let k = 0; k < edge.length; k++) edge[k] = Math.max(edge[k], point.dot(directions[k]))
      }
    },
  }
}

function budget(id: string) {
  if (aircraft.has(id)) return 90000
  if (rocks[id]) return 6500
  if (plants.has(id)) return 24000
  if (id === 'lift' || id === 'mesh-crane') return 70000
  if (id === 'forklift' || id.startsWith('mesh-')) return 64000
  if (buildings.has(id)) return 20000
  return 7000
}

test('the complete model set ships with embedded image data and decodable Meshopt geometry', () => {
  assert.ok(models.length >= 65)
  for (const id of [...aircraft, ...plants, ...buildings]) assert.ok(models.includes(id), id)
})

for (const id of models)
  test(id + ' meets its triangle budget and preserves the shape at every LOD', () => {
    const { g, data, parts } = readGlb(id)
    const levels = [measure(), measure(), measure()]
    const used = new Set<number>()
    const plant = plants.has(id)
    const rock = rocks[id]
    if (rock) assert.equal(parts.length, 1)
    for (const p of parts) {
      assert.ok(g.materials[p.material])
      const pos = data[p.attributes.POSITION]
      assert.equal(pos.itemSize, 3)
      for (const index of Object.values(p.attributes)) {
        used.add(index)
        assert.equal(data[index].count, pos.count)
      }
      used.add(p.indices)
      const box = new Box3(),
        point = new Vector3(),
        normal = new Vector3(),
        tangent = new Vector3()
      const normals = data[p.attributes.NORMAL]
      const uv = data[p.attributes.TEXCOORD_0]
      const tangents = data[p.attributes.TANGENT]
      const baked = id === 'forklift' || (id.startsWith('mesh-') && !rock)
      assert.equal(normals.itemSize, 3)
      if (baked) {
        assert.equal(uv.itemSize, 2)
        assert.equal(tangents.itemSize, 4)
      }
      for (let i = 0; i < pos.count; i++) {
        box.expandByPoint(point.fromBufferAttribute(pos, i))
        normal.fromBufferAttribute(normals, i)
        // gltfpack may store 12-bit normal components in signed 16-bit slots.
        assert.ok(normal.lengthSq() > 0)
        if (uv) assert.ok(Number.isFinite(uv.getX(i)) && Number.isFinite(uv.getY(i)))
        if (tangents) {
          tangent.fromBufferAttribute(tangents, i)
          assert.ok(Math.abs(tangent.length() - 1) < 0.01)
          assert.ok(Math.abs(tangent.dot(normal.normalize())) < 0.015)
          assert.equal(Math.abs(tangents.getW(i)), 1)
        }
      }
      const position = g.accessors[p.attributes.POSITION]
      assert.deepEqual(box.min.toArray(), position.min)
      assert.deepEqual(box.max.toArray(), position.max)
      assert.equal(data[p.indices].itemSize, 1)
      let previous: ArrayLike<number> = data[p.indices].array
      levels[0].add(pos, previous)
      const lod = p.extras?.soarLod
      if (rock || aircraft.has(id)) assert.equal(lod, undefined)
      if (lod) assert.equal(lod.length, 2)
      let error = 0
      for (let l = 0; l < 2; l++) {
        const next = lod?.[l]
        if (next) {
          assert.equal(data[next.accessor].itemSize, 1)
          assert.ok(!used.has(next.accessor))
          used.add(next.accessor)
          assert.ok(Number.isFinite(next.error) && next.error >= error)
          assert.ok(next.error <= (plant ? [0.006, 0.019] : [0.0035, 0.015])[l])
          error = next.error
        }
        // Tiny primitives can reuse the preceding level. The model as a
        // whole must still provide two real reductions for scene objects.
        const indices = rock ? rock[l] : next ? data[next.accessor].array : previous
        if (rock || next) assert.ok(indices.length < previous.length)
        levels[l + 1].add(pos, indices)
        previous = indices
      }
    }
    // A dropped LOD reference can leave a perfectly decodable orphan list.
    assert.equal(used.size, data.length)
    const [near, medium, far] = levels
    assert.ok(near.count > 0 && near.count <= budget(id))
    if (aircraft.has(id)) return
    assert.ok(near.count > medium.count && medium.count > far.count)
    // Each direction's opposite is at the reflected array index. Report
    // drift as a fraction of the largest full-resolution projected span.
    const extent = Math.max(...near.edge.map((v, i) => v + near.edge[near.edge.length - i - 1]))
    const limits = plant ? [0.08, 0.12] : rock ? [0.03, 0.08] : [0.02, 0.03]
    for (const [l, current] of [medium, far].entries()) {
      const drift = Math.max(...current.edge.map((v, i) => Math.abs(v - near.edge[i]))) / extent
      assert.ok(drift <= limits[l], id + ' LOD ' + (l + 1) + ' extent drift ' + drift)
    }
  })
