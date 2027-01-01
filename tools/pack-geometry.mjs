// Build a standalone glTF per mesh, with shared attributes for all LODs.
// The full-resolution regional textures are opt-in refinements of the
// embedded mip tails. Each GLB also works alone in a compatible viewer.
import { readFile, writeFile, readdir, mkdir, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import { append, extension, mipTail, pack, source, values } from './geometry-codec.mjs'

const [input, finished, out, report, ...selected] = process.argv.slice(2)
if (!report)
  throw Error(
    'Usage: node tools/pack-geometry.mjs source-models finished-bakes output-public report.json [model ...]',
  )
await MeshoptSimplifier.ready
const units = [
  'forklift',
  'cabinet',
  'cargo',
  'coupe',
  'crane',
  'fire',
  'hatch',
  'lighthouse',
  'satel',
  'tower',
  'tug',
  'utility',
  'van',
  'villa',
]
const actors = ['atlas', 'volt', 'mica', 'aura', 'omninxt']
const plant = ['bush', 'coastal', 'coastal2', 'fir', 'grass', 'pine', 'sapling', 'scrub', 'sorrel', 'twigs']
const survey = JSON.parse(await readFile(join(input, 'rock-indices.json'), 'utf8'))
const stats = {}
await Promise.all(['models', 'regions'].map((p) => mkdir(join(out, p), { recursive: true })))
await copyFile(join(input, 'rock-indices.json'), join(out, 'models/rock-indices.json'))
const basis = 'KHR_texture_basisu'

function role(id, art) {
  if (actors.includes(id)) return ['aircraft', 90000]
  if (survey[id]) return ['outcrop', 6500]
  if (plant.includes(id)) return ['vegetation', 24000]
  if (id === 'lift' || id === 'mesh-crane') return ['landmark', 70000]
  if (art) return ['equipment', 64000]
  if (['bench', 'racking', 'lodge', 'barn', 'shed'].includes(id)) return ['architecture', 20000]
  return ['prop', 7000]
}

// Decimation can leave isolated UV singularities. Keep every valid MikkTSpace
// frame and handedness, orthogonalize damaged ones, and use the longest
// well-conditioned perpendicular only for degenerate derivatives.
function repairTangents(doc, primitive) {
  const { NORMAL: n, TANGENT: t } = primitive.attributes
  const normal = values(doc, n, 3)
  const a = doc.g.accessors[t],
    view = doc.g.bufferViews[a.bufferView],
    bytes = doc.views[a.bufferView]
  assert(a.componentType === 5120 && a.type === 'VEC4' && a.normalized)
  let repairs = 0,
    singularities = 0
  for (let i = 0; i < a.count; i++) {
    const off = (a.byteOffset || 0) + i * (view.byteStride || 4)
    let x = normal[3 * i],
      y = normal[3 * i + 1],
      z = normal[3 * i + 2]
    const magnitude = Math.hypot(x, y, z)
    assert(magnitude > 0)
    x /= magnitude
    y /= magnitude
    z /= magnitude
    let tx = bytes.readInt8(off) / 127,
      ty = bytes.readInt8(off + 1) / 127,
      tz = bytes.readInt8(off + 2) / 127
    const w = bytes.readInt8(off + 3)
    const dot = tx * x + ty * y + tz * z
    if (Math.abs(dot) < 0.0075 && Math.abs(Math.hypot(tx, ty, tz) - 1) < 0.008 && Math.abs(w) === 127) continue
    tx -= dot * x
    ty -= dot * y
    tz -= dot * z
    let len = Math.hypot(tx, ty, tz)
    if (len < 0.0001) {
      singularities++
      if (Math.abs(x) > Math.abs(z)) {
        tx = -y
        ty = x
        tz = 0
      } else {
        tx = 0
        ty = -z
        tz = y
      }
      len = Math.hypot(tx, ty, tz)
    }
    bytes.writeInt8(Math.round((127 * tx) / len), off)
    bytes.writeInt8(Math.round((127 * ty) / len), off + 1)
    bytes.writeInt8(Math.round((127 * tz) / len), off + 2)
    bytes.writeInt8(w < 0 ? -127 : 127, off + 3)
    repairs++
  }
  return { repairs, singularities }
}

async function restorePBR(doc, id, root) {
  const { g } = doc
  const maps = ['base', 'tangent', 'orm']
  const bake = JSON.parse(await readFile(join(root, 'bake.json'), 'utf8'))
  const finish = JSON.parse(await readFile(join(root, 'finish.json'), 'utf8'))
  const levels = []
  g.images = []
  g.textures = []
  g.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }]
  let total = 0,
    embedded = 0
  for (const name of maps) {
    const data = await readFile(join(root, name + '.ktx2'))
    const tail = mipTail(data)
    const view = append(doc, tail)
    const key = id + '-' + name + '.ktx2'
    const idx = g.images.push({ name: id + '-' + name, mimeType: 'image/ktx2', bufferView: view }) - 1
    g.textures.push({ name: id + '-' + name, sampler: 0, extensions: { [basis]: { source: idx } } })
    await writeFile(join(out, 'regions', key), data)
    levels.push(data.readUInt32LE(20))
    total += data.length
    embedded += tail.length
  }
  extension(g, basis)
  g.materials = [
    {
      name: id,
      doubleSided: true,
      pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 } },
      normalTexture: { index: 1 },
      occlusionTexture: { index: 2, strength: 0.54 },
      extras: { soarResolution: levels[0] },
    },
  ]
  const primitive = g.meshes[0].primitives[0]
  assert(primitive.attributes.TANGENT !== undefined && primitive.attributes.TEXCOORD_0 !== undefined)
  primitive.material = 0
  assert(finish.silhouette.worst >= bake.previous.worst)
  return {
    ...repairTangents(doc, primitive),
    source: bake.high,
    normalPixels: levels[1],
    aoSamples: bake.samples,
    previousMinIoU: bake.previous.worst,
    minIoU: finish.silhouette.worst,
    meanIoU: finish.silhouette.mean,
    embeddedMips: embedded,
    detailBytes: total,
    basePSNR: finish.maps.base.psnr,
    normalP95Degrees: finish.maps.tangent.normalAngleP95,
  }
}

