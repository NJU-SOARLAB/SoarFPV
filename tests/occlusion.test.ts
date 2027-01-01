import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ArrayCamera,
  Frustum,
  Group,
  Matrix4,
  PerspectiveCamera,
  Raycaster,
  Sphere,
  Vector3,
  WebGPUCoordinateSystem,
} from 'three'
import { frameById } from '../src/sim/fleet'
import { random } from '../src/sim/math'
import { facades } from '../src/view/facades'
import { Occlusion, occlusionCapacity } from '../src/view/occlusion'
import type { Prop } from '../src/world/objects'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'

const metro = placeById('metro')!
const wall: Prop = { kind: 'office', x: 0, y: 0, z: -10, w: 4, h: 4, d: 2, seed: 0.42 }
const single = () => new Occlusion({ place: metro, props: [wall] })

class ReverseCamera extends PerspectiveCamera {
  override get reversedDepth() {
    return true
  }
}

test('a complete sphere must be behind the wall and strictly inside all four silhouette edges', () => {
  const cull = single()
  const cam = new PerspectiveCamera(78, 16 / 9, 0.024, 8000)
  const sphere = new Sphere(new Vector3(0, 0, -20), 1)
  assert.equal(cull.hidden(sphere), false)
  cull.update(cam)
  assert.ok(cull.hidden(sphere))
  // At the front face depth 9, rays through the edges have slopes +/-2/9.
  const tangent = 20 * (2 / 9) - Math.hypot(1, 2 / 9)
  for (const sign of [-1, 1]) {
    assert.equal(cull.hiddenXYZ(sign * tangent, 0, -20, 1), false)
    assert.equal(cull.hiddenXYZ(0, sign * tangent, -20, 1), false)
    assert.equal(cull.hiddenXYZ(sign * (tangent - 0.5), 0, -20, 1), true)
  }
  assert.equal(cull.hiddenXYZ(0, 0, -9.5, 1), false)
  assert.equal(cull.hiddenXYZ(0, 0, -8, 0.1), false)
  assert.equal(cull.hiddenXYZ(0, 0, 8, 0.1), false)
  assert.equal(cull.hidden(new Sphere()), false)
  assert.equal(cull.hiddenXYZ(NaN, 0, -20, 0.1), false)
})

test('near and far clipping, teleports and a change of layers invalidate the old cones immediately', () => {
  for (const cam of [new PerspectiveCamera(), new ReverseCamera()]) {
    if (cam.reversedDepth) cam.coordinateSystem = WebGPUCoordinateSystem
    const cull = single()
    const refs = cull.planes.slice()
    function visible() {
      cam.updateProjectionMatrix()
      cull.update(cam)
      return !cull.hiddenXYZ(0, 0, -20, 0.2)
    }
    assert.equal(visible(), false)
    cam.near = 9.01
    assert.ok(visible())
    cam.near = 0.024
    cam.far = 10.5
    assert.ok(visible())
    cam.far = 8000
    assert.equal(visible(), false)
    cam.position.z = -10
    assert.ok(visible())
    for (const x of [0, 100, 0, -150, 0]) {
      cam.position.set(x, 0, 0)
      cam.lookAt(0, 0, -20)
      assert.equal(visible(), x !== 0)
    }
    cam.layers.set(1)
    assert.ok(visible())
    assert.equal(cull.active, false)
    assert.equal(cull.planes.length, 5 * occlusionCapacity)
    cull.planes.forEach((plane, i) => {
      assert.equal(plane, refs[i])
      assert.deepEqual(plane.toArray(), [0, 0, 0, -1])
    })
  }
})

