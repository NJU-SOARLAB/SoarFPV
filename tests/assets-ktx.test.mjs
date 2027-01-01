import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { read } from 'three/addons/libs/ktx-parse.module.js'

// Run the exact local worker build on the CPU. Supply its WASM bytes so
// that the tests need neither an HTTP server nor a graphics device.
const codec = new URL('../public/codec/', import.meta.url)
const glue = readFileSync(new URL('basis_transcoder.js', codec), 'utf8')
const factory = runInNewContext(glue + '\nBASIS', {
  self: { location: { href: codec.href } },
  URL,
  TextDecoder,
  Uint8Array,
  console,
})
const basis = await factory({ wasmBinary: readFileSync(new URL('basis_transcoder.wasm', codec)) })
basis.initializeBasis()
const formats = basis.transcoder_texture_format
const cutouts = new Set(['fir', 'pine', 'island_tree_01', 'island_tree_02'])
const regionalModels = [
  'forklift',
  'mesh-cabinet',
  'mesh-cargo',
  'mesh-coupe',
  'mesh-crane',
  'mesh-fire',
  'mesh-hatch',
  'mesh-lighthouse',
  'mesh-satel',
  'mesh-tower',
  'mesh-tug',
  'mesh-utility',
  'mesh-van',
  'mesh-villa',
]
const maps = ['base', 'tangent', 'orm']
const textures = (folder) =>
  readdirSync('public/' + folder)
    .filter((f) => f.endsWith('.ktx2'))
    .map((f) => f.slice(0, -5))

function checkPixels(name, rgba) {
  const min = [255, 255, 255, 255],
    max = [0, 0, 0, 0]
  let normal = 0,
    detail = 0
  const pixels = rgba.length / 4
  for (let i = 0; i < rgba.length; i += 4) {
    for (let c = 0; c < 4; c++) {
      min[c] = Math.min(min[c], rgba[i + c])
      max[c] = Math.max(max[c], rgba[i + c])
    }
    const x = rgba[i] / 127.5 - 1,
      y = rgba[i + 1] / 127.5 - 1,
      z = rgba[i + 2] / 127.5 - 1
    if (z > 0 && Math.abs(x * x + y * y + z * z - 1) < 0.2) normal++
    if (Math.abs(x) > 0.05 || Math.abs(y) > 0.05) detail++
  }
  if (cutouts.has(name)) assert.ok(min[3] === 0 && max[3] === 255, name)
  if (/-(tangent|normal)$/.test(name)) {
    assert.ok(normal > pixels * 0.97 && detail > pixels * 0.1, name + ' expected a non-flat RGB tangent normal map')
  } else if (name.endsWith('-orm')) {
    // The occlusion, roughness and metalness channels have independent ranges.
    assert.ok(min[0] < 32 && max[0] > 220 && max[1] - min[1] > 32 && max[2] - min[2] > 16, name)
    assert.ok(max[1] < max[0] && min[2] < 16, name)
  } else if (name.endsWith('-rough')) {
    assert.ok(min[0] === min[1] && max[1] === max[2] && max[0] > min[0], name)
  } else assert.ok(max[0] - min[0] > 8 || max[1] - min[1] > 8 || max[2] - min[2] > 8, name)
}

function chain(bytes, name, width, height = width) {
  const linear = /-(normal|rough|tangent|orm)$/.test(name)
  const image = read(bytes)
  const file = new basis.KTX2File(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length))
  try {
    assert.ok(file.isValid() && file.isUASTC(), name)
    assert.equal(image.supercompressionScheme, 2, name)
    assert.equal(file.getFaces(), 1, name)
    assert.equal(file.getLayers(), 0, name)
    assert.equal(file.getWidth(), width, name)
    assert.equal(file.getHeight(), height, name)
    assert.equal(file.getLevels(), 1 + Math.floor(Math.log2(Math.max(width, height))), name)
    assert.equal(
      file.getDFDTransferFunc(),
      linear ? basis.KTX2_KHR_DF_TRANSFER_LINEAR : basis.KTX2_KHR_DF_TRANSFER_SRGB,
      name,
    )
    assert.equal(file.getDFDColorPrimaries(), linear ? 0 : 1, name)
    assert.equal(file.getHasAlpha(), cutouts.has(name), name)
    assert.ok(file.startTranscoding(), name)
    // Transcode every level. Inspect one representative mip as RGBA and
    // exercise the compressed ASTC path for all other levels, down to 1x1.
    const sample = Math.ceil(Math.log2(Math.max(width, height) / 256))
    for (const [i, level] of image.levels.entries()) {
      const w = Math.max(1, width >> i),
        h = Math.max(1, height >> i)
      const blocks = 16 * Math.ceil(w / 4) * Math.ceil(h / 4)
      assert.equal(level.uncompressedByteLength, blocks, name)
      const format = (i === sample ? formats.cTFRGBA32 : formats.cTFASTC_4x4_RGBA).value
      const size = file.getImageTranscodedSizeInBytes(i, 0, 0, format)
      assert.equal(size, i === sample ? 4 * w * h : blocks, name)
      const out = new Uint8Array(size)
      assert.ok(file.transcodeImage(out, i, 0, 0, format, 0, -1, -1), name + ' mip ' + i)
      if (i === sample) checkPixels(name, out)
    }
    return image.levels
  } finally {
    file.close()
    file.delete()
  }
}

