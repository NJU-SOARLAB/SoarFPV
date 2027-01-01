import * as T from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  color,
  float,
  positionWorld,
  sampler,
  texture3D,
  varying,
  vec2,
  vec3,
  wgslFn,
} from 'three/tsl'
import { plume, type WindField } from '../world/weather'
import { clamp, smooth } from '../sim/math'
import { loadVolume } from '../world/load'
import type { Quality, Resources } from './landscape'

// RG8 volume atlas. R is liquid water content, G is the optical illumination
// along the local solar axis. Back faces provide the exact ray exit even if
// the aircraft is inside the cloud. The eye position is different in each
// XR view. No screen-space billboards, and no stencil or extra render pass.
const integrate = wgslFn<T.Node[]>(`
fn integrateCloud(field:texture_3d<f32>,filtering:sampler,eye:vec3f,point:vec3f,centre:vec4f,shape:vec4f,
  orient:vec2f,sun:vec3f,tint:vec3f,haze:vec3f,atmosphere:f32,budget:f32)->vec4f{
  let eyeDelta=eye-centre.xyz;
  let endDelta=point-centre.xyz;
  let crossSun=vec2f(-orient.y,orient.x);
  let e=vec3f(dot(eyeDelta.xz,orient),eyeDelta.y,dot(eyeDelta.xz,crossSun))/shape.xyz;
  let b=vec3f(dot(endDelta.xz,orient),endDelta.y,dot(endDelta.xz,crossSun))/shape.xyz;
  let ray=b-e;
  let safe=select(ray,vec3f(1.e-6),abs(ray)<vec3f(1.e-6));
  let t0=(-vec3f(.5)-e)/safe;
  let t1=(vec3f(.5)-e)/safe;
  let bound=min(t0,t1);
  let near=max(0.,max(bound.x,max(bound.y,bound.z)));
  let distance=length(point-eye);
  let travel=max(0.,1.-near);
  let count=clamp(ceil(length(ray)*travel*budget),5.,budget*1.25);
  let step=ray*travel/count;
  let optical=shape.w*.057*distance*travel/count;
  let lightDir=dot(normalize(point-eye),sun);
  let halo=pow(max(lightDir,0.),10.)*.64+pow(max(lightDir,0.),85.)*1.43;
  let jitter=fract(52.982*fract(dot(floor(point*4.),vec3f(.06711056,.00583715,.07127))));
  var p=e+near*ray+vec3f(.5)+step*(.33+.34*jitter);
  var radiance=vec3f(0.);
  var transmission=1.;
  for(var i=0;i<i32(count);i++){
    let uv=vec3f(clamp(p.xy,vec2f(.006),vec2f(.994)),(clamp(p.z,.006,.994)+centre.w)*.125);
    let sample=textureSampleLevel(field,filtering,uv,0.).rg;
    let weight=1.-exp(-optical*sample.x);
    let diffuse=vec3f(.295,.419,.605)*(.56+.57*p.y);
    let beam=(1.28+.94*p.y+halo)*sample.y;
    radiance+=transmission*weight*(diffuse+tint*beam);
    transmission*=1.-weight;
    if(transmission<.012){ break; }
    p+=step;
  }
  let depth=distance*near*atmosphere;
  let col=mix(radiance/max(.001,1.-transmission),haze,1.-exp(-depth*1.38));
  return vec4f(col,(1.-transmission)*(1.-smoothstep(.52,1.18,depth)));
}
`)