function levels(doc, part, plant) {
  const { g } = doc
  const base = values(doc, part.indices, 1)
  const vertices = part.attributes.POSITION
  const results = { counts: [base.length / 3], errors: [] }
  const pos = values(doc, vertices, 3)
  const normals = part.attributes.NORMAL === undefined ? undefined : values(doc, part.attributes.NORMAL, 3)
  const uv = part.attributes.TEXCOORD_0 === undefined ? undefined : values(doc, part.attributes.TEXCOORD_0, 2)
  const tex = g.materials[part.material]?.pbrMetallicRoughness?.baseColorTexture
  const scale = tex?.extensions?.KHR_texture_transform?.scale ?? [1, 1]
  const attrs = new Float32Array((pos.length / 3) * 5)
  for (let i = 0; i < pos.length / 3; i++) {
    if (normals) attrs.set(normals.subarray(i * 3, i * 3 + 3), 5 * i)
    if (uv) {
      attrs[5 * i + 3] = uv[2 * i] * scale[0]
      attrs[5 * i + 4] = uv[2 * i + 1] * scale[1]
    }
  }
  const specs = plant
    ? [
        [0.42, 0.006],
        [0.125, 0.019],
      ]
    : [
        [0.35, 0.0035],
        [0.1, 0.015],
      ]
  const lod = []
  let last = base.length
  for (const [ratio, err] of specs) {
    const max = Math.max(12, Math.round((base.length * ratio) / 3)) * 3
    if (base.length < 144 || last <= max) {
      lod.push(null)
      results.counts.push(last / 3)
      results.errors.push(results.errors.at(-1) ?? 0)
      continue
    }
    const flags = ['Permissive', 'Prune']
    const [indices, error] = MeshoptSimplifier.simplifyWithAttributes(
      base,
      pos,
      3,
      attrs,
      5,
      [0.011, 0.011, 0.011, 0.026, 0.026],
      null,
      max,
      err,
      flags,
    )
    if (!indices.length || indices.length >= last * 0.97) {
      lod.push(null)
      results.counts.push(last / 3)
      results.errors.push(results.errors.at(-1) ?? 0)
      continue
    }
    last = indices.length
    assert(last % 3 === 0)
    const wide = pos.length / 3 > 65535
    const array = wide ? indices : Uint16Array.from(indices)
    const bufferView = append(doc, Buffer.from(array.buffer, array.byteOffset, array.byteLength), { target: 34963 })
    const accessor =
      g.accessors.push({ bufferView, componentType: wide ? 5125 : 5123, count: indices.length, type: 'SCALAR' }) - 1
    const deviation = +error.toFixed(7)
    lod.push({ accessor, error: deviation })
    results.counts.push(last / 3)
    results.errors.push(deviation)
  }
  if (lod.some(Boolean)) part.extras = { ...part.extras, soarLod: lod }
  return results
}

for (const file of (await readdir(input)).filter((f) => f.endsWith('.glb')).sort()) {
  const id = file.slice(0, -4)
  if (selected.length && !selected.includes(id)) continue
  const key = id.replace(/^mesh-/, '')
  const full = units.includes(key)
  const folder = join(finished, key)
  const fileIn = full ? join(folder, 'packed.glb') : join(input, file)
  const doc = await source(fileIn)
  const { g } = doc
  const [kind, budget] = role(id, full)
  const material = full ? await restorePBR(doc, id, folder) : undefined
  const counts = [0, 0, 0],
    deviation = [0, 0]
  // An aircraft has one chassis and four instances of the same bell.
  // Budget the submitted triangles, including repeated mesh references.
  const uses = g.meshes.map((_, i) => g.nodes.filter((node) => node.mesh === i).length)
  if (actors.includes(id)) {
    assert.deepEqual(uses.slice().sort(), [1, 4], id + ' needs a chassis and four separate rotors')
  }
  for (const [meshIndex, mesh] of g.meshes.entries())
    for (const primitive of mesh.primitives) {
      const first = g.accessors[primitive.indices].count / 3
      if (survey[id]) {
        counts[0] = first
        counts[1] = survey[id][0].length / 3
        counts[2] = survey[id][1].length / 3
      } else if (actors.includes(id)) {
        for (let i = 0; i < 3; i++) counts[i] += first * uses[meshIndex]
      } else {
        const l = levels(doc, primitive, plant.includes(id))
        for (let i = 0; i < 3; i++) counts[i] += l.counts[i]
        for (let i = 0; i < 2; i++) deviation[i] = Math.max(l.errors[i], deviation[i])
      }
    }
  assert(counts[0] <= budget, id + ' exceeds the ' + kind + ' budget')
  const bytes = await pack(doc, join(out, 'models', file))
  stats[id] = { kind, budget, triangles: counts, ...(deviation[1] ? { deviation } : {}), ...bytes, ...material }
  console.log(id, counts.join('/'), bytes.payload, bytes.decoded)
}
await writeFile(report, JSON.stringify(stats, null, 2) + '\n')