test('scene textures have complete UASTC mip chains with the expected color space and tree opacity', () => {
  const files = textures('textures')
  const rough = ['asphalt_02', 'concrete_wall_004', 'corrugated_iron_02', 'hangar_concrete_floor', 'metal_plate']
  const normal = [
    ...rough,
    'coast_sand_01',
    'grass_ground',
    'red_sand',
    'rock_face',
    'rock_face_03',
    'sandstone_cracks',
  ]
  const color = [
    ...normal,
    ...cutouts,
    'aerial_grass_rock',
    'aerial_rocks_02',
    'canyon',
    'sierra',
    'dirt_aerial_02',
    'snow_field_aerial',
  ]
  const expected = [...color, ...normal.map((id) => id + '-normal'), ...rough.map((id) => id + '-rough')]
  assert.deepEqual(files.sort(), expected.sort())
  for (const id of files) {
    const width = id === 'canyon' || id === 'sierra' ? 4096 : id.startsWith('island_tree_') ? 1536 : 1024
    const height = id === 'fir' || id === 'pine' ? 2048 : width
    chain(readFileSync('public/textures/' + id + '.ktx2'), id, width, height)
  }
})

test('each region has exactly the three matching high-resolution maps', () => {
  assert.deepEqual(textures('regions').sort(), regionalModels.flatMap((id) => maps.map((m) => id + '-' + m)).sort())
})

for (const id of regionalModels)
  test(id + ' connects the baked PBR channels to byte-identical embedded mip tails', () => {
    const glb = readFileSync('public/models/' + id + '.glb')
    const end = 20 + glb.readUInt32LE(12)
    const g = JSON.parse(glb.toString('utf8', 20, end))
    const basisu = 'KHR_texture_basisu'
    assert.ok(g.extensionsUsed.includes(basisu) && g.extensionsRequired.includes(basisu))
    assert.equal(g.images.length, 3)
    assert.equal(g.textures.length, 3)
    const part = g.meshes[0].primitives[0]
    const material = g.materials[part.material]
    const pbr = material.pbrMetallicRoughness
    assert.equal(material.occlusionTexture.index, pbr.metallicRoughnessTexture.index)
    assert.ok(material.occlusionTexture.strength > 0 && material.occlusionTexture.strength <= 1)
    const slots = [pbr.baseColorTexture, material.normalTexture, pbr.metallicRoughnessTexture]
    const width = material.extras.soarResolution
    assert.ok([1024, 1536, 2048].includes(width))
    for (const [i, slot] of slots.entries()) {
      const name = id + '-' + maps[i]
      const texture = g.textures[slot.index]
      const image = g.images[texture.extensions[basisu].source]
      assert.equal(g.samplers[texture.sampler].minFilter, 9987)
      assert.equal(image.name, name)
      assert.equal(image.mimeType, 'image/ktx2')
      const v = g.bufferViews[image.bufferView]
      assert.equal(v.buffer, 0)
      const start = end + 8 + (v.byteOffset ?? 0)
      const bytes = glb.subarray(start, start + v.byteLength)
      const full = chain(readFileSync('public/regions/' + name + '.ktx2'), name, width)
      // 1536 -> 768 -> 384. Other current chains reach 512 exactly.
      const drop = Math.ceil(Math.log2(width / 512))
      const tail = chain(bytes, name, width >> drop)
      assert.equal(full.length, tail.length + drop)
      for (const [l, mip] of tail.entries()) {
        assert.ok(Buffer.from(mip.levelData).equals(full[l + drop].levelData), name + ' mip ' + l)
      }
    }
  })
