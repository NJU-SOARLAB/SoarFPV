import * as T from 'three/webgpu'
import { attribute, fwidth, max, smoothstep, texture, uv, vec3 } from 'three/tsl'
import { random } from '../sim/math'
import { meadowBays } from '../world/meadow'
import { panelHeight } from './ground-paint'
import type { Scenery } from './props'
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
  type Tile,
} from './site-finish-atlas'

const quarter = Math.PI / 2
const steel = '#788184'
const sealant = '#4b4239'
const tyre = '#090a0b'

// Floor heights and bay centres match the panels and stripes in airfield.ts.
// The wear and sealant sit just above the stripe paint and below the
// contact shadows, even where a cut crosses a lane boundary.
export function addSurfaceFinish(s: Scenery) {
  const id = s.site.place.id
  if (s.quality === 'low' || (id !== 'field' && id !== 'hangar' && id !== 'meadow')) return
  const indoor = id === 'hangar'
  const stamps: { tile: Tile; transform: T.Matrix4; color: T.Color }[] = []
  function stamp(tile: Tile, ink: string, x: number, z: number, w: number, d: number, yaw = 0) {
    const floor = panelHeight(s, x)
    const transform = new T.Matrix4()
      .makeRotationY(yaw)
      .scale(new T.Vector3(w, 1, d))
      .setPosition(x, floor + 0.0015, z)
    const color = new T.Color(ink).multiplyScalar(s.resources.sunlight(x, z))
    stamps.push({ tile, transform, color })
  }
  if (indoor) {
    // The saw cuts follow the support columns. Leave the launch circle and
    // central arrows clear of stencils and access covers.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++)
        for (let j = -3; j < 3; j++) stamp(joint, sealant, (j + 0.5) * 7, side * (i + 0.5) * 5.8, 7, 0.07)
      for (const x of [2.84, 8, 14.5])
        for (let i = -5; i < 5; i++) stamp(joint, sealant, side * x, (i + 0.5) * 7, 7, 0.07, quarter)
      for (let k = 0; k < 3; k++) {
        stamp(bayNumbers[k], '#d9c99e', side * 2.04, (k - 1) * 21.9, 1.38, 0.92)
        stamp(plate, steel, side * 2.48, (k - 1) * 21.9 + 4.76, 0.84, 0.307, quarter)
      }
    }
    // Turning marks near the forklift approaches.
    for (const [x, z, size, side] of [
      [2.72, 17.95, 3.8, -1],
      [-3.38, -22.37, 4.14, 1],
    ]) {
      const scale = size / turn[2]
      for (const tile of turnStrips) {
        const [u, v, w, h] = tile
        const dx = (u - turn[0] + w / 2) * scale - size / 2
        const dz = (v - turn[1] + h / 2) * scale - size / 2
        stamp(tile, tyre, x + side * dx, z + side * dz, w * scale, h * scale, side < 0 ? Math.PI : 0)
      }
    }
  } else if (id === 'meadow') {
    for (const [i, z] of meadowBays.entries()) {
      stamp(bayNumbers[i], '#edb440', 57.1, z - 2.2, 2.35, 1.57)
      stamp(grate, steel, 49.25, z + 4.5, 1.08, 0.395, quarter)
    }
    for (let j = -19; j <= 19; j++) stamp(joint, sealant, 67, j * 6.5, 38, 0.085)
    for (let j = -20; j < 20; j++)
      for (let i = 1; i < 6; i++) stamp(joint, sealant, 48 + (38 * i) / 6, 6.5 * (j + 0.5), 6.5, 0.085, quarter)
    const rng = random(71231)
    for (const end of [-1, 1]) {
      for (let i = 0; i < 11; i++) {
        const z = end * (144 + 3.4 * i + 2.1 * rng()),
          offset = 0.75 * (rng() - 0.5)
        const length = 5.5 + 14 * rng(),
          yaw = (end > 0 ? Math.PI : 0) + (rng() - 0.5) * 0.05
        for (const side of [-1, 1]) stamp(rubber, tyre, side * 1.26 + offset, z, 0.175 + 0.14 * rng(), length, yaw)
      }
    }
  } else {
    for (const side of [-1, 1]) {
      // Only the apron is poured in slabs. The asphalt strip is continuous.
      for (let i = 1; i < 24; i++)
        for (const x of [13.125, 21.875]) stamp(joint, sealant, side * x, -106 + 6 * i, 8.75, 0.08)
      for (const x of [13.125, 17.5, 21.875])
        for (let i = 0; i < 24; i++) stamp(joint, sealant, side * x, -103 + 6 * i, 6, 0.08, quarter)
      for (let i = 0; i < 7; i++) stamp(grate, steel, side * 9.46, 31 - 21 * i, 1.08, 0.395, quarter)
    }
    // Course clearance can remove individual sheds. Derive the number from
    // the surviving building, using the same order as its overhead sign.
    for (const o of s.site.props) {
      if (o.kind !== 'hangar') continue
      const side = Math.sign(o.x)
      const n = 2 + Math.round(o.z / 35) + (side > 0 ? 3 : 0)
      stamp(bayNumbers[n], '#edb440', side * 11.79, o.z - 2.48, 2.01, 1.34)
    }
    const rng = random(57188)
    for (const end of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const z = end * (88 + i * 6.6 + 3 * rng()),
          x = 0.96 + rng() * 0.61,
          drift = (rng() - 0.5) * 0.54
        const yaw = (end > 0 ? Math.PI : 0) + 0.027 * (rng() - 0.5),
          length = 7.2 + 9 * rng()
        for (const side of [-1, 1])
          stamp(rubber, tyre, side * x + drift, z + 1.6 * rng(), 0.14 + 0.13 * rng(), length, yaw)
      }
    }
    for (const side of [-1, 1]) stamp(rubber, tyre, side * 1.91, 24.7 + side * 0.35, 0.18, 8.25, Math.PI - 0.014)
  }

  // A single shadow-receiving instanced draw. The map also remains on the
  // material so Stage.dispose can collect both the buffer and the texture.
  const geometry = new T.PlaneGeometry().rotateX(-quarter)
  const rect = new T.InstancedBufferAttribute(new Float32Array(4 * stamps.length), 4)
  geometry.setAttribute('stampRect', rect)
  const map = finishAtlas(indoor)
  // Skip lighting and shadow lookups in empty texels around the curved tracks.
  const material = new T.MeshLambertNodeMaterial({ map, transparent: true, depthWrite: false, alphaTest: 1 / 255 })
  const region = attribute('stampRect', 'vec4')
  const tc = uv().mul(region.zw).add(region.xy)
  const ink = texture(map, tc)
  // Suppress the last few mip levels before adjacent tiles can bleed into
  // each other at glancing angles. This also tracks each eye's resolution.
  const footprint = fwidth(tc).mul(sheetSize)
  const fade = smoothstep(14, 36, max(footprint.x, footprint.y)).oneMinus()
  material.colorNode = vec3(ink.r)
  material.opacityNode = ink.g.mul(fade)
  const mesh = new T.InstancedMesh(geometry, material, stamps.length)
  stamps.forEach(({ tile: [x, y, w, h], transform, color }, i) => {
    mesh.setMatrixAt(i, transform)
    mesh.setColorAt(i, color)
    // The data rows start at the top, and launch faces world -Z.
    rect.setXYZW(i, x / sheetSize, (y + h) / sheetSize, w / sheetSize, -h / sheetSize)
  })
  mesh.renderOrder = -1
  mesh.receiveShadow = true
  mesh.computeBoundingSphere()
  s.add(mesh)
}