test('parented cameras use the current world transform and depth ties keep the geometry', () => {
  const rig = new Group()
  const eye = new ReverseCamera(90, 1, 0.024, 8000)
  eye.coordinateSystem = WebGPUCoordinateSystem
  eye.updateProjectionMatrix()
  rig.add(eye)
  const cull = single()
  cull.update(eye)
  assert.ok(cull.hiddenXYZ(0, 0, -20, 1))
  rig.position.x = 20
  cull.update(eye)
  assert.equal(cull.hiddenXYZ(0, 0, -20, 1), false)

  const far = new Occlusion({ place: metro, props: [{ ...wall, x: 20, z: -500, w: 64, h: 96, d: 20 }] })
  far.update(eye)
  assert.ok(far.active)
  assert.equal(far.hiddenXYZ(20, 0, -490.5, 0.1), false)
  assert.ok(far.hiddenXYZ(20, 0, -530, 0.1))
})

test('a stereo pair keeps a sliver visible in either eye, including asymmetric projections', () => {
  const left = new PerspectiveCamera(85, 1, 0.05, 100)
  const right = left.clone()
  left.position.x = -0.032
  right.position.x = 0.032
  left.setViewOffset(2048, 2048, 60, 0, 1920, 2048)
  right.setViewOffset(2048, 2048, 68, 0, 1920, 2048)
  const l = single(),
    r = single(),
    pair = single(),
    array = single()
  l.update(left)
  r.update(right)
  pair.update(left, right)
  array.update(new ArrayCamera([left, right]))
  let oneEye = 0
  for (let i = -500; i <= 500; i++) {
    const s = new Sphere(new Vector3(i * 0.01, 0, -20), 0.1)
    if (l.hidden(s) !== r.hidden(s)) oneEye++
    assert.equal(pair.hidden(s), l.hidden(s) && r.hidden(s))
    assert.equal(array.hidden(s), pair.hidden(s))
  }
  assert.ok(oneEye > 4)
  assert.ok(pair.hiddenXYZ(0, 0, -20, 1))
  array.update(new ArrayCamera([left, right, left.clone()]))
  assert.equal(array.active, false)
})

test('raycasts against the rendered tower triangles confirm rejected spheres at corners and roofs', (t) => {
  const block = { ...wall, x: 382.19, y: 23.65, z: -562.79, w: 17.23, h: 47.3, d: 21.48 }
  const mesh = facades([block], true)
  assert.equal(mesh.material.transparent, false)
  assert.equal(mesh.material.alphaTest, 0)
  assert.equal(mesh.material.depthWrite, true)
  mesh.updateMatrixWorld(true)
  const cull = new Occlusion({ place: metro, props: [block] })
  const center = new Vector3(block.x, block.y, block.z)
  const left = new PerspectiveCamera(90, 1, 0.024, 8000)
  const right = left.clone()
  const rng = random(142857)
  const ray = new Raycaster(),
    sample = new Vector3(),
    unit = new Vector3()
  let rays = 0
  for (let i = 0; i < 96; i++) {
    const angle = (i * Math.PI) / 12
    const distance = 55 + 150 * rng()
    const offset = new Vector3(Math.cos(angle), (rng() - 0.5) * 4, Math.sin(angle))
      .normalize()
      .multiplyScalar(distance)
    left.position.copy(center).add(offset)
    right.position.copy(left.position).add(new Vector3(0.043, -0.012, 0.049))
    for (const eye of [left, right]) eye.lookAt(center)
    cull.update(left, right)
    for (let j = 0; j < 14; j++) {
      const sphere = new Sphere(center.clone().addScaledVector(offset, -rng() * 1.5), rng() * 6)
      sphere.center.x += (rng() - 0.5) * 45
      sphere.center.y += (rng() - 0.5) * 50
      sphere.center.z += (rng() - 0.5) * 42
      // Also run the plane data at the precision supplied to the GPU.
      const packed = cull.planes.slice(0, 5).every(({ x, y, z, w }) => {
        const f = Math.fround,
          p = sphere.center
        return f(f(f(x) * f(p.x)) + f(f(y) * f(p.y)) + f(f(z) * f(p.z)) + f(w)) > f(sphere.radius)
      })
      if (!cull.hidden(sphere) && !packed) continue
      for (let k = 0; k < 18; k++) {
        const y = (k + 0.5) / 9 - 1
        const r = Math.sqrt(1 - y * y)
        unit.set(r * Math.cos(2.4 * k), y, r * Math.sin(2.4 * k))
        sample.copy(sphere.center).addScaledVector(unit, sphere.radius)
        for (const eye of [left, right]) {
          ray.set(eye.position, unit.subVectors(sample, eye.position).normalize())
          const hit = ray.intersectObject(mesh, false)[0]
          assert.ok(hit && hit.distance < sample.distanceTo(eye.position))
          rays++
        }
      }
    }
  }
  assert.ok(rays > 10000)
  t.diagnostic('Occluded sample rays through a tower shell ' + rays)
  mesh.geometry.dispose()
  mesh.material.dispose()
})