// A pooled, world-aligned map of sun transmittance. Stamp the full layer,
// including cells outside the camera frustum. Reproject elevation when sampling
// the terrain so a ridge intercepts the shadow before the valley does.
export class CloudShade {
  private readonly n = 256
  private readonly data = new Uint8Array(this.n * this.n).fill(255)
  readonly map = new T.DataTexture(this.data, this.n, this.n, T.RedFormat)
  private last = -Infinity
  private weather?: WindField['weather']
  private clear = true
  private enabled = false
  constructor(private field: WindField) {
    this.map.minFilter = this.map.magFilter = T.LinearFilter
    this.map.needsUpdate = true
  }
  begin(time: number) {
    const air = this.field
    this.enabled = air.hasClouds && (this.weather !== air.weather || time < this.last || time - this.last >= 0.5)
    if (this.enabled || (!air.hasClouds && !this.clear)) {
      this.data.fill(255)
      this.clear = !air.hasClouds
      this.weather = air.weather
      this.last = time
      this.map.needsUpdate = true
    }
  }
  project(x: number, y: number, z: number, width: number, depth: number, density: number, seed: number) {
    if (!this.enabled) return
    const p = this.field.place
    const [sx, sy, sz] = p.angle
    const n = this.n,
      unitX = n / (2 * p.half),
      unitZ = n / (2 * p.depth)
    const cx = (x - (y * sx) / sy) * unitX + n * 0.5,
      cz = (z - (y * sz) / sy) * unitZ + n * 0.5
    const r = width * unitX * 0.5,
      d = depth * unitZ * 0.5
    const limit = Math.min(n - 2, Math.ceil(cx + r))
    const last = Math.min(n - 2, Math.ceil(cz + d))
    for (let j = Math.max(1, Math.floor(cz - d)); j <= last; j++) {
      const b = (j + 0.5 - cz) / d
      const skew = 0.095 * Math.sin(7 * b + seed * 21)
      for (let i = Math.max(1, Math.floor(cx - r)); i <= limit; i++) {
        const a = (i + 0.5 - cx) / r + skew
        const s = a * a + b * b
        if (s >= 1) continue
        const dim = density * (1 - smooth(0.065, 0.9, s))
        const k = j * n + i
        this.data[k] = Math.max(116, this.data[k] * (1 - 0.48 * dim))
      }
    }
  }
}
const limit = 144
export async function volumeTexture() {
  const bytes = await loadVolume()
  const volume = new T.Data3DTexture(bytes, 96, 64, 768)
  volume.format = T.RGFormat
  volume.type = T.UnsignedByteType
  volume.minFilter = volume.magFilter = T.LinearFilter
  volume.generateMipmaps = false
  volume.unpackAlignment = 1
  volume.needsUpdate = true
  return volume
}

