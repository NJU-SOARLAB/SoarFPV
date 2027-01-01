import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { loadDEM } from '../server/topography'
import { fleet, frameById, motorArms, type Frame } from '../src/sim/fleet'
import { level } from '../src/sim/flight'
import { LandingShadow } from '../src/view/landing-shadow'
import type { Terrain } from '../src/view/landscape'
import { disposeTree } from '../src/view/studio'
import { TilePool } from '../src/view/terrain-grid'
import { TerrainPins } from '../src/view/terrain-pins'
import { Site } from '../src/world/site'
import { creek, placeById } from '../src/world/terrain'

function site(id = 'field', frame = 'spark5') {
  return new Site(placeById(id)!, frameById(frame)!)
}
function texture(s: LandingShadow) {
  return s.material.map as T.DataTexture
}

// Read the mesh actually submitted to the renderer. Find a world point's
// barycentric UV, then use the same texel centres and bilinear filtering.
function darkness(s: LandingShadow, x: number, z: number) {
  const { position: p, uv } = s.geometry.attributes
  const { width: n, data } = texture(s).image
  for (let i = 0; i < s.geometry.drawRange.count; i += 3) {
    const ax = p.getX(i),
      az = p.getZ(i)
    const bx = p.getX(i + 1) - ax,
      bz = p.getZ(i + 1) - az,
      cx = p.getX(i + 2) - ax,
      cz = p.getZ(i + 2) - az
    const det = bx * cz - cx * bz
    if (!det) continue
    const b = ((x - ax) * cz - (z - az) * cx) / det,
      c = (bx * (z - az) - bz * (x - ax)) / det,
      a = 1 - b - c
    if (Math.min(a, b, c) < -1e-6) continue
    const u = (a * uv.getX(i) + b * uv.getX(i + 1) + c * uv.getX(i + 2)) * n - 0.5
    const v = (a * uv.getY(i) + b * uv.getY(i + 1) + c * uv.getY(i + 2)) * n - 0.5
    const col = Math.floor(u),
      row = Math.floor(v),
      k = col + n * row
    if (col < 0 || row < 0 || col >= n - 1 || row >= n - 1) return 0
    const dx = u - col,
      dz = v - row
    return (
      (1 - dz) * ((1 - dx) * data![k] + dx * data![k + 1]) + dz * ((1 - dx) * data![k + n] + dx * data![k + n + 1])
    )
  }
  return 0
}

function foot(f: Frame) {
  if (f.kind === 'quad') {
    const { x, z } = motorArms(f)
    return f.cameraRig === 'gimbal' ? new T.Vector3(x + 0.007, 0, z + 0.006) : new T.Vector3(x, 0, z)
  }
  if (f.kind === 'heli') return new T.Vector3(0.09 * f.length, 0, -0.017 * f.length)
  if (f.tiltrotor) return new T.Vector3(0.026, 0, 0.014)
  return new T.Vector3(
    f.span * (f.engine === 'prop' ? 0.124 : 0.102),
    0,
    f.length * (f.id === 'pattern' ? -0.178 : 0.066),
  )
}

test('all airframes cover the actual feet, skids or wheels through 360° of yaw without resampling or shutter jumps', () => {
  for (const f of fleet) {
    const world = site('field', f.id),
      ship = world.cold(),
      s = new LandingShadow(world)
    s.update(ship, false, true)
    const map = texture(s),
      version = map.version
    assert.ok(s.visible && !s.castShadow && !s.material.depthWrite && s.material.depthTest)
    assert.equal(s.geometry.drawRange.count, 6)
    assert.ok(s.renderOrder > -1 && s.renderOrder < 0)
    const contact = foot(f),
      base = darkness(s, contact.x, contact.z)
    assert.ok(base > 98, f.id + ' ' + base)
    if (f.id === 'spark5') assert.ok(darkness(s, contact.x + 0.015, contact.z) > 52)
    if (f.id === 'whoop3') assert.ok(darkness(s, contact.x + 0.041, contact.z) > 42)
    const array = s.geometry.attributes.position.array
    for (let i = 0; i < 360; i++) {
      ship.q.copy(level((i * Math.PI) / 180))
      ship.pos.x = Math.sin(i * 0.12)
      s.update(ship, false, true)
      const p = contact.clone().applyQuaternion(ship.q)
      assert.ok(Math.abs(darkness(s, p.x, p.z) - base) < 0.01, f.id)
      assert.equal(texture(s).version, version)
      assert.equal(s.geometry.attributes.position.array, array)
    }
    const { width: n, data } = map.image
    for (let j = 0; j < n; j++)
      assert.equal(data![j] + data![j * n] + data![n * j + n - 1] + data![n * (n - 1) + j], 0)
    let disposed = 0
    map.addEventListener('dispose', () => disposed++)
    s.material.addEventListener('dispose', () => disposed++)
    s.geometry.addEventListener('dispose', () => disposed++)
    disposeTree(s)
    assert.equal(disposed, 3)
  }
})

