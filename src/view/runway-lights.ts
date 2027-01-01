import * as T from 'three/webgpu'
import { attribute, cameraPosition, positionWorld, smoothstep } from 'three/tsl'
import type { Scenery } from './props'

// One revolved profile inside the former 170 mm footing and 242.5 mm height.
// Radius, elevation (mm), paint, roughness, metalness, lens transmission.
const profile: [number, number, string, number, number, number][] = [
  [85, 0, '#222934', 0.82, 0.32, 0],
  [85, 11, '#42484e', 0.65, 0.43, 0],
  [80, 16, '#83888b', 0.48, 0.61, 0],
  [54, 16, '#586268', 0.54, 0.44, 0],
  [48, 21, '#bd7020', 0.64, 0.22, 0],
  [46, 36, '#e8a531', 0.55, 0.21, 0],
  [32, 43, '#724319', 0.61, 0.18, 0],
  [30, 95, '#edad3e', 0.55, 0.19, 0],
  [42, 101, '#985d17', 0.59, 0.21, 0],
  [70, 121, '#dc8616', 0.54, 0.2, 0],
  [73, 138, '#f6b543', 0.49, 0.18, 0],
  [73, 142, '#47443d', 0.53, 0.37, 0],
  [68, 150, '#222b33', 0.73, 0.02, 0],
  [64, 153, '#9aa5aa', 0.43, 0.66, 0],
  [64, 157, '#56707e', 0.33, 0.04, 0.3],
  [67, 164, '#617988', 0.29, 0.02, 0.87],
  [66, 181, '#6b838d', 0.33, 0.02, 1],
  [63, 187, '#466379', 0.37, 0.02, 0.57],
  [66, 192, '#92a7b1', 0.26, 0.02, 0.96],
  [62, 213, '#607483', 0.32, 0.02, 0.92],
  [51, 230, '#728997', 0.32, 0.02, 0.77],
  [32, 240, '#9bafbc', 0.36, 0.02, 0.59],
  [0, 242.5, '#adc0c8', 0.38, 0.02, 0.73],
]

export function runwayLights(s: Scenery) {
  const inset = s.site.place.id === 'meadow'
  const count = inset ? 60 : 62
  const geometry = new T.LatheGeometry(
    profile.map(([r, y]) => new T.Vector2(r / 1000, y / 1000)),
    s.quality === 'low' ? 8 : 12,
  )
  const colors = [],
    finish = []
  const tint = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3)
  const color = new T.Color()
  for (let i = 0; i < geometry.attributes.position.count; i++) {
    const [, , paint, roughness, metalness, transmission] = profile[i % profile.length]
    color.set(paint)
    colors.push(color.r, color.g, color.b)
    finish.push(roughness, metalness, transmission)
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('optic', new T.Float32BufferAttribute(finish, 3))
  geometry.setAttribute('lampTint', tint)
  const material = new T.MeshStandardNodeMaterial({ vertexColors: true })
  const optic = attribute('optic', 'vec3')
  material.roughnessNode = optic.x
  material.metalnessNode = optic.y
  // The lens keeps a broad, continuous luminous area on approach. Vary
  // radiance smoothly rather than switching between bulbs and billboards.
  const far = smoothstep(5, 30, cameraPosition.sub(positionWorld).length())
  material.emissiveNode = attribute('lampTint', 'vec3').mul(optic.z).mul(far.mul(2.55).add(1.48))
  const lamps = new T.InstancedMesh(geometry, material, count)
  const m = new T.Matrix4()
  let i = 0
  for (const side of [-1, 1])
    for (let j = -15; j <= 15; j++) {
      // Meridian uses flush fittings in the pavement. Neither the glider
      // grass nor the two exits on the opposite side carry raised lights.
      if (inset && side > 0 && Math.abs(j) === 6) continue
      const z = (inset ? 15.5 : 9.75) * j
      if (inset) m.makeScale(1, 0.075, 1).setPosition(10.65 * side, 0.006, z)
      else m.makeTranslation(9 * side, 0, z)
      lamps.setMatrixAt(i, m)
      color.set(Math.abs(j) === 15 ? '#fe7455' : '#a9e2ff')
      tint.setXYZ(i++, color.r, color.g, color.b)
    }
  lamps.receiveShadow = true
  lamps.castShadow = s.quality !== 'low'
  lamps.computeBoundingSphere()
  s.add(lamps)
}
