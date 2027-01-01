import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { frameById } from '../src/sim/fleet'
import type { Prefs } from '../src/ui/common'
import { airfield } from '../src/view/airfield'
import { Observer } from '../src/view/camera'
import { paintFilm } from '../src/view/ground-paint'
import type { Resources } from '../src/view/landscape'
import { Scenery } from '../src/view/props'
import { disposeTree } from '../src/view/studio'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'

// Use the actual airfield, including parking marks placed by Scenery.
// Only the unrelated sign and contact-shadow canvases need browser stubs.
function field(id: string, frame = 'spark5') {
  const site = new Site(placeById(id)!, frameById(frame)!)
  const sheds = site.props.filter((p) => p.kind === 'hangar')
  site.props.splice(0, site.props.length, ...sheds)
  const ctx = new Proxy(
    { createRadialGradient: () => ({ addColorStop() {} }) },
    {
      get: (target, key) => Reflect.get(target, key) ?? (() => {}),
    },
  )
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ getContext: () => ctx }) },
  })
  try {
    const assets = { sunlight: () => 1, texture: () => new T.Texture() } as unknown as Resources
    const decor = new Scenery(site, 'high', assets)
    airfield(decor)
    decor.finish()
    const meshes = decor.children.filter((o): o is T.Mesh => o instanceof T.Mesh)
    const marks = meshes.filter((m) => m.geometry.hasAttribute('paintSpec'))
    assert.equal(marks.length, 1)
    const paint = marks[0] as T.InstancedMesh<T.PlaneGeometry, T.MeshLambertNodeMaterial>
    const lamps = meshes.find((m) => m.geometry.hasAttribute('lampTint')) as
      T.InstancedMesh<T.LatheGeometry, T.MeshStandardNodeMaterial> | undefined
    const ring = meshes.find((m) => m.geometry instanceof T.RingGeometry)!
    return {
      site,
      paint,
      lamps,
      ring,
      sheds,
      dispose: () => {
        decor.visibility.dispose()
        disposeTree(decor)
      },
    }
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original)
    else Reflect.deleteProperty(globalThis, 'document')
  }
}

test('the stripe batch keeps the painted direction, height and extent of the runway, shed floors and hangar', () => {
  for (const id of ['field', 'hangar']) {
    const { site, paint, lamps, ring, sheds, dispose } = field(id)
    assert.ok(paint.isInstancedMesh && paint.receiveShadow && !paint.castShadow)
    assert.ok(paint.material.transparent && !paint.material.depthWrite && paint.material.depthTest)
    assert.equal(paint.geometry.index!.count, 6)
    assert.equal(paint.count, site.indoor ? 278 : 276 + 37 * sheds.length)
    const matrix = new T.Matrix4(),
      spec = paint.geometry.attributes.paintSpec
    const heading = [],
      stripes = [],
      aim = [],
      counts = [0, 0, 0]
    for (let i = 0; i < paint.count; i++) {
      paint.getMatrixAt(i, matrix)
      const [x, y, z] = new T.Vector3().setFromMatrixPosition(matrix).toArray()
      const surface = site.indoor ? 0 : Math.abs(x) < 8.75 ? 0.006 : 0.004
      assert.ok(y > surface && y <= surface + 0.001)
      const w = spec.getX(i),
        d = spec.getY(i)
      counts[spec.getZ(i)]++
      if (!site.indoor && x === 0 && Math.abs(w - 0.23) < 0.001) {
        assert.ok(Math.abs(z - 32) - d / 2 > 1.33, 'runway marking crosses the landing pad')
        heading.push(z)
      }
      if (!site.indoor && d > 300) stripes.push([+x.toFixed(2), d])
      if (!site.indoor && Math.abs(w - 1.38) < 0.001) aim.push([x, z])
    }
    assert.equal(counts[1], site.indoor ? 0 : 18)
    assert.equal(counts[2], 3)
    assert.equal(ring.position.z, site.indoor ? 30 : 32)
    assert.ok(Math.abs(ring.position.y - (site.indoor ? 0.0008 : 0.0068)) < 1e-6)
    if (site.indoor) assert.equal(lamps, undefined)
    else {
      assert.deepEqual(
        heading,
        Array.from({ length: 23 }, (_, i) => (i === 14 ? 34.75 : (i - 11) * 11)),
      )
      assert.deepEqual(stripes, [
        [-7.91, 303],
        [-8.38, 305],
        [7.91, 303],
        [8.38, 305],
      ])
      assert.deepEqual(aim, [
        [-5, -104],
        [5, -104],
        [-5, 104],
        [5, 104],
      ])
    }
    let disposed = 0
    paint.material.map!.addEventListener('dispose', () => disposed++)
    dispose()
    assert.equal(disposed, 1)
  }
})