function stationary(key: string) {
  return varying(attribute(key, 'vec4')).setInterpolation(
    T.InterpolationSamplingType.FLAT,
    T.InterpolationSamplingMode.EITHER,
  )
}
type Parcel = {
  x: number
  y: number
  z: number
  width: number
  height: number
  depth: number
  d2: number
  density: number
  index: number
}
const unit = new T.Vector3(0, 1, 0)
export class Cumulus extends T.InstancedMesh<T.BoxGeometry, T.MeshBasicNodeMaterial> {
  private readonly centres = new T.InstancedBufferAttribute(new Float32Array(4 * limit), 4)
  private readonly shapes = new T.InstancedBufferAttribute(new Float32Array(4 * limit), 4)
  private readonly cloud = plume()
  private readonly matrixCloud = new T.Matrix4()
  private readonly cloudRotation = new T.Quaternion()
  private readonly dims = new T.Vector3()
  private readonly bounds = new T.Sphere()
  private readonly records: Parcel[] = []
  private readonly active: Parcel[] = []
  constructor(
    private readonly field: WindField,
    volume: T.Data3DTexture,
    quality: Quality,
  ) {
    const p = field.place
    const material = new T.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: T.BackSide,
      fog: false,
    })
    super(new T.BoxGeometry(), material, limit)
    this.frustumCulled = false
    this.name = 'Convective cloud layer'
    this.count = 0
    this.renderOrder = -15
    const bearing = Math.atan2(p.angle[2], p.angle[0])
    this.cloudRotation.setFromAxisAngle(unit, -bearing)
    this.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.geometry.setAttribute('cloudCenter', this.centres.setUsage(T.DynamicDrawUsage))
    this.geometry.setAttribute('cloudDimensions', this.shapes.setUsage(T.DynamicDrawUsage))
    const atlas = texture3D(volume)
    material.fragmentNode = integrate(
      atlas,
      sampler(atlas),
      cameraPosition,
      positionWorld,
      stationary('cloudCenter'),
      stationary('cloudDimensions'),
      vec2(Math.cos(bearing), Math.sin(bearing)),
      vec3(...p.angle).normalize(),
      color(p.sun),
      color(p.haze),
      float(1 / p.vis),
      float(quality === 'high' ? 38 : quality === 'medium' ? 26 : 17),
    )
  }
  advance(eye: T.Vector3, frustum: T.Frustum, clock: number, shade?: CloudShade) {
    shade?.begin(clock)
    const air = this.field,
      p = air.place
    this.visible = air.hasClouds
    if (!this.visible) {
      this.count = 0
      return
    }
    const w = air.weather
    this.active.length = 0
    const sphere = this.bounds
    const origin = sphere.center
    for (const c of air.cells) {
      if (c.base + 65 > w.cloudBase) continue
      const a = air.column(c, w.cloudBase, clock, this.cloud)
      if (a.lift < 0.12) continue
      // Condensate varies with cell age and a broad crosswind moisture
      // gradient. Several neighbouring updrafts can support one cloud bank.
      const moisture =
        0.68 +
        0.2 * Math.sin(c.x * 0.002 + c.z * 0.0033 - clock * 0.004) +
        0.12 * Math.cos(c.z * 0.0062 - c.x * 0.0015)
      const age = smooth(0.14, 2.64, a.lift)
      const size = clamp(0.5 + 0.5 * Math.sin(c.seed * 46.8 + 1))
      const vitality = smooth(0.18, 0.92, age * moisture)
      if (vitality < 0.02) continue
      const width = a.radius * (2.15 + 3.74 * size + 4.9 * vitality) * (0.62 + 0.38 * age)
      const height = Math.min(
        width * (0.26 + 0.32 * c.seed) * (0.39 + 0.61 * vitality),
        (w.mixingHeight - w.cloudBase) * (0.83 + 0.39 * size),
      )
      if (height < 12) continue
      origin.set(a.x, w.cloudBase + 0.426 * height, a.z)
      const depth = width * (0.69 + 0.48 * Math.cos(11 * c.seed) ** 2)
      shade?.project(origin.x, origin.y, origin.z, width, depth, vitality, c.seed)
      const distanceSquared = eye.distanceToSquared(origin)
      sphere.radius = width * 0.95
      if (distanceSquared > (p.vis * 1.18 + sphere.radius) ** 2 || !frustum.intersectsSphere(sphere)) continue
      const slot = this.active.length
      const record = (this.records[slot] ??= {} as Parcel)
      record.d2 = distanceSquared
      record.x = origin.x
      record.y = origin.y
      record.z = origin.z
      record.index = Math.floor(c.seed * 8)
      record.width = width
      record.height = height
      record.depth = depth
      record.density = vitality
      this.active.push(record)
    }
    this.active.sort((a, b) => a.d2 - b.d2)
    this.count = Math.min(limit, this.active.length)
    for (let i = 0; i < this.count; i++) {
      const r = this.active[this.count - i - 1]
      this.centres.setXYZW(i, r.x, r.y, r.z, r.index)
      this.shapes.setXYZW(i, r.width, r.height, r.depth, r.density)
      this.matrixCloud.compose(
        origin.set(r.x, r.y, r.z),
        this.cloudRotation,
        this.dims.set(r.width, r.height, r.depth),
      )
      this.setMatrixAt(i, this.matrixCloud)
    }
    if (this.count) this.instanceMatrix.needsUpdate = this.centres.needsUpdate = this.shapes.needsUpdate = true
  }
}

export class CloudLayer {
  readonly shade?: CloudShade
  private volume?: Cumulus
  private loading?: Promise<void>
  private disposed = false
  constructor(
    private readonly field: WindField,
    private readonly parent: T.Scene,
    private readonly assets: Resources,
    private quality: Quality,
  ) {
    if (quality !== 'low') {
      this.shade = new CloudShade(field)
      assets.keep('cloud-shade', this.shade.map)
    }
    if (field.hasClouds) assets.add(this.fetch())
  }
  private fetch() {
    return (this.loading ??= volumeTexture().then((volume) => {
      if (this.disposed) {
        volume.dispose()
        return
      }
      this.assets.keep('cumulus', volume)
      this.volume = new Cumulus(this.field, volume, this.quality)
      this.parent.add(this.volume)
    }))
  }
  update(eye: T.Vector3, frustum: T.Frustum, clock: number) {
    if (this.volume) this.volume.advance(eye, frustum, clock, this.shade)
    else if (this.field.hasClouds && !this.loading) {
      // Weather changed in the pause menu. Keep the aircraft and GPU alive
      // even if a network interruption prevents the extra layer loading.
      void this.fetch().catch(() => {
        if (!this.disposed) console.warn('Cumulus volume unavailable')
      })
    }
  }
  dispose() {
    this.disposed = true
  }
}
