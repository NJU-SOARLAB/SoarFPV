import { Observer } from '../src/view/camera'
import { frameById, motorArms, idleRotor, omniRig } from '../src/sim/fleet'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'
import type { Prefs } from '../src/ui/common'
import { level } from '../src/sim/flight'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3, WebGPUCoordinateSystem, Quaternion } from 'three'
import { renderScales, reconstruction } from '../src/view/lens'
import { jitterPattern, ProjectionHistory } from '../src/view/reprojection'
import { Exposure, shutterSeconds, shutterReadout } from '../src/view/exposure'

function camera() {
  const cam = new PerspectiveCamera(67, 16 / 9, 0.024, 8000)
  cam.coordinateSystem = WebGPUCoordinateSystem
  Object.assign(cam, { _reversedDepth: true })
  cam.updateProjectionMatrix()
  cam.updateMatrixWorld()
  return cam
}
const near = (a: number, b: number, epsilon = 1e-8) => assert.ok(Math.abs(a - b) < epsilon, a + ' vs ' + b)

test('FSR modes have exact render scale, unknown settings preserve native', () => {
  assert.equal(reconstruction('garbage'), 'native')
  assert.equal(reconstruction('__proto__'), 'native')
  assert.equal(reconstruction('fsr77'), 'fsr77')
  assert.equal(renderScales.native, 1)
  assert.equal(3840 * renderScales.fsr67, 2560)
  assert.equal(2160 * renderScales.fsr50, 1080)
  near(renderScales.fsr77 * 1.3, 1)
})

test('camera shutter integrates the same motion at different render cadences, including a wrapped roll', () => {
  near(shutterSeconds(50), 1 / 120)
  assert.equal(shutterSeconds(0), 0)
  assert.equal(shutterSeconds(NaN), 0)
  assert.equal(shutterReadout(50), '180° · 1/120 s')
  for (const hz of [30, 60, 120, 165, 240]) {
    const cam = camera(),
      pose = new Exposure()
    cam.rotation.z = Math.PI - 0.001
    pose.measure(cam, 0, 50, 0, true)
    cam.rotation.z += (2 * Math.PI) / hz
    cam.quaternion.set(-cam.quaternion.x, -cam.quaternion.y, -cam.quaternion.z, -cam.quaternion.w)
    cam.position.z -= 35 / hz
    pose.measure(cam, 1 / hz, 50, 0, true)
    near(pose.rotation.z, Math.PI / 60)
    near(pose.rotation.x, 0)
    near(pose.travel.z, -35 / 120)
    near(pose.travel.y, 0)
    for (const z of [0.025, 0.1, 1, 10, 32, 364, 7100]) {
      const reversed = new Vector3(0, 0, -z).applyMatrix4(cam.projectionMatrix).z
      near(reversed * pose.frustum.z + pose.frustum.w, 1 / z)
    }
  }
})
test('pose measurement includes a lens offset, rejects camera cuts and leaves stabilized views sharp', () => {
  const cam = camera(),
    pose = new Exposure()
  const axis = new Vector3(0, 1, 0),
    rig = new Vector3(0, 0.03, -0.18)
  cam.position.copy(rig)
  pose.measure(cam, 0, 100, 0, true)
  cam.quaternion.setFromAxisAngle(axis, 0.04)
  cam.position.copy(rig).applyQuaternion(cam.quaternion)
  pose.measure(cam, 1 / 60, 100, 0, true)
  near(pose.travel.length(), 0.36 * Math.sin(0.02))
  near(pose.rotation.y, 0.04)
  const sharp = () => {
    near(pose.rotation.length(), 0)
    near(pose.travel.length(), 0)
  }
  pose.measure(cam, 1 / 60, 100, 0, true)
  sharp()
  cam.rotateY(0.71)
  pose.measure(cam, 1 / 60, 100, 2, true)
  sharp()
  cam.position.x = 99
  pose.measure(cam, 1 / 60, 100, 2, true)
  sharp()
  cam.fov = 34
  cam.rotateX(0.04)
  pose.measure(cam, 1 / 60, 100, 2, true)
  sharp()
  cam.rotateZ(0.1)
  pose.measure(cam, 0.4, 100, 2, true)
  sharp()
  for (const [percent, enabled] of [
    [0, true],
    [100, false],
  ] as const) {
    cam.translateX(0.2)
    pose.measure(cam, 1 / 60, percent, 2, enabled)
    sharp()
  }
})
test('temporal reprojector uses unjittered world points, restores HUD matrices and invalidates history', () => {
  const point = new Vector3(1.99, -2.12, -41)
  const cam = camera(),
    history = new ProjectionHistory()
  const prior = point.clone().project(cam)
  const run = (width = 1631, dt = 1 / 60, station = 'fpv1') => {
    const projection = cam.projectionMatrix.clone(),
      inverse = cam.projectionMatrixInverse.clone()
    history.begin(cam, width, 891, dt, station)
    const jittered = projection.equals(cam.projectionMatrix) === false
    history.restore(cam)
    assert.ok(cam.projectionMatrix.equals(projection))
    assert.ok(cam.projectionMatrixInverse.equals(inverse))
    assert.equal(jittered, history.weight > 0)
    return history.weight
  }
  assert.equal(run(), 0)
  cam.position.set(0.05, 0.02, 0.17)
  cam.quaternion.copy(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.013))
  cam.updateMatrixWorld()
  assert.ok(run() > 0.6)
  const current = point.clone().project(cam)
  near(current.applyMatrix4(history.matrix).distanceTo(prior), 0)
  assert.equal(run(1024), 0)
  assert.equal(run(1024, 0.016, 'fpv2'), 0)
  assert.equal(run(1024, 0, 'fpv2'), 0)
  assert.ok(run(1024, 0.016, 'fpv2') > 0)
  cam.rotateZ(0.63)
  cam.updateMatrixWorld()
  assert.equal(run(1024, 0.016, 'fpv2'), 0)
  for (const axis of [0, 1])
    near(
      jitterPattern.reduce((n, v) => n + v[axis], 0),
      0,
    )
})