test('one opaque lathed runway lamp batch retains every light position, threshold colour and original envelope', () => {
  const { lamps, dispose } = field('field')
  assert.ok(lamps?.isInstancedMesh)
  assert.equal(lamps.count, 62)
  assert.ok(lamps.castShadow && lamps.receiveShadow && !lamps.material.transparent)
  assert.equal(lamps.geometry.groups.length, 0)
  const { position, optic, lampTint } = lamps.geometry.attributes
  for (let i = 0; i < position.count; i++) {
    const p = new T.Vector3().fromBufferAttribute(position, i)
    assert.ok(p.y >= 0 && p.y <= 0.242501 && Math.hypot(p.x, p.z) <= (p.y > 0.17 ? 0.07001 : 0.08501))
    assert.ok(optic.getX(i) > 0.2 && optic.getX(i) < 1)
    if (p.y < 0.15) assert.equal(optic.getZ(i), 0)
    if (p.y > 0.17) assert.ok(optic.getZ(i) > 0.5)
  }
  const m = new T.Matrix4()
  for (let i = 0; i < lamps.count; i++) {
    lamps.getMatrixAt(i, m)
    const z = ((i % 31) - 15) * 9.75
    assert.deepEqual(new T.Vector3().setFromMatrixPosition(m).toArray(), [i < 31 ? -9 : 9, 0, z])
    assert.equal(lampTint.getX(i) > lampTint.getZ(i), Math.abs(z) > 139)
  }
  dispose()
})

test('the repeating film has stable native mips, small losses and a continuous far-field mean', () => {
  const a = paintFilm(),
    b = paintFilm()
  assert.ok(a.generateMipmaps && a.minFilter === T.LinearMipmapLinearFilter && a.anisotropy >= 4)
  assert.ok(a.wrapS === T.RepeatWrapping && a.wrapT === T.RepeatWrapping)
  assert.equal(a.format, T.RGFormat)
  const pixels = a.image.data!
  assert.deepEqual(pixels, b.image.data)
  let total = 0,
    chipped = 0
  for (let i = 0; i < pixels.length; i += 2) {
    total += pixels[i]
    if (pixels[i] < 180) chipped++
  }
  const n = pixels.length / 2
  assert.ok(total / (255 * n) > 0.9 && total / (255 * n) < 0.98)
  assert.ok(chipped / n > 0.04 && chipped / n < 0.16)
  a.dispose()
  b.dispose()
})

test('cold FPV and moving low passes keep the landing ring and centre line above the floor in depth', () => {
  class ReversedObserver extends Observer {
    override get reversedDepth() {
      return true
    }
  }
  for (const [id, frame] of [
    ['field', 'whoop3'],
    ['hangar', 'whoop3'],
    ['field', 'trainer'],
    ['field', 'zmo'],
  ]) {
    const { site, ring, dispose } = field(id, frame)
    const flight = site.cold(),
      eye = new ReversedObserver(site, {} as HTMLCanvasElement)
    const config = { camera: 'fpv', fov: 106, fisheye: 60, rig: 0, tilt: null } as Prefs
    eye.aspect = 16 / 9
    eye.coordinateSystem = T.WebGPUCoordinateSystem
    eye.follow(flight, 0, config, false)
    if (frame === 'whoop3') {
      const front = ring.position.clone()
      front.z -= (ring.geometry as T.RingGeometry).parameters.outerRadius
      assert.ok(Math.abs(front.project(eye).y) < 1)
    }
    const y0 = flight.pos.y,
      z0 = flight.pos.z
    const floor = site.indoor ? 0 : 0.006
    for (let i = 0; i < 120; i++) {
      const t = i / 120
      flight.pos.set(0, y0 + t * 2.8, z0 - t * (site.indoor ? 17 : 60))
      eye.follow(flight, 1 / 120, config, false)
      const mark = new T.Vector3(0, ring.position.y, eye.position.z - 1 - 10 * t)
      const underlying = eye.position.clone().lerp(mark, (eye.position.y - floor) / (eye.position.y - mark.y))
      mark.project(eye)
      underlying.project(eye)
      assert.ok(Math.abs(mark.y) < 1 && Math.abs(mark.y - underlying.y) < 1e-7)
      assert.ok(Math.fround(mark.z) > Math.fround(underlying.z))
    }
    dispose()
  }
})