test('hover cues fade with clearance, respect PCF and vanish aloft or during respawn, with a single draw near the ground', () => {
  for (const [id, frame] of [
    ['hangar', 'whoop3'],
    ['garage', 'spark5'],
    ['field', 'atlas7'],
    ['field', 'trainer'],
    ['field', 'zen700'],
  ]) {
    const world = site(id, frame),
      ship = world.cold(),
      s = new LandingShadow(world)
    let last = 256
    for (const height of [0, 0.06, 0.3, 1.4, 3, 4]) {
      ship.pos.y = height + ship.clearance
      s.update(ship)
      const peak = Math.max(...texture(s).image.data!)
      assert.ok(s.visible && peak > 1 && peak < last && peak <= 197, frame + ' ' + height + ' ' + peak)
      last = peak
      s.update(ship, false, true)
      assert.ok(Math.max(...texture(s).image.data!) <= peak)
    }
    ship.pos.y = 5
    s.update(ship)
    assert.ok(!s.visible)
    ship.pos.y = ship.clearance
    s.update(ship, true)
    assert.ok(!s.visible)
    s.update(ship)
    assert.ok(s.visible)
    disposeTree(s)
  }
})

test('gear, tilt rotors and bank alter the footprint while the cockpit camera and vehicle state remain independent', () => {
  for (const frame of ['vector', 'turbine', 'zmo']) {
    const world = site('field', frame),
      ship = world.cold(),
      s = new LandingShadow(world)
    const center = ship.pos.clone(),
      q = ship.q.clone()
    s.update(ship)
    const x = frame === 'zmo' ? 0.282 : 0,
      z = frame === 'zmo' ? -0.133 : -0.283 * ship.f.length
    const start = darkness(s, x, z)
    if (frame === 'zmo') ship.dyn.nacelle = 1
    else ship.dyn.gear = 0
    s.update(ship)
    assert.ok(darkness(s, x, z) < start * 0.6)
    assert.ok(center.equals(ship.pos) && q.equals(ship.q))
    const bytes = texture(s).image.data!.slice()
    ship.q.copy(level(0, 0.09, 0.38))
    s.update(ship)
    assert.notDeepEqual(texture(s).image.data, bytes)
    disposeTree(s)
  }
})

test('paint, concrete and bare ground have separate receivers; room boundaries and water cut the footprint', () => {
  for (const [id, x, z] of [
    ['field', 8.75, 0],
    ['metro', 12, 38],
    ['docks', -63.97, 0],
    ['hangar', 20.97, 0],
  ] as const) {
    const world = site(id),
      s = new LandingShadow(world),
      ship = world.cold().place(x, z, 0.33)
    s.update(ship)
    assert.ok(s.visible)
    const p = s.geometry.attributes.position
    for (let i = 0; i < s.geometry.drawRange.count; i += 3) {
      const px = x + (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3
      const pz = z + (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3
      const floor = id === 'field' ? (px < 8.75 ? 0.006 : 0.004) : id === 'metro' && pz < 38 ? 0.004 : 0
      for (let j = i; j < i + 3; j++) {
        assert.ok(Math.abs(ship.pos.y + p.getY(j) - floor - 0.0018) < 1e-6)
        if (id === 'docks') assert.ok(x + p.getX(j) >= -64.00001)
        if (id === 'hangar') assert.ok(x + p.getX(j) <= 21.00001)
      }
    }
    if (id === 'field' || id === 'docks') {
      ship.place(id === 'docks' ? -64.01 : creek(0), 0, 0)
      s.update(ship)
      assert.ok(!s.visible)
    }
    disposeTree(s)
  }
})

test('sloping shadows follow the visible terrain triangles, even across adjacent tiles or a change of detail', () => {
  loadDEM('public')
  for (const id of ['field', 'canyon', 'sierra']) {
    const world = site(id, 'trainer'),
      ship = world.cold(),
      pins = new TerrainPins(world)
    for (const n of [24, 40]) {
      const tile = new TilePool(world, new T.MeshLambertNodeMaterial(), n, 2)
      const terrain = new T.Group().add(tile) as Terrain
      tile.request(40, 0, 40)
      tile.request(80, 0, 40)
      tile.resolve(pins, ship.pos)
      const frustum = new T.Frustum()
      for (const plane of frustum.planes) plane.setComponents(0, 1, 0, 10000)
      tile.cull(frustum)
      const s = new LandingShadow(world, terrain)
      const step = 40 / n
      let peak = 0
      for (let frame = 0; frame < 60; frame++) {
        const x = 78 + frame / 15,
          z = 10 + frame / 4
        ship.pos.set(x, world.height(x, z) + ship.clearance + 0.15, z)
        ship.q.copy(level(0.09 * frame, 0.04, 0.21))
        s.update(ship)
        assert.ok(s.visible)
        const p = s.geometry.attributes.position
        for (let i = 0; i < s.geometry.drawRange.count; i += 3) {
          const px = x + (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3
          const pz = z + (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3
          const y = ship.pos.y + (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3
          const ax = Math.floor(px / step) * step,
            az = Math.floor(pz / step) * step
          const u = (px - ax) / step,
            v = (pz - az) / step
          const b = Math.fround(world.height(ax + step, az)),
            c = Math.fround(world.height(ax, az + step))
          const reference =
            u + v <= 1
              ? (1 - u - v) * Math.fround(world.height(ax, az)) + u * b + v * c
              : (u + v - 1) * Math.fround(world.height(ax + step, az + step)) + (1 - u) * c + (1 - v) * b
          assert.ok(Math.abs(y - reference - 0.0018) < 0.00001)
          peak = Math.max(peak, Math.abs(reference))
        }
      }
      assert.ok(peak > 0.02)
      for (const plane of frustum.planes) plane.setComponents(0, 1, 0, -10000)
      tile.cull(frustum)
      s.update(ship)
      assert.ok(!s.visible)
      disposeTree(s)
      disposeTree(terrain)
    }
    pins.shifts.dispose()
  }
})
