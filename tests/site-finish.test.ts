import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { frameById } from '../src/sim/fleet'
import { lesson } from '../src/sim/mission'
import type { Scenery } from '../src/view/props'
import { addSurfaceFinish } from '../src/view/site-finish'
import {
  bayNumbers,
  finishAtlas,
  grate,
  joint,
  plate,
  rubber,
  sheetSize,
  turn,
  turnStrips,
} from '../src/view/site-finish-atlas'
import { disposeTree } from '../src/view/studio'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'

function decor(id: string, frame = 'spark5', quality = 'high') {
  const site = new Site(placeById(id)!, frameById(frame)!)
  // Stub only the resources which normally depend on a browser device.
  const group = Object.assign(new T.Group(), {
    site,
    quality,
    resources: { sunlight: () => 1 },
  }) as unknown as Scenery
  const n = site.props.length
  addSurfaceFinish(group)
  assert.equal(site.props.length, n)
  return group
}

function read(group: Scenery) {
  assert.equal(group.children.length, 1)
  const mesh = group.children[0] as T.InstancedMesh<T.PlaneGeometry, T.MeshLambertNodeMaterial>
  assert.ok(mesh.isInstancedMesh && mesh.material.isMeshLambertNodeMaterial)
  const g = mesh.geometry
  const rect = g.getAttribute('stampRect')
  const tiles = [...bayNumbers, grate, joint, plate, rubber, ...turnStrips]
  const stamps = Array.from({ length: mesh.count }, (_, i) => {
    const m = new T.Matrix4()
    mesh.getMatrixAt(i, m)
    const points = Array.from({ length: 4 }, (_, j) =>
      new T.Vector3().fromBufferAttribute(g.attributes.position, j).applyMatrix4(m),
    )
    const bounds = new T.Box3().setFromPoints(points)
    const tile = tiles.find(
      ([x, y, w, h]) =>
        x === rect.getX(i) * sheetSize &&
        y + h === rect.getY(i) * sheetSize &&
        w === rect.getZ(i) * sheetSize &&
        h === -rect.getW(i) * sheetSize,
    )
    assert.ok(tile)
    return { tile, points, bounds, center: bounds.getCenter(new T.Vector3()) }
  })
  return { mesh, stamps }
}

test('one local, shadow-receiving draw per site, no low-quality or unrelated map work; disposal releases every resource', () => {
  for (const [id, quality] of [
    ['garage', 'high'],
    ['field', 'low'],
    ['hangar', 'low'],
  ])
    assert.equal(decor(id, 'spark5', quality).children.length, 0)
  for (const [id, quality] of [
    ['field', 'medium'],
    ['hangar', 'high'],
  ]) {
    const g = decor(id, 'spark5', quality)
    const { mesh, stamps } = read(g)
    assert.equal(mesh.geometry.index!.count, 6)
    assert.equal(mesh.geometry.groups.length, 0)
    assert.ok(mesh.count < 300)
    assert.ok(mesh.receiveShadow && !mesh.castShadow)
    assert.ok(mesh.renderOrder < 0)
    const m = mesh.material
    assert.ok(m.transparent && m.depthTest && !m.depthWrite && !m.polygonOffset)
    const map = m.map!
    assert.ok(map.generateMipmaps && map.minFilter === T.LinearMipmapLinearFilter && map.anisotropy >= 4)
    assert.equal(map.format, T.RGFormat)
    assert.ok(map instanceof T.DataTexture && map.image.data!.byteLength <= 2 * 1024 * 1024)
    let area = 0
    for (const {
      points: [a, b, c],
    } of stamps) {
      area += b.distanceTo(a) * c.distanceTo(a)
    }
    assert.ok(area < (id === 'hangar' ? 100 : 220))
    let disposed = 0
    const count = () => disposed++
    mesh.addEventListener('dispose', count)
    mesh.geometry.addEventListener('dispose', count)
    m.addEventListener('dispose', count)
    map.addEventListener('dispose', count)
    disposeTree(g)
    assert.equal(disposed, 4)
  }
})

