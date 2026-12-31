import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Frustum, Matrix4, PerspectiveCamera, Plane, Vector3 } from 'three'
import { loadDEM } from '../server/topography'
import { frameById } from '../src/sim/fleet'
import { quadtree, samplePatch, type Patch } from '../src/view/terrain-grid'
import { TerrainPins } from '../src/view/terrain-pins'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'

const views = {
  canyon: [
    [
      [124, 126, 288],
      [-126, 94, -360],
    ],
    [
      [43, 62, 234],
      [210, 63, 79],
    ],
    [
      [0, 138, -152],
      [-164, 127, 249],
    ],
  ],
  sierra: [
    [
      [-74, 204, 440],
      [-172, 121, 187],
    ],
    [
      [42, 127, 67],
      [140, 43, -71],
    ],
    [
      [-11, 208, 460],
      [24, 133, -318],
    ],
  ],
  field: [
    [
      [44, 29, 129],
      [-29, 4, -38],
    ],
    [
      [-190, 106, 128],
      [-3, 9, 22],
    ],
  ],
  islands: [
    [
      [28, 103, -152],
      [-284, 44, -303],
    ],
  ],
}

// Independent reference. Construct a geometric plane from three original
// elevations and intersect the object's vertical centreline with the plane.
function reference(x: number, z: number, tile: Patch, height: Site['height']) {
  const step = tile.size / (tile.size >= 320 ? 80 : 40)
  const a = tile.x + Math.floor((x - tile.x) / step) * step
  const b = tile.z + Math.floor((z - tile.z) / step) * step
  const point = (i: number, j: number) => new Vector3(i, height(i, j), j)
  const opposite = x - a + z - b <= step ? point(a, b) : point(a + step, b + step)
  const plane = new Plane().setFromCoplanarPoints(point(a + step, b), point(a, b + step), opposite)
  return -(plane.normal.x * x + plane.normal.z * z + plane.constant) / plane.normal.y
}

test('tree, boulder and cactus bases meet the visible terrain across nine Ultra camera positions', (t) => {
  loadDEM('public')
  let checked = 0,
    maxError = 0,
    detached = 0,
    maxGapPixels = 0
  for (const [id, poses] of Object.entries(views)) {
    const place = placeById(id)!
    const site = new Site(place, frameById('spark5')!)
    const pins = new TerrainPins(site)
    const data = new Float32Array(81 * 81 * 4)
    for (const [eye, target] of poses) {
      const cam = new PerspectiveCamera(61, 1280 / 720, 0.12, 8200)
      cam.position.fromArray(eye)
      cam.lookAt(new Vector3().fromArray(target))
      cam.updateMatrixWorld()
      const frustum = new Frustum().setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      )
      const tiles: Patch[] = []
      quadtree(cam.position, place.vis, (x, z, size) => tiles.push({ x, z, size }))
      for (const tile of tiles) {
        const n = tile.size >= 320 ? 80 : 40
        samplePatch(site.height, n, [], { ...tile, bounds: new Box3(), slot: 0 }, data, 0)
        pins.apply(tile, n, data, 0)
      }
      pins.flush()
      for (const [i, p] of site.props.entries()) {
        if (!['tree', 'boulder', 'cactus'].includes(p.kind) || !frustum.containsPoint(new Vector3(p.x, p.y, p.z)))
          continue
        const tile = tiles.find((q) => p.x >= q.x && p.x < q.x + q.size && p.z >= q.z && p.z < q.z + q.size)
        if (!tile) continue
        const ground = reference(p.x, p.z, tile, site.height)
        const base = p.y - p.h * 0.5
        const offset = pins.shifts.array[i + 1]
        const error = Math.abs(site.height(p.x, p.z) + offset - ground)
        maxError = Math.max(maxError, error)
        assert.ok(error < 0.001 && base + offset - ground < 0.001, id + ' ' + p.kind + ' at ' + p.x + ', ' + p.z)
        ++checked
        if (base > ground) {
          const a = new Vector3(p.x, ground, p.z).project(cam),
            b = new Vector3(p.x, base, p.z).project(cam)
          const pixels = Math.hypot((b.x - a.x) * 640, (b.y - a.y) * 360)
          if (pixels > 1) detached++
          maxGapPixels = Math.max(maxGapPixels, pixels)
        }
      }
    }
    pins.shifts.dispose()
  }
  assert.ok(checked > 20000 && detached > 0)
  t.diagnostic(
    JSON.stringify({ checked, withoutCorrectionOver1px: detached, maxGapPixels, maxErrorMetres: maxError }),
  )
})
