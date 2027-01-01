import * as T from 'three/webgpu'
import { attribute, positionWorld, texture, uv, vec2, wgslFn } from 'three/tsl'
import { grains } from './pavement'
import { random } from '../sim/math'
import type { Scenery } from './props'

// R is surviving paint, G is aggregate. The small losses and scratches are
// integrated by the sampler, so a distant line converges to a solid colour.
export function paintFilm() {
  const n = 256,
    data = new Uint8Array(2 * n * n),
    rng = random(45832)
  for (let i = 0; i < data.length; i += 2) {
    data[i] = 255
    data[i + 1] = 255 * rng()
  }
  for (let k = 0; k < 950; k++) {
    const x = Math.floor(rng() * n),
      y = Math.floor(rng() * n)
    const rx = 1 + 3 * rng() ** 3,
      ry = 1 + 6 * rng() ** 4
    const loss = 0.24 + 0.72 * rng()
    for (let dy = -Math.floor(ry); dy <= ry; dy++)
      for (let dx = -Math.floor(rx); dx <= rx; dx++) {
        const d = (dx / rx) ** 2 + (dy / ry) ** 2
        if (d >= 1) continue
        const index = 2 * (((y + dy + n) % n) * n + ((x + dx + n) % n))
        data[index] *= 1 - loss * (1 - 0.5 * d) * (0.6 + 0.4 * rng())
      }
  }
  const map = new T.DataTexture(data, n, n, T.RGFormat)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.anisotropy = 8
  map.needsUpdate = true
  return map
}

// The width of each frayed border is measured in metres. Fade the erosion
// independently across the strip and along it, including at grazing angles.
const wear = wgslFn<T.Node[]>(`
fn roadPaint(st:vec2f,spec:vec3f,grit:vec2f,scuff:vec2f,stone:f32)->vec4f{
  let side=.5-abs(st-.5);
  let px=fwidth(st)*spec.xy;
  let visible=1.-smoothstep(vec2f(.006),vec2f(.041),px);
  let bite=.001+.004*grit.y+.012*(1.-grit.x)+.009*(1.-scuff.x);
  let film=smoothstep(vec2f(.0),vec2f(.004),side*spec.xy-bite);
  let edge=mix(vec2f(1.),film,visible);
  let coverage=grit.x*(.82+.16*grit.y)*(.84+.16*scuff.x)*min(edge.x,edge.y);
  let dye=.81+.27*grit.y+.1*scuff.y;
  if(spec.z>1.5){
    return vec4f(vec3f((.53+.47*dye)*(.961+.51*stone)),(.45+.53*coverage)*mix(.72,1.,grit.x));
  }
  if(spec.z>.5){
    let contact=smoothstep(.0,.22,side.x)*smoothstep(.0,.3,side.y);
    let track=.36+.19*scuff.y+.18*grit.y;
    return vec4f(vec3f(1.),contact*track);
  }
  return vec4f(vec3f(dye*(1.+.47*stone)),coverage);
}`)

type Strip = { ink: string; x: number; z: number; w: number; d: number; yaw: number; style: number }

export function panelHeight(s: Scenery, x: number) {
  if (s.site.place.id === 'meadow') return x < -11 ? 0 : x < 11 ? 0.006 : 0.004
  return s.site.indoor ? 0 : Math.abs(x) < 8.75 ? 0.006 : 0.004
}

// Rectangles from both the airfield and the individual sheds share the
// same transparent pass. Decals and contact shadows draw on top of it.
export class GroundPaint {
  private strips: Strip[] = []
  put(ink: string, x: number, z: number, w: number, d: number, yaw = 0, style: 'line' | 'rubber' | 'pad' = 'line') {
    this.strips.push({ ink, x, z, w, d, yaw, style: style === 'rubber' ? 1 : style === 'pad' ? 2 : 0 })
  }
  attach(s: Scenery) {
    if (!this.strips.length) return
    if (s.quality === 'low') {
      for (const { ink, x, z, w, d, yaw } of this.strips)
        s.block(ink, x, panelHeight(s, x) + 0.0004, z, w, 0.0008, d, 'lit', yaw)
      this.strips.length = 0
      return
    }
    const geometry = new T.PlaneGeometry().rotateX(-Math.PI / 2)
    const spec = new T.InstancedBufferAttribute(new Float32Array(3 * this.strips.length), 3)
    geometry.setAttribute('paintSpec', spec)
    const map = paintFilm()
    const mat = new T.MeshLambertNodeMaterial({ map, transparent: true, depthWrite: false })
    // Rotate the film relative to the runway so 300 m straight lines don't
    // reveal a short repeat. Use a second scale for broader tyre abrasion.
    const world = positionWorld.xz
    const grain = world.mul(0.68).add(positionWorld.zx.mul(vec2(0.41, -0.41)))
    mat.colorNode = wear(
      uv(),
      attribute('paintSpec', 'vec3'),
      texture(map, grain).rg,
      texture(map, world.mul(0.133)).rg,
      grains(s.resources.texture(s.site.indoor ? 'hangar_concrete_floor' : 'asphalt_02'), !s.site.indoor),
    ) as T.Node<'vec4'>
    const mesh = new T.InstancedMesh(geometry, mat, this.strips.length)
    const matrix = new T.Matrix4(),
      scale = new T.Vector3(),
      color = new T.Color()
    this.strips.forEach(({ ink, x, z, w, d, yaw, style }, i) => {
      matrix
        .makeRotationY(yaw)
        .scale(scale.set(w, 1, d))
        .setPosition(x, panelHeight(s, x) + 0.0008, z)
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, color.set(ink).multiplyScalar(s.resources.sunlight(x, z)))
      spec.setXYZ(i, w, d, style)
    })
    mesh.renderOrder = -2
    mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    s.add(mesh)
    this.strips.length = 0
  }
}
