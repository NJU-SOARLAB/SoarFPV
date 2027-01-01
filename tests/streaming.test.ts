import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import * as T from 'three'
import { frameById } from '../src/sim/fleet'
import { RegionStream } from '../src/view/streaming'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'

// Keep the real glTF dimensions and Three texture/material semantics.
// Only the network and KTX2 worker are replaced in the scheduler tests.
const sizes = new Map<string, number>()
function size(id: string) {
  if (!sizes.has(id)) {
    const b = readFileSync('public/models/' + id + '.glb')
    const g = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)))
    sizes.set(id, g.materials[0].extras.soarResolution)
  }
  return sizes.get(id)!
}
function compressed(width: number) {
  const mips = Array.from({ length: 1 + Math.floor(Math.log2(width)) }, (_, i) => ({
    width: width >> i,
    height: width >> i,
    data: new Uint8Array(16),
  }))
  return new T.CompressedTexture(mips, width, width)
}
function material(id: string) {
  const width = size(id)
  const tail = width >> Math.ceil(Math.log2(width / 512))
  const m = new T.MeshStandardMaterial()
  m.userData.soarResolution = width
  m.map = compressed(tail)
  m.normalMap = compressed(tail)
  m.roughnessMap = m.metalnessMap = m.aoMap = compressed(tail)
  for (const t of [m.map, m.normalMap, m.aoMap]) {
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = 4
    t.repeat.set(2, 3)
    t.offset.set(0.1, 0.2)
  }
  return m
}

