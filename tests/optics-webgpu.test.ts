import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { texture } from 'three/tsl'
import { gaussian, spreads, SensorBloom, bloomDimensions } from '../src/view/bloom'
import { FlightRenderer } from '../src/view/gpu'
import { irradianceTexture, SiteLight } from '../src/view/irradiance'
import { layer } from '../src/view/atmosphere'
import { placeById, places } from '../src/world/terrain'
import { Site } from '../src/world/site'
import { frameById } from '../src/sim/fleet'

test('paired taps reproduce every unpaired Gaussian coefficient without changing HDR energy', () => {
  assert.deepEqual(spreads, [6, 10, 14, 18, 22])
  for (const radius of spreads) {
    const { center, pairs } = gaussian(radius)
    const taps = new Float64Array(radius + 1)
    taps[0] = center
    for (const { offset, weight } of pairs) {
      const lower = Math.floor(offset)
      taps[lower] += (lower + 1 - offset) * weight
      taps[lower + 1] += (offset - lower) * weight
    }
    const sigma = radius / 3
    for (let i = 0; i < radius; i++) {
      const explicit = (0.39894 / sigma) * Math.exp(-0.5 * (i / sigma) ** 2)
      assert.ok(Math.abs(taps[i] - explicit) < 1e-13)
    }
    assert.equal(taps[radius], 0)
    const gain = taps.reduce((a, v) => a + 2 * v, 0) - center
    assert.ok(gain > 0.99 && gain < 1)
  }
})

test('bloom keeps odd dimensions and tiny render targets valid through all five levels', () => {
  assert.deepEqual(bloomDimensions(2560, 1440, 0.5, 0), [1280, 720])
  assert.deepEqual(bloomDimensions(3840, 2160, 0.5, 4), [120, 67])
  for (const scale of [0.5, 0.5 / 1.3, 0.5 / 1.5, 0.3, 0.15]) {
    for (const [w, h] of [
      [1279, 719],
      [901, 1601],
      [15, 5],
      [1, 1],
    ]) {
      let x = Math.floor(w * scale),
        y = Math.floor(h * scale)
      for (let i = 0; i < 5; i++) {
        assert.deepEqual(bloomDimensions(w, h, scale, i), [Math.max(1, x), Math.max(1, y)])
        x = Math.floor(x / 2)
        y = Math.floor(y / 2)
      }
    }
  }
})

// Validate the actual command stream, object reuse and texture lifetimes.
// Shader output is also compared on WebGPU in the external image test.
test('one HDR compute pass follows alternating history targets and a viewport resize', (t) => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'GPUBufferUsage')
  Object.defineProperty(globalThis, 'GPUBufferUsage', { configurable: true, value: { UNIFORM: 64, COPY_DST: 8 } })
  t.after(() => {
    if (prev) Object.defineProperty(globalThis, 'GPUBufferUsage', prev)
    else Reflect.deleteProperty(globalThis, 'GPUBufferUsage')
  })
  const source = new T.Texture()
  const image = texture(source)
  const bloom = new SensorBloom(image, 0.5, 1.6, 0.77, 0.57)
  const views = new Map<T.Texture, { width: number; height: number; createView: () => T.Texture }>()
  const calls = { write: 0, kernels: 0, groups: 0, submits: 0, destroy: 0, timestamps: 0, begins: 0, ends: 0 }
  const dispatches: number[][] = []
  let sampler: unknown
  const initialized = new Set<T.Texture>()
  const dropped = new Set<T.Texture>()
  const width = new T.Vector2(1280, 720)
  const get = (tex: T.Texture) => {
    let info = views.get(tex)
    if (!info) {
      const bounds = tex.image as { width: number; height: number } | null
      info = { width: bounds?.width ?? 1, height: bounds?.height ?? 1, createView: () => tex }
      views.set(tex, info)
    }
    return { texture: info }
  }
  const initTexture = (tex: T.StorageTexture) => {
    views.delete(tex)
    get(tex)
    initialized.add(tex)
    tex.addEventListener('dispose', () => dropped.add(tex))
  }
  const device = {
    createCommandEncoder() {
      return {
        beginComputePass() {
          calls.begins++
          return {
            setBindGroup(_: number, bind: Map<number, unknown>) {
              sampler = bind.get(2)
              assert.notEqual(bind.get(0), sampler)
            },
            setPipeline() {},
            dispatchWorkgroups(x: number, y: number) {
              dispatches.push([x, y])
            },
            end() {
              calls.ends++
            },
          }
        },
        finish() {
          return {}
        },
      }
    },
    createBuffer() {
      return {
        destroy() {
          calls.destroy++
        },
      }
    },
    createShaderModule() {
      return {}
    },
    createComputePipeline() {
      calls.kernels++
      return {
        getBindGroupLayout() {
          return {}
        },
      }
    },
    createSampler() {
      return {}
    },
    createBindGroup({ entries }: { entries: { binding: number; resource: unknown }[] }) {
      calls.groups++
      return new Map(entries.map((e) => [e.binding, e.resource]))
    },
    queue: {
      writeBuffer() {
        calls.write++
      },
      submit() {
        calls.submits++
      },
    },
  }
  const frame = {
    renderer: {
      device,
      initTexture,
      backend: {
        get,
        initTimestampQuery() {
          calls.timestamps++
        },
      },
      getDrawingBufferSize: (out: T.Vector2) => out.copy(width),
    },
  } as unknown as T.NodeFrame
  bloom.strength.value = 0.13
  bloom.updateBefore(frame)
  assert.equal(calls.kernels, 12)
  assert.equal(calls.groups, 12)
  assert.equal(calls.submits, 1)
  assert.equal(dispatches.length, 12)
  assert.deepEqual(dispatches[0], [80, 45])
  assert.deepEqual(dispatches[10], [5, 3])
  assert.deepEqual(dispatches[11], [80, 45])
  assert.equal(initialized.size, 11)
  assert.ok(initialized.has(bloom.getTextureNode().value))
  image.value = new T.Texture()
  bloom.updateBefore(frame)
  assert.equal(calls.groups, 13)
  image.value = source
  bloom.updateBefore(frame)
  assert.equal(calls.groups, 13)
  assert.equal(calls.write, 1)
  width.set(1281, 723)
  bloom.strength.value = 0
  bloom.updateBefore(frame)
  assert.equal(calls.groups, 25)
  assert.equal(calls.write, 2)
  assert.equal(calls.submits, 4)
  assert.equal(calls.timestamps, 4)
  assert.equal(calls.begins, 4)
  assert.equal(calls.ends, 4)
  assert.deepEqual(dispatches.at(-1), [80, 46])
  dropped.clear()
  bloom.dispose()
  assert.equal(dropped.size, 11)
  assert.equal(calls.destroy, 1)
})