test('only verified solid shells are eligible, and the harbour is opt-in', () => {
  const kinds: Prop['kind'][] = [
    'tree',
    'antenna',
    'tower',
    'house',
    'hangar',
    'crane',
    'gantry',
    'rack',
    'car',
    'tank',
    'ship',
    'boulder',
    'pier',
    'bridge',
  ]
  const props = kinds.map((kind) => ({ ...wall, kind }))
  assert.equal(new Occlusion({ place: metro, props }).candidates, 0)
  const harbour = {
    place: placeById('docks')!,
    props: [...props, { ...wall, kind: 'container' as const }, { ...wall, kind: 'factory' as const }],
  }
  assert.equal(new Occlusion(harbour).candidates, 0)
  assert.equal(new Occlusion(harbour, true).candidates, 2)
  for (const id of ['hangar', 'garage', 'field', 'canyon', 'sierra', 'islands'])
    assert.equal(new Occlusion({ place: placeById(id)!, props: [wall] }, true).candidates, 0)
})

test('the city course hides a substantial share of in-frustum prop bounds with a fixed plane budget', (t) => {
  for (const id of ['metro', 'docks']) {
    const site = new Site(placeById(id)!, frameById('spark5')!)
    const cull = new Occlusion(site, true)
    const cam = new PerspectiveCamera(78, 16 / 9, 0.024, 8000)
    const frustum = new Frustum(),
      vp = new Matrix4()
    const bounds = site.props.map(
      ({ x, y, z, w, h, d }) => new Sphere(new Vector3(x, y, z), 0.501 * Math.hypot(w, h, d)),
    )
    let tested = 0,
      hidden = 0
    for (let i = 0; i < site.gates.length; i++) {
      cam.position.copy(site.gates[i].center)
      cam.lookAt(site.gates[(i + 1) % site.gates.length].center)
      cull.update(cam)
      assert.ok(cull.count <= occlusionCapacity)
      frustum.setFromProjectionMatrix(vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))
      for (const s of bounds) {
        if (!frustum.intersectsSphere(s)) continue
        tested++
        if (cull.hidden(s)) hidden++
      }
    }
    // Report CPU cost separately from the deterministic coverage checks.
    // Use moving views and leave the timing out of pass/fail criteria.
    const rounds = 24 * site.gates.length
    const samples: number[] = []
    for (let batch = 0; batch < 6; batch++) {
      const start = performance.now()
      for (let i = 0; i < rounds; i++) {
        cam.position.copy(site.gates[i % site.gates.length].center)
        cam.lookAt(site.gates[(i + 1) % site.gates.length].center)
        cull.update(cam)
      }
      if (batch > 0) samples.push((1000 * (performance.now() - start)) / rounds)
    }
    const viewAndUpdateUs = Math.round(samples.sort((a, b) => a - b)[2])
    t.diagnostic(
      JSON.stringify({ id, candidates: cull.candidates, views: site.gates.length, tested, hidden, viewAndUpdateUs }),
    )
    assert.ok(tested > 1000 && hidden > 0)
    if (id === 'metro') assert.ok(hidden > 0.35 * tested)
  }
})
