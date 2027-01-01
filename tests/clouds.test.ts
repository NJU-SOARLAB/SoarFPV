import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Data3DTexture, Frustum, RGFormat, Vector3 } from 'three/webgpu'
import { CloudShade, Cumulus, volumeTexture } from '../src/view/clouds'
import { forecasts, WindField, plume } from '../src/world/weather'
import { terrain, placeById } from '../src/world/terrain'
import { loadVolume } from '../src/world/load'

test('the shipping volume has eight distinct, padded RG fields and rejects truncated downloads', async (t) => {
  const packed = readFileSync('public/sky/cumulus.gz')
  const get = t.mock.method(globalThis, 'fetch', async () => new Response(packed))
  const texture = await volumeTexture()
  try {
    assert.equal(texture.format, RGFormat)
    assert.equal(texture.generateMipmaps, false)
    const { data, width, height, depth } = texture.image
    assert.ok(data instanceof Uint8Array)
    assert.deepEqual([width, height, depth], [96, 64, 96 * 8])
    const stride = width * height * 2,
      count = stride * 96
    const volumes = new Set<number>()
    for (let i = 0; i < data.length; i += count) {
      // No trilinear sample on the slice boundary should pull density from a neighbour.
      assert.equal(data.subarray(i, i + stride).some(Boolean), false)
      assert.equal(data.subarray(i + count - stride, i + count).some(Boolean), false)
      let mass = 0,
        direct = 0,
        occluded = 0
      for (let j = i; j < i + count; j += 2) {
        mass += data[j]
        if (data[j] < 30) continue
        if (data[j + 1] > 185) direct++
        if (data[j + 1] < 100) occluded++
      }
      assert.ok(mass > 100000 && direct && occluded)
      volumes.add(mass)
    }
    assert.equal(volumes.size, 8)
    // A server may already have removed Content-Encoding: gzip.
    get.mock.mockImplementation(async () => new Response(new Uint8Array(data)))
    assert.deepEqual(await loadVolume(), data)
    get.mock.mockImplementation(async () => new Response(new Uint8Array(48)))
    await assert.rejects(loadVolume())
  } finally {
    texture.dispose()
  }
})

test('cumulus tracks active thermal axes, shadows survive view culling and clear with a blue forecast', () => {
  const p = placeById('meadow')!
  const air = new WindField(p, terrain(p), forecasts.cumulus)
  const shade = new CloudShade(air),
    tex = new Data3DTexture()
  const layer = new Cumulus(air, tex, 'high')
  const eye = new Vector3(0, 160, -46)
  const view = new Frustum()
  for (const plane of view.planes) plane.constant = 1e6
  try {
    layer.advance(eye, view, 0, shade)
    assert.ok(layer.visible && layer.count > 8 && layer.count <= 144)
    const centres = layer.geometry.getAttribute('cloudCenter')
    const shapes = layer.geometry.getAttribute('cloudDimensions')
    const bases = air.cells.map((c) => air.column(c, air.weather.cloudBase, 0, plume()))
    let previous = Infinity
    const v = new Vector3()
    for (let i = 0; i < layer.count; i++) {
      v.fromBufferAttribute(centres, i)
      const distance = v.distanceTo(eye)
      assert.ok(distance <= previous + 0.001)
      previous = distance
      assert.ok(centres.getW(i) >= 0 && centres.getW(i) < 8)
      assert.ok(Math.abs(v.y - 0.426 * shapes.getY(i) - air.weather.cloudBase) < 0.001)
      assert.ok(bases.some((b) => b.lift > 0 && Math.hypot(v.x - b.x, v.z - b.z) < 0.001))
    }
    const pixels = shade.map.image.data
    assert.ok(pixels instanceof Uint8Array)
    const original = pixels.slice(),
      version = shade.map.version
    assert.ok(original.some((n) => n < 215))
    view.planes[0].constant = -1e6
    layer.advance(eye, view, 0.1, shade)
    assert.equal(layer.count, 0)
    assert.equal(shade.map.version, version)
    layer.advance(eye, view, 90, shade)
    assert.equal(layer.count, 0)
    assert.ok(pixels.some((n) => n < 215))
    assert.ok(pixels.some((n, i) => n !== original[i]))
    air.configure(forecasts.blue)
    layer.advance(eye, view, 90, shade)
    assert.ok(!layer.visible && pixels.every((n) => n === 255))
    air.configure(forecasts.cumulus)
    view.planes[0].constant = 1e6
    layer.advance(eye, view, 0, shade)
    assert.ok(layer.visible && layer.count > 0)
    assert.deepEqual(pixels, original)
  } finally {
    shade.map.dispose()
    layer.geometry.dispose()
    layer.material.dispose()
    layer.dispose()
    tex.dispose()
  }
})