test('the instanced decals sit just above the paint and clear landing or hover targets', () => {
  for (const [id, frame] of [
    ['field', 'spark5'],
    ['field', 'trainer'],
    ['field', 'zmo'],
    ['hangar', 'whoop3'],
  ]) {
    const g = decor(id, frame)
    const { stamps } = read(g)
    const targets = lesson(g.site).filter((t) => t.land || t.goal.y < 4 || t.stage === 'rise')
    for (const { tile, bounds, center, points } of stamps) {
      const indoor = g.site.indoor,
        runway = tile === rubber
      const y = indoor ? 0 : runway ? 0.006 : 0.004
      for (const p of points) {
        assert.ok(p.y > y + 0.001 && p.y < y + 0.002)
        if (indoor) assert.ok(Math.abs(p.x) <= 21.001 && Math.abs(p.z) <= 35.001)
        else if (runway) assert.ok(Math.abs(p.x) < 4 && Math.abs(p.x) > 0.13 && Math.abs(p.z) < 128)
        else assert.ok(Math.abs(p.x) >= 8.749 && Math.abs(p.x) <= 26.251 && p.z >= -106.001 && p.z <= 38.001)
      }
      if (tile === joint) continue
      for (const { goal, radius } of targets) {
        const p = goal.clone().setY(center.y)
        assert.ok(bounds.distanceToPoint(p) > radius, id + ' ' + frame + ' ' + center.toArray())
      }
      if (!bayNumbers.includes(tile) && tile !== plate && tile !== grate) continue
      for (const o of g.site.props) {
        if (o.y - o.h / 2 > 0.1) continue
        assert.ok(
          o.x + o.w / 2 < bounds.min.x ||
            o.x - o.w / 2 > bounds.max.x ||
            o.z + o.d / 2 < bounds.min.z ||
            o.z - o.d / 2 > bounds.max.z,
        )
      }
    }
    disposeTree(g)
  }
})

test('numbers follow the surviving sheds, match the two indoor walls and read upright from the launch heading', () => {
  for (const [id, frame] of [
    ['field', 'whoop3'],
    ['field', 'trainer'],
    ['hangar', 'spark5'],
  ]) {
    const g = decor(id, frame)
    const { stamps, mesh } = read(g)
    const labels = stamps.filter((s) => bayNumbers.includes(s.tile))
    const sheds = g.site.props.filter((o) => o.kind === 'hangar')
    assert.equal(labels.length, g.site.indoor ? 6 : sheds.length)
    if (frame === 'whoop3') assert.ok(sheds.length < 6)
    const uv = mesh.geometry.attributes.uv
    assert.equal(mesh.material.map!.flipY, false)
    for (const { tile, center, points } of labels) {
      const index = bayNumbers.indexOf(tile)
      if (g.site.indoor) {
        assert.ok(Math.abs(center.z - (index - 1) * 22) < 0.15)
        assert.ok(Math.abs(center.x) > 1.3 && Math.abs(center.x) < 2.9)
      } else {
        const shed = sheds.find((o) => Math.sign(o.x) === Math.sign(center.x) && Math.abs(o.z - center.z) < 3)
        assert.ok(shed)
        assert.equal(index + 1, 3 + Math.round(shed.z / 35) + (shed.x > 0 ? 3 : 0))
      }
      const eye = new T.PerspectiveCamera(74, 16 / 9, 0.05, 1000)
      eye.position.set(center.x, 2.35, center.z + 7)
      eye.lookAt(center)
      eye.updateMatrixWorld()
      const pixels = points.map((p) => p.clone().project(eye))
      for (let i = 0; i < 4; i++) {
        assert.equal(pixels[i].x > 0, uv.getX(i) === 1)
        assert.equal(pixels[i].y > 0, uv.getY(i) === 1)
      }
      assert.ok((pixels[0].y - pixels[2].y) * 720 > 25)
    }
    disposeTree(g)
  }
})

test('RG8 stamps have partial paint wear, transparent gutters and deterministic coverage on reload', () => {
  const atlas = finishAtlas(false),
    repeat = finishAtlas(false)
  assert.deepEqual(atlas.image.data, repeat.image.data)
  const indoor = finishAtlas(true)
  const arcCoverage = new Uint8Array(turn[2] * turn[3])
  for (const [u, v, w, h] of turnStrips) {
    for (let y = v; y < v + h; y++)
      for (let x = u; x < u + w; x++) {
        assert.ok(x >= turn[0] && x < turn[0] + turn[2] && y >= turn[1] && y < turn[1] + turn[3])
        assert.equal(++arcCoverage[(y - turn[1]) * turn[2] + x - turn[0]], 1)
      }
  }
  for (const tile of [...bayNumbers, grate, plate, rubber, turn, joint]) {
    const [u, v, w, h] = tile
    const pixels = (tile === turn || tile === plate ? indoor : atlas).image.data!
    let peak = 0,
      covered = 0
    for (let x = -20; x < w + 20; x++)
      for (let y = -20; y < h + 20; y++) {
        const opacity = pixels[((v + y) * sheetSize + u + x) * 2 + 1]
        if (x < 0 || x >= w || y < 0 || y >= h) assert.equal(opacity, 0)
        else {
          peak = Math.max(peak, opacity)
          if (opacity > 0) {
            covered++
            if (tile === turn) assert.equal(arcCoverage[y * w + x], 1)
          }
        }
      }
    assert.ok(peak > 50 && peak < 255)
    assert.ok(covered > w * h * 0.05)
    if (bayNumbers.includes(tile)) assert.ok(covered < w * h * 0.5)
  }
  for (const map of [atlas, repeat, indoor]) map.dispose()
})
