import type { MeshStandardNodeMaterial, Texture } from 'three/webgpu'
import {
  cameraPosition,
  materialColor,
  materialRoughness,
  normalMap,
  positionWorld,
  smoothstep,
  texture,
  vec2,
  vec3,
} from 'three/tsl'

// The primary asphalt scan spans nine metres. At quad landing height its
// texels cover several screen pixels. Add an independent sub-millimetre
// band from the same tile, including its actual tangent and roughness.
// An oblique second projection breaks the alignment with the main scan.
function coordinates() {
  const p = positionWorld.xz.mul(vec2(1, -1))
  return vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.y.mul(0.8).sub(p.x.mul(0.6))).mul(2.42)
}
function detailWeight() {
  return smoothstep(0.72, 4.5, positionWorld.sub(cameraPosition).length()).oneMinus()
}
export function grains(map: Texture, asphalt: boolean) {
  const texel = texture(map, coordinates()).rgb
  // Linear-light means of the two source tiles. A distant footprint
  // converges to the original albedo and specular response.
  return texel
    .dot(vec3(0.2126, 0.7152, 0.0722))
    .sub(asphalt ? 0.107 : 0.0302)
    .mul(asphalt ? 3.75 : 14)
    .clamp(-0.33, 0.67)
    .mul(detailWeight())
}

export function microSurface(material: MeshStandardNodeMaterial, asphalt: boolean) {
  const map = material.map!,
    normal = material.normalMap!
  const grain = grains(map, asphalt)
  const fine = texture(normal, coordinates()).xy.sub(0.5)
  // Rotate tangent slopes back to the original UV frame before adding
  // them. Keep the normal-map blue component and original material scale.
  const tilt = vec2(fine.x.mul(0.8).sub(fine.y.mul(0.6)), fine.y.mul(0.8).add(fine.x.mul(0.6)))
  const scanned = texture(normal).rgb
  const detail = tilt.mul(detailWeight()).mul(asphalt ? 0.76 : 0.54)
  const scale = material.normalScale
  material.colorNode = materialColor.rgb.mul(grain.add(1))
  material.normalNode = normalMap(vec3(scanned.xy.add(detail), scanned.z), vec2(scale.x, scale.y))
  material.roughnessNode = materialRoughness.sub(grain.mul(asphalt ? 0.19 : 0.12)).clamp(0.045, 1)
}