class Source {
  readonly calls: string[] = []
  readonly widths: number[] = []
  readonly signals: AbortSignal[] = []
  readonly pending: (() => void)[] = []
  readonly released: T.Texture[] = []
  hold = false
  failure = ''
  failTier: 'near' | 'full' | undefined
  read = async (url: string, signal: AbortSignal, width?: number) => {
    this.signals.push(signal)
    assert.ok(url.startsWith('./regions/') && url.endsWith('.ktx2'))
    const name = url.slice('./regions/'.length, -5)
    this.calls.push(name)
    const near = name.startsWith('near/')
    const model = name.slice(near ? 5 : 0, name.lastIndexOf('-'))
    const top = size(model)
    assert.equal(typeof width, 'number')
    this.widths.push(width!)
    const expected = near ? top >> Math.ceil(Math.log2(top / 1024)) : top
    assert.equal(width, expected)
    if (this.failTier === (near ? 'near' : 'full') && name.endsWith('-base')) throw Error('missing tier')
    if (this.failure === 'stall' && name.endsWith('-base')) return new Promise<ArrayBuffer>(() => {})
    if (this.failure === 'network' && name.endsWith('-base')) throw Error('offline')
    return new TextEncoder().encode(width + ' ' + name).buffer
  }
  parse(bytes: ArrayBuffer, ok?: (t: T.CompressedTexture) => void, fail?: (err: unknown) => void) {
    const [width, name] = new TextDecoder().decode(bytes).split(' ')
    const finish = () => {
      if (this.failure === 'worker' && name.endsWith('-tangent')) return fail?.(Error('worker failed'))
      const t = compressed(Number(width))
      if (this.failure === 'corrupt' && name.endsWith('-tangent')) t.mipmaps[2].height = 1
      if (this.failure === 'sparse' && name.endsWith('-base')) delete t.mipmaps[1]
      if (this.failure === 'missing' && name.endsWith('-orm')) t.mipmaps.pop()
      t.addEventListener('dispose', () => this.released.push(t))
      ok?.(t)
    }
    if (this.hold) this.pending.push(finish)
    else finish()
  }
  get models() {
    return this.chains.map((name) => name.replace(/^near\//, ''))
  }
  get chains() {
    return this.calls.filter((c) => c.endsWith('-base')).map((c) => c.slice(0, -5))
  }
}
const spot = (x: number, z: number, radius = 2) => ({ x, y: -1, z, h: 2, radius })
function setup(indoor = false) {
  const source = new Source()
  const stream = new RegionStream({ decoder: source }, { indoor }, source.read)
  const camera = new T.PerspectiveCamera(90, 1, 0.024, 8000)
  const frame = (seconds = 0, velocity?: T.Vector3, height = 1080) => {
    camera.updateMatrixWorld()
    const frustum = new T.Frustum().setFromProjectionMatrix(
      new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
    stream.update(camera, frustum, height, velocity, seconds)
    return stream.ready()
  }
  return { source, stream, camera, frame }
}

for (const id of ['field', 'hangar', 'docks'] as const)
  test(id + ' streams real placements at launch and in the direction of travel', async () => {
    const site = new Site(placeById(id)!, frameById('spark5')!)
    const { source, stream, camera, frame } = setup(site.indoor)
    const models: Record<string, string> = {
      forklift: 'forklift',
      fire: 'mesh-fire',
      tower: 'mesh-tower',
      utility: 'mesh-utility',
      tug: 'mesh-tug',
      van: 'mesh-van',
      cabinet: 'mesh-cabinet',
      ship: 'mesh-cargo',
      crane: 'mesh-crane',
      radar: 'mesh-satel',
    }
    for (const [kind, name] of Object.entries(models)) {
      const spots = site.props
        .filter((p) => p.kind === kind && (kind !== 'forklift' || p.x < 0))
        .map((p) => ({
          x: kind === 'crane' ? p.x - 14 : p.x,
          y: p.y - p.h / 2,
          z: p.z,
          h: p.h,
          radius: 0.501 * Math.hypot(p.w, p.h, kind === 'crane' ? Math.min(19, p.d) : p.d),
        }))
      if (spots.length) stream.register(name, material(name), spots)
    }
    camera.position.copy(site.airborne().pos)
    camera.fov = 62
    camera.aspect = 16 / 9
    camera.updateProjectionMatrix()
    await frame()
    if (id === 'hangar') {
      assert.deepEqual(source.models.sort(), ['forklift', 'mesh-cabinet', 'mesh-utility'])
    } else {
      assert.ok(source.models.includes('forklift') && source.models.includes('mesh-tower'))
      assert.equal(source.models.includes('mesh-crane'), id === 'docks')
      assert.equal(source.models.includes('mesh-cargo'), id === 'docks')
      assert.ok(!source.models.includes('mesh-tug'))
      await frame(1 / 60, new T.Vector3(0, 0, -40))
      assert.ok(source.models.includes('mesh-tug'))
      assert.ok(!source.models.includes('mesh-satel') && !source.models.includes('mesh-fire'))
    }
    stream.dispose()
  })

test('lookahead catches a lateral flyby between frames but rejects distant, rear and out-of-range instances', async () => {
  const { source, stream, frame } = setup()
  for (const [id, placement] of [
    ['mesh-van', spot(38, -13)],
    ['mesh-coupe', spot(-35, -13)],
    ['mesh-tower', spot(118, -13)],
    ['mesh-utility', spot(30, 22)],
    ['mesh-cabinet', { ...spot(34, -13), distance: 10 ** 2 }],
  ] as const)
    stream.register(id, material(id), [placement])
  await frame()
  assert.equal(source.calls.length, 0)
  await frame(0.02, new T.Vector3(30, 0, 0))
  assert.deepEqual(source.models, ['mesh-van'])
  stream.dispose()
})

test('pixel density selects intermediate detail at distance, with a separate release threshold and grace period', async () => {
  const { source, stream, camera, frame } = setup()
  camera.coordinateSystem = T.WebGPUCoordinateSystem
  Object.assign(camera, { _reversedDepth: true })
  camera.updateProjectionMatrix()
  const m = material('forklift'),
    tail = m.map
  stream.register('forklift', m, [spot(0, -30)])
  await frame()
  assert.equal(m.map, tail)
  await frame(0.01, undefined, 2160)
  const near = m.map
  assert.notEqual(near, tail)
  assert.equal(near!.width, 1024)
  assert.deepEqual(source.chains, ['near/forklift'])
  camera.position.z = -6
  await frame(12)
  assert.equal(m.map, near)
  camera.rotation.y = Math.PI
  await frame(5)
  assert.equal(m.map, near)
  camera.rotation.y = 0
  await frame(1)
  assert.equal(m.map, near)
  camera.position.z = 20
  await frame(9)
  assert.equal(m.map, tail)
  assert.equal(source.released.length, 3)
  assert.ok(source.released.includes(near!))
  stream.dispose()
  assert.equal(source.released.length, 3)
})

test('nearest atlas loads first, shared materials switch all maps together and stale queued work is dropped', async () => {
  const { source, stream, camera, frame } = setup()
  source.hold = true
  const id = 'mesh-utility'
  const m = material(id),
    clone = material(id)
  const low = [m.map, m.normalMap, m.aoMap]
  const spots = [spot(0, -4), spot(0, -120)]
  stream.register('mesh-van', material('mesh-van'), [spot(0, -12)])
  stream.register(id, m, spots)
  stream.register(id, clone, spots)
  stream.register('wall', new T.MeshStandardMaterial(), spots)
  const ready = frame()
  assert.deepEqual(source.calls, [id + '-base', id + '-tangent', id + '-orm'])
  await setImmediate()
  assert.equal(source.pending.length, 3)
  source.pending[2]()
  source.pending[0]()
  await setImmediate()
  assert.deepEqual([m.map, m.normalMap, m.aoMap], low)
  camera.rotation.y = Math.PI
  void frame(0.1)
  source.pending[1]()
  await ready
  assert.deepEqual(source.models, [id])
  assert.equal(m.map, clone.map)
  assert.equal(m.roughnessMap, m.metalnessMap)
  assert.equal(m.roughnessMap, m.aoMap)
  for (const [i, t] of [m.map!, m.normalMap!, m.aoMap!].entries()) {
    assert.notEqual(t, low[i])
    assert.equal(t.colorSpace, i ? T.NoColorSpace : T.SRGBColorSpace)
    assert.equal(t.flipY, false)
    assert.equal(t.generateMipmaps, false)
    assert.equal(t.wrapS, T.RepeatWrapping)
    assert.equal(t.wrapT, T.RepeatWrapping)
    assert.ok(t.repeat.equals(low[i]!.repeat) && t.offset.equals(low[i]!.offset))
    assert.equal(t.anisotropy, 4)
    assert.ok(t.version > 0)
  }
  stream.dispose()
  assert.deepEqual([m.map, m.normalMap, m.aoMap], low)
  assert.equal(source.released.length, 3)
})

for (const failure of ['network', 'worker', 'missing', 'sparse'])
  test(failure + ' failure preserves the embedded maps and backs off before retry', async () => {
    const { source, stream, frame } = setup()
    const m = material('mesh-van'),
      low = m.map
    stream.register('mesh-van', m, [spot(0, -4)])
    source.failure = failure
    await frame()
    assert.equal(m.map, low)
    assert.equal(source.released.length, failure === 'missing' || failure === 'sparse' ? 3 : 2)
    source.failure = ''
    await frame(1)
    assert.equal(source.calls.length, 3)
    await frame(1.1)
    assert.equal(source.calls.length, 6)
    assert.notEqual(m.map, low)
    stream.dispose()
  })

test('disposing a scene frees partial and late decodes and unblocks readiness even if a worker terminates', async () => {
  const { source, stream, frame } = setup()
  source.hold = true
  const m = material('mesh-tug'),
    low = m.map
  stream.register('mesh-tug', m, [spot(0, -6)])
  const waiting = frame()
  await setImmediate()
  source.pending[1]()
  await setImmediate()
  stream.dispose()
  await waiting
  assert.ok(source.signals.every((s) => s.aborted))
  assert.equal(source.released.length, 1)
  source.pending[0]()
  await setImmediate()
  assert.equal(source.released.length, 2)
  assert.equal(m.map, low)
  stream.dispose()
  await frame()
  assert.equal(source.calls.length, 3)
})

test('XR considers the denser eye even when its shared culling camera has a wider field of view', async () => {
  const { source, stream } = setup()
  const eyes = new T.ArrayCamera([new T.PerspectiveCamera(85), new T.PerspectiveCamera(52)])
  eyes.fov = 110
  eyes.coordinateSystem = T.WebGPUCoordinateSystem
  Object.assign(eyes, { _reversedDepth: true })
  eyes.updateProjectionMatrix()
  eyes.updateMatrixWorld()
  const frustum = new T.Frustum().setFromProjectionMatrix(
    eyes.projectionMatrix,
    eyes.coordinateSystem,
    eyes.reversedDepth,
  )
  stream.register('forklift', material('forklift'), [spot(0, -31)])
  stream.update(eyes, frustum, 1080)
  await stream.ready()
  assert.deepEqual(source.chains, ['near/forklift'])
  stream.dispose()
})

test('a timed out decode leaves the scene usable and cannot overwrite a successful retry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { source, stream, frame } = setup()
  source.hold = true
  const m = material('mesh-van'),
    low = m.map
  stream.register('mesh-van', m, [spot(0, -5)])
  const ready = frame()
  await setImmediate()
  t.mock.timers.tick(15001)
  await ready
  assert.equal(m.map, low)
  assert.ok(source.signals.every((s) => s.aborted))
  source.hold = false
  await frame(2.1)
  const high = m.map
  assert.notEqual(high, low)
  for (const finish of source.pending) finish()
  await setImmediate()
  assert.equal(source.released.length, 3)
  assert.equal(m.map, high)
  stream.dispose()
  assert.equal(source.released.length, 6)
})

test('a flight reset across sectors discards optional detail that arrived too late', async () => {
  const { source, stream, camera, frame } = setup()
  source.hold = true
  const m = material('mesh-van'),
    low = m.map
  stream.register('mesh-van', m, [spot(0, -6)])
  const ready = frame()
  await setImmediate()
  camera.position.x = 1500
  void frame(9)
  for (const finish of source.pending) finish()
  await ready
  assert.equal(m.map, low)
  assert.equal(source.released.length, 3)
  stream.dispose()
})

for (const id of ['forklift', 'mesh-fire']) {
  test(id + ' upgrades a shared atlas atomically and shrinks using its own decoded tail', async () => {
    const { source, stream, camera, frame } = setup()
    const m = material(id),
      late = material(id)
    const low = m.map,
      lateLow = late.map
    const width = size(id),
      mid = width / 2
    const depth = 2 + (1080 * 2) / (mid * 0.15)
    const spots = [spot(0, -depth)]
    stream.register(id, m, spots)
    await frame()
    const near = m.map!
    assert.equal(near.width, mid)
    assert.equal(m.normalMap!.width, mid)
    stream.register(id, late, spots)
    assert.equal(late.map, near)
    source.hold = true
    camera.position.z = 5 - depth
    const loading = frame(0.1)
    await setImmediate()
    assert.deepEqual(source.chains, ['near/' + id, id])
    source.pending[2]()
    source.pending[0]()
    await setImmediate()
    assert.equal(m.map, near)
    assert.equal(late.map, near)
    assert.equal(source.released.length, 0)
    source.pending[1]()
    await loading
    const full = m.map as T.CompressedTexture
    assert.equal(full.width, width)
    assert.equal(m.normalMap!.width, width)
    assert.equal(m.aoMap!.width, width)
    assert.equal(late.map, full)
    assert.equal(source.released.length, 3)
    assert.deepEqual(source.widths, [mid, mid, mid, width, width, width])
    camera.position.z = 0
    await frame(7.5)
    assert.equal(m.map, full)
    await frame(0.6)
    const smaller = m.map as T.CompressedTexture
    assert.equal(smaller.width, mid)
    assert.notEqual(smaller.source, full.source)
    assert.equal(smaller.mipmaps[0].data, full.mipmaps[1].data)
    assert.equal(smaller.mipmaps.at(-1)!.width, 1)
    assert.equal(smaller.colorSpace, T.SRGBColorSpace)
    assert.equal(m.normalMap!.colorSpace, T.NoColorSpace)
    assert.ok(smaller.repeat.equals(low!.repeat))
    assert.equal(m.aoMap, m.roughnessMap)
    assert.equal(m.metalnessMap, m.roughnessMap)
    assert.equal(source.released.length, 6)
    assert.equal(source.calls.length, 6)
    const freed = new Set<T.Texture>()
    for (const t of [m.map!, m.normalMap!, m.aoMap!]) t.addEventListener('dispose', () => freed.add(t))
    camera.position.z = 200
    await frame(9)
    assert.equal(m.map, low)
    assert.equal(late.map, lateLow)
    assert.equal(freed.size, 3)
    stream.dispose()
  })
}

test('projected flyby, close instance, wide-angle edge and indoor placements skip the middle level', async () => {
  for (const indoor of [false, true]) {
    const { source, stream, frame } = setup(indoor)
    const m = material('forklift')
    // A laterally moving camera only sees the second placement mid-segment.
    const spots = indoor ? [spot(0, 300)] : [spot(0, -16), spot(30, -5)]
    stream.register('forklift', m, spots)
    await frame(0, new T.Vector3(25, 0, 0))
    assert.equal(m.map!.width, 2048)
    assert.deepEqual(source.chains, ['forklift'])
    stream.dispose()
  }
  const { source, stream, frame } = setup()
  stream.register('mesh-fire', material('mesh-fire'), [spot(0, -18), spot(0, -2)])
  stream.register('mesh-tower', material('mesh-tower'), [spot(12, -13)])
  await frame()
  assert.deepEqual(source.chains, ['mesh-fire', 'mesh-tower'])
  stream.dispose()
})

test('XR horizontal viewport density can request the original for just one eye', async () => {
  const { stream, source } = setup()
  const eyes = new T.ArrayCamera([new T.PerspectiveCamera(90), new T.PerspectiveCamera(90)])
  eyes.fov = 100
  eyes.updateProjectionMatrix()
  eyes.updateMatrixWorld()
  const frustum = new T.Frustum().setFromProjectionMatrix(eyes.projectionMatrix)
  eyes.cameras[0].viewport = new T.Vector4(0, 0, 1080, 1080)
  eyes.cameras[1].viewport = new T.Vector4(1080, 0, 2048, 1080)
  stream.register('forklift', material('forklift'), [spot(0, -16)])
  stream.update(eyes, frustum, 1080)
  await stream.ready()
  assert.deepEqual(source.chains, ['forklift'])
  stream.dispose()
})

test('ultrawide projection can require one or both levels beyond the on-axis reach of a sector', async () => {
  const { stream, source, camera, frame } = setup()
  camera.aspect = 3.2
  camera.updateProjectionMatrix()
  // Each spans only 77 px on axis. Toward the edge, local magnification
  // raises the estimates above 128 and 256 px respectively.
  stream.register('mesh-crane', material('mesh-crane'), [spot(0, -30)])
  stream.register('forklift', material('forklift'), [spot(74, -30)])
  stream.register('mesh-tower', material('mesh-tower'), [spot(-90, -30)])
  await frame()
  assert.deepEqual(source.chains, ['near/forklift', 'mesh-tower'])
  stream.dispose()
})

test('a failed upgrade retains the intermediate atlas until a complete retry succeeds', async () => {
  const { source, stream, frame, camera } = setup()
  const m = material('mesh-utility')
  stream.register('mesh-utility', m, [spot(0, -19)])
  await frame()
  const mid = m.map
  source.failure = 'corrupt'
  camera.position.z = -15
  await frame(0.1)
  assert.equal(m.map, mid)
  assert.equal(mid!.width, 768)
  assert.equal(source.released.length, 3)
  source.failure = ''
  await frame(1)
  assert.equal(source.calls.length, 6)
  await frame(1.1)
  assert.equal(m.map!.width, 1536)
  assert.equal(source.calls.length, 9)
  assert.equal(source.released.length, 6)
  stream.dispose()
})

test('both optional levels can fail independently without leaving the embedded atlas as the only option', async () => {
  for (const fail of ['near', 'full'] as const) {
    const { source, stream, frame } = setup()
    const m = material('forklift')
    source.failTier = fail
    stream.register('forklift', m, [spot(0, fail === 'near' ? -16 : -5)])
    await frame()
    assert.deepEqual(source.chains, fail === 'near' ? ['near/forklift', 'forklift'] : ['forklift', 'near/forklift'])
    assert.equal(m.map!.width, fail === 'near' ? 2048 : 1024)
    assert.equal(source.released.length, 2)
    source.failTier = undefined
    await frame(2.1)
    assert.equal(m.map!.width, 2048)
    stream.dispose()
  }
})

test('an upgrade that finishes outside the full-resolution grace period cannot evict the warm intermediate maps', async () => {
  const { source, stream, frame, camera } = setup()
  const m = material('forklift')
  stream.register('forklift', m, [spot(0, -16)])
  await frame()
  const near = m.map
  source.hold = true
  camera.position.z = -11
  const upgrading = frame(0.1)
  await setImmediate()
  camera.position.z = 0
  void frame(9)
  for (const finish of source.pending) finish()
  await upgrading
  assert.equal(m.map, near)
  assert.equal(source.released.length, 3)
  stream.dispose()
})

test('on approach, an in-flight intermediate request finishes before the full upgrade, even for large atlases', async () => {
  for (const width of [1536, 2048, 3072, 4096]) {
    const id = 'atlas-' + width
    sizes.set(id, width)
    const { source, stream, frame, camera } = setup()
    const m = material(id)
    const embedded = m.map
    const spots = [spot(0, -17)]
    stream.register(id, m, spots)
    source.hold = true
    const ready = frame()
    await setImmediate()
    camera.position.z = -12
    void frame(0.5)
    for (const finish of source.pending.splice(0)) finish()
    await setImmediate()
    assert.deepEqual(source.chains, ['near/' + id, id])
    assert.equal(m.map!.width, embedded!.width * 2)
    const clone = m.clone()
    stream.register(id, clone, spots)
    for (const finish of source.pending) finish()
    await ready
    assert.equal(m.map!.width, width)
    assert.equal(clone.map, m.map)
    stream.dispose()
    assert.equal(clone.map, embedded)
    assert.equal(source.released.length, 6)
  }
})

test('retreating during a first full decode keeps its intermediate mips without a second request', async () => {
  const { source, stream, frame, camera } = setup()
  const m = material('forklift')
  stream.register('forklift', m, [spot(0, -5)])
  source.hold = true
  const ready = frame()
  await setImmediate()
  camera.position.z = 11
  void frame(9)
  source.hold = false
  for (const finish of source.pending) finish()
  await ready
  assert.deepEqual(source.chains, ['forklift'])
  assert.equal(m.map!.width, 1024)
  assert.equal(source.released.length, 3)
  stream.dispose()
})

test('camera cuts preempt stale work for a visible object, without a retry penalty on return', async () => {
  const { source, stream, frame, camera } = setup()
  const m = material('forklift')
  const old = m.map
  const rear = material('mesh-van')
  stream.register('forklift', m, [spot(0, -16)])
  stream.register('mesh-van', rear, [spot(0, 5)])
  source.hold = true
  const ready = frame()
  await setImmediate()
  camera.rotation.y = Math.PI
  void frame(0.1)
  assert.ok(source.signals.every((s) => !s.aborted))
  source.hold = false
  void frame(0.2)
  await ready
  assert.ok(source.signals.slice(0, 3).every((s) => s.aborted))
  assert.equal(rear.map!.width, 1024)
  assert.equal(m.map, old)
  camera.rotation.y = 0
  await frame(0.01)
  for (const finish of source.pending) finish()
  await setImmediate()
  assert.equal(source.released.length, 3)
  assert.deepEqual(source.chains, ['near/forklift', 'mesh-van', 'near/forklift'])
  assert.equal(m.map!.width, 1024)
  stream.dispose()
})

test('a transport ignoring cancellation cannot hold up readiness after the deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { source, stream, frame } = setup()
  const m = material('mesh-van')
  const embedded = m.map
  stream.register('mesh-van', m, [spot(0, -6)])
  source.failure = 'stall'
  const ready = frame()
  await setImmediate()
  t.mock.timers.tick(15001)
  await ready
  assert.equal(source.released.length, 2)
  assert.equal(m.map, embedded)
  source.failure = ''
  await frame(2.1)
  assert.equal(m.map!.width, 1024)
  stream.dispose()
})