test('high refresh panels do not double the blur between fixed 120 Hz steps', () => {
  const cam = camera(),
    pose = new Exposure()
  pose.measure(cam, 0, 50, 0, true)
  cam.rotateZ(0.04)
  pose.measure(cam, 1 / 240, 50, 0, true, 1 / 120)
  near(pose.rotation.z, 0.04)
  pose.measure(cam, 1 / 240, 50, 0, true, 0)
  near(pose.rotation.z, 0.04)
  pose.measure(cam, 0, 50, 0, true, 0)
  near(pose.rotation.z, 0)
})

test('measured OmniNxt hinges and camera baselines stay in the same rigid frame under bank', () => {
  const f = frameById('omninxt')!
  if (f.kind !== 'quad') throw Error()
  const site = new Site(placeById('hangar')!, f)
  const cam = new Observer(site, {} as HTMLCanvasElement)
  const a = site.airborne()
  near(motorArms(f).x, 0.0535)
  near(motorArms(f).z, 0.0535)
  near(f.hubY!, -0.044)
  near(idleRotor(f) * f.maxRPM, 1200)
  near(f.maxRPM, 35000)
  assert.equal(omniRig.fullFov, 220)
  a.q.copy(level(0.69, -0.21, 1.72))
  const positions: Vector3[] = []
  for (let rig = 0; rig < 5; rig++) {
    cam.follow(a, 0.016, { camera: 'fpv', fov: 100, rig, tilt: null, fisheye: 0 } as Prefs, false)
    const local = cam.position.clone().sub(a.pos).applyQuaternion(a.q.clone().invert())
    if (rig === 0) near(local.distanceTo(new Vector3(0, 0.017, -0.12)), 0)
    else {
      near(Math.abs(local.x), 0.0735)
      near(Math.abs(local.z), 0.0735)
      near(local.y, 0.017)
      const look = cam.getWorldDirection(new Vector3()).applyQuaternion(a.q.clone().invert())
      near(look.dot(new Vector3(local.x, 0, local.z).normalize()), 1)
      positions.push(cam.position.clone())
    }
  }
  for (let i = 0; i < 4; i++) near(positions[i].distanceTo(positions[(i + 1) % 4]), 0.147)
})

test('AURA holds its horizon, drives the gimbal over time and triples focal length', () => {
  const site = new Site(placeById('field')!, frameById('aura3s')!)
  const cam = new Observer(site, {} as HTMLCanvasElement)
  cam.aspect = 16 / 9
  const a = site.airborne()
  const config = { camera: 'fpv', rig: 0, tilt: -6, gimbalFov: 74 } as Prefs
  cam.follow(a, 0, config, false)
  const wide = cam.projectionMatrix.elements[0]
  const initial = cam.quaternion.clone()
  a.q.copy(level(0, 0.43, 0.77))
  cam.follow(a, 1 / 60, config, false)
  near(cam.quaternion.angleTo(initial), 0, 5e-8)
  config.tilt = -11
  config.rig = 1
  cam.follow(a, 1 / 60, config, false)
  const moved = cam.quaternion.angleTo(initial)
  assert.ok(moved > 0 && moved < 0.08)
  near(cam.projectionMatrix.elements[0] / wide, 3)
  for (let i = 0; i < 120; i++) cam.follow(a, 1 / 60, config, false)
  near(cam.quaternion.angleTo(initial), (5 * Math.PI) / 180, 1e-6)
})