test('probe upload is unflipped, uncoloured and trilinear in the exact world grid', () => {
  const data = new Uint8Array(7 * 3 * 8 * 4)
  const map = irradianceTexture({ data, size: [7, 3, 8], min: [-10, 0, -10], span: [20, 8, 20] })
  assert.equal(map.image.data, data)
  assert.deepEqual([map.image.width, map.image.height, map.image.depth], [7, 3, 8])
  assert.equal(map.colorSpace, T.NoColorSpace)
  assert.equal(map.wrapR, T.ClampToEdgeWrapping)
  assert.equal(map.magFilter, T.LinearFilter)
  assert.equal(map.minFilter, T.LinearFilter)
  assert.ok(!map.generateMipmaps && !map.flipY)
  assert.throws(
    () => irradianceTexture({ data, size: [8, 3, 7 + 1], min: [0, 0, 0], span: [1, 1, 1] }),
    /dimensions/,
  )
  map.dispose()
})

test('cancelling a flight terminates its worker and ignores late probe results', async (t) => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
  let terminated = 0
  let respond = () => {}
  class Stub {
    onmessage?: (event: { data: unknown }) => void
    postMessage() {
      respond = () =>
        this.onmessage?.({ data: { data: new Uint8Array(4), size: [1, 1, 1], min: [0, 0, 0], span: [1, 1, 1] } })
    }
    terminate() {
      terminated++
    }
  }
  Object.defineProperty(globalThis, 'Worker', { value: Stub, configurable: true })
  t.after(() => {
    if (prev) Object.defineProperty(globalThis, 'Worker', prev)
    else Reflect.deleteProperty(globalThis, 'Worker')
  })
  const site = new Site(placeById('hangar')!, frameById('whoop3')!)
  const cancelled = new SiteLight()
  const done = cancelled.prepare(site)
  cancelled.release()
  respond()
  await done
  assert.equal(terminated, 1)
  assert.equal(cancelled.map, undefined)
  const ok = new SiteLight()
  const second = ok.prepare(site)
  respond()
  await second
  assert.equal(terminated, 2)
  let disposals = 0
  ok.map!.addEventListener('dispose', () => disposals++)
  ok.release()
  ok.release()
  assert.equal(disposals, 1)
})

test('all haze layers have finite height, positive extinction and a clear near field', () => {
  const ids = new Set<string>()
  for (const p of places) {
    const [h, f, a, b] = layer(p)
    ids.add(p.id)
    assert.ok(h > 0 && f > 0 && f < 1 && a > 0 && b > 0)
    const extinction = (distance: number, height: number) => {
      const d = distance / p.vis
      return 1 - Math.exp(-d * (a + b * d) * (1 - f + f * Math.exp(-height / h)))
    }
    assert.ok(extinction(5, 0) < 0.01)
    assert.ok(extinction(p.vis, 0) > 0.5)
    assert.ok(extinction(p.vis, 0) > extinction(p.vis, 2 * h))
  }
  assert.equal(ids.size, 8)
})

test('the flight canvas has one final colour attachment and preserves the browser display configuration', (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'GPUTextureUsage')
  Object.defineProperty(globalThis, 'GPUTextureUsage', {
    configurable: true,
    value: { RENDER_ATTACHMENT: 16, COPY_SRC: 1 },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'GPUTextureUsage', previous)
    else Reflect.deleteProperty(globalThis, 'GPUTextureUsage')
  })
  const original = {
    device: {},
    format: 'bgra8unorm',
    colorSpace: 'display-p3',
    toneMapping: { mode: 'standard' },
    alphaMode: 'opaque',
    usage: 17,
  }
  function acquire(config?: typeof original) {
    const events: unknown[] = []
    const context = {
      getConfiguration: config ? () => config : undefined,
      configure: (value: unknown) => events.push(value),
      getCurrentTexture: () => events.push('frame'),
    }
    const instance = {
      domElement: {
        getContext: (kind: string) => {
          assert.equal(kind, 'webgpu')
          events.push('canvas')
          return context
        },
      },
    } as unknown as FlightRenderer
    FlightRenderer.prototype.acquireSurface.call(instance)
    FlightRenderer.prototype.acquireSurface.call(instance)
    return events
  }
  const expected = { ...original, usage: 16, alphaMode: 'premultiplied' }
  assert.deepEqual(acquire(original), ['canvas', expected, 'frame', 'frame'])
  for (const config of [undefined, { ...original, usage: 21 }, { ...original, alphaMode: 'premultiplied' }])
    assert.deepEqual(acquire(config), ['canvas', 'frame', 'frame'])
})
