import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { TerrainPins } from './terrain-pins'
import { AssetError } from '../ui/errors'
import { cargoLight, cargoWaves, reflectedStructures } from './water-light'
import { moorings } from './cargo-water'
import { groundCover } from './ground-light'
import { farmland } from './meadow-farms'
import { horizon } from '../world/load'
import { TilePool, quadtree } from './terrain-grid'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import * as T from 'three/webgpu'
import {
  float,
  modelViewProjection,
  vec4,
  cameraViewMatrix,
  wgslFn,
  positionWorld,
  normalWorldGeometry,
  cameraPosition,
  color,
  texture,
  vec2,
  vec3,
  uniform,
  mix,
  smoothstep,
  atan,
  positionLocal,
} from 'three/tsl'
import type { Site } from '../world/site'
import { random, smooth } from '../sim/math'
import { horizonSize, type Locale } from '../world/terrain'

export type Quality = 'low' | 'medium' | 'high'
// The horizon bake and ground cover span the central 5120 m even where
// the terrain extends beyond them. Blend to unoccluded before clamping.
const shadeSpan = 5120,
  fadeStart = 2290,
  fadeEnd = shadeSpan / 2 - shadeSpan / horizonSize
export class Resources {
  readonly decoder: KTX2Loader
  constructor(device: GPUDevice) {
    // Resource requests start before Renderer.init completes. The device
    // already exposes the exact enabled formats, including on mobile GPUs.
    // The local Basis build uses static bindings under the same CSP as the
    // game. Never fetch a third-party decoder while loading a flight.
    this.decoder = new KTX2Loader()
      .setTranscoderPath('./codec/')
      .setWorkerLimit(Math.min(4, Math.max(1, Math.floor(navigator.hardwareConcurrency / 3) || 2)))
    this.decoder.workerConfig = {
      bptcSupported: device.features.has('texture-compression-bc'),
      astcSupported: device.features.has('texture-compression-astc'),
      etc2Supported: device.features.has('texture-compression-etc2'),
      dxtSupported: false,
      etc1Supported: false,
      astcHDRSupported: false,
      pvrtcSupported: false,
    }
  }
  private files = new Map<string, T.Texture>()
  private loading: Promise<void>[] = []
  private radiance: Promise<void>[] = []
  private terrainShade?: Uint8Array
  private extended = false
  terrainLight(site: Site) {
    this.extended = site.place.id === 'meadow'
    this.terrainShade = horizon(site.place)
    return this.keep('terrain-horizon', maskTexture(this.terrainShade, horizonSize))
  }
  sunlight(x: number, z: number) {
    if (!this.terrainShade) return 1
    const n = horizonSize
    const i = Math.max(0, Math.min(n - 1, Math.floor((0.5 + x / shadeSpan) * n)))
    const j = Math.max(0, Math.min(n - 1, Math.floor((0.5 + z / shadeSpan) * n)))
    const light = this.terrainShade[j * n + i] / 255
    return this.extended
      ? light + (1 - light) * smooth(fadeStart, fadeEnd, Math.max(Math.abs(x), Math.abs(z)))
      : light
  }
  skyReady() {
    return Promise.all(this.radiance)
  }
  private track(sky = false) {
    let loaded!: () => void, failed!: (reason: unknown) => void
    const job = new Promise<void>((resolve, reject) => {
      loaded = resolve
      failed = (error) => reject(new AssetError(error))
    })
    this.loading.push(job)
    if (sky) this.radiance.push(job)
    return { loaded, failed }
  }
  sky(id: string) {
    if (this.files.has(id)) return this.files.get(id)!
    const { loaded, failed } = this.track(true)
    const t = new HDRLoader().load('./sky/' + id + '.hdr', loaded, undefined, failed)
    t.wrapS = T.RepeatWrapping
    this.files.set(id, t)
    return t
  }
  texture(id: string) {
    if (!this.files.has(id)) {
      const { loaded, failed } = this.track()
      // The node graph keeps this texture object. All levels are encoded
      // offline, including the vertical flip used by the previous UV layout.
      const t = new T.CompressedTexture([], 1, 1)
      this.decoder.load(
        './textures/' + id + '.ktx2',
        (source) => {
          t.copy(source)
          t.name = id
          t.colorSpace = /-(rough|normal)$/.test(id) ? T.NoColorSpace : T.SRGBColorSpace
          t.wrapS = t.wrapT = T.RepeatWrapping
          t.anisotropy = 4
          t.needsUpdate = true
          loaded()
        },
        undefined,
        failed,
      )
      this.files.set(id, t)
    }
    return this.files.get(id)!
  }
  keep(id: string, t: T.Texture) {
    this.files.set(id, t)
    return t
  }
  add(promise: Promise<void>) {
    this.loading.push(promise)
  }
  async ready(report?: (done: number, total: number) => void) {
    const count = this.loading.length
    let loaded = 0
    report?.(loaded, count)
    await Promise.all(
      this.loading.map(async (job) => {
        await job
        report?.(++loaded, count)
      }),
    )
  }
  dispose() {
    this.files.forEach((t) => t.dispose())
    this.files.clear()
    this.decoder.dispose()
  }
}

// Measured elevation of the brightest radiance in each equirectangular sky.
// Preserve the horizon and zenith while placing the original disc on the
// very same vector used by the shadow camera, water and screen optics.
function skyLatitude(p: Locale, y: T.Node<'float'>) {
  const from = ((p.night ? 13.89 : p.id === 'docks' ? 6.15 : p.id === 'canyon' ? 19.16 : 47.99) * Math.PI) / 180
  const to = Math.atan2(p.angle[1], Math.hypot(p.angle[0], p.angle[2]))
  const height = y.clamp(-1, 1).asin()
  const falloff = smoothstep(0, to, height).mul(smoothstep(to, Math.PI / 2, height).oneMinus())
  return height
    .add(falloff.mul(from - to))
    .div(Math.PI)
    .add(0.5)
}
export function skyDome(p: Locale, assets: Resources) {
  const sunset = p.id === 'docks',
    night = !!p.night,
    late = p.id === 'canyon'
  const name = night
    ? 'qwantani_moonrise'
    : sunset
      ? 'qwantani_sunset'
      : late
        ? 'qwantani_late_afternoon'
        : 'kloofendal_48d_partly_cloudy'
  const atlas = assets.sky(name + '_puresky')
  const angle = (late || sunset || night ? 0.6 : 0.595) - Math.atan2(p.angle[2], p.angle[0]) / (2 * Math.PI)
  const tint = night
    ? vec3(0.047, 0.067, 0.132)
    : sunset
      ? vec3(0.65, 0.3, 0.16)
      : late
        ? vec3(0.79, 0.78, 0.8)
        : vec3(1.05, 1.2, 1.46)
  const dir = positionLocal.normalize()
  const skyUV = vec2(
    atan(dir.z, dir.x)
      .div(Math.PI * 2)
      .add(angle)
      .fract(),
    skyLatitude(p, dir.y),
  )
  const mat = new T.MeshBasicNodeMaterial({ side: T.BackSide, depthWrite: false, fog: false })
  // Draw the sky last among opaque surfaces. The reversed-Z clear value
  // is zero. Leave XY and W untouched so the panorama still follows the
  // physical ray, including each eye's off-axis projection.
  const clip = modelViewProjection as T.Node<'vec4'>
  mat.vertexNode = vec4(clip.xy, 0, clip.w)
  const disk = dir.dot(vec3(...p.angle).normalize()).max(0)
  const scattering = disk.pow(66).mul(0.075).add(disk.pow(630).mul(0.24)).add(disk.pow(22000).mul(5.5))
  const radiance = texture(atlas, skyUV).rgb.mul(tint)
  // In soaring weather the active 3D cumulus layer replaces clouds
  // painted into the original sky. Keep the sun aligned with the scene.
  const convective = uniform(0)
  const clear = mix(color(p.haze), color(p.sky), smoothstep(-0.05, 0.53, dir.y).pow(0.66))
    .mul(1.08)
    .add(color(p.sun).mul(disk.pow(7).mul(0.33).add(disk.pow(80000).mul(18))))
  const skyLight = mix(radiance.min(night ? 2.6 : 25), clear, convective).add(
    color(p.sun)
      .mul(scattering)
      .mul(night ? 0.26 : 1),
  )
  mat.colorNode = mix(color(p.haze), skyLight, smoothstep(-0.04, 0.114, dir.y))
  const sky = new T.Mesh(new T.SphereGeometry(12, 32, 24), mat)
  sky.frustumCulled = false
  sky.renderOrder = 500
  return Object.assign(sky, { convective })
}

// Split the surface into independent directional swell and finer capillary
// waves. Filter the spectrum against the projected pixel footprint to avoid
// a stationary checkerboard at the horizon.
const waves = wgslFn<T.Node[]>(`
  fn swell(point:vec3f,time:f32)->vec3f{
    let footprint=fwidth(point.xz);
    let p=point.xz;
    let q=p+vec2f(sin(p.y*.049+p.x*.033)+sin(p.y*.157),cos(p.x*.058+p.y*.021)+sin(p.x*.116))*.69;
    var slope=vec2f(0.);
    var dir=vec2f(.841,.541);
    var k=.26;
    var weight=.016;
    var height=0.;
    var phase=.17;
    for(var i=0;i<6;i++){
      let band=1.-smoothstep(.55,2.4,dot(abs(dir),footprint)*k);
      let theta=dot(dir,q)*k+phase-sqrt(9.81*k)*time*.64+height*2.14;
      let b=sin(theta);
      slope+=dir*cos(theta)*weight*band;
      height+=b*weight*band*1.38;
      dir=mat2x2f(.137,.99057,-.99057,.137)*dir;
      phase=phase*1.17+3.2687;
      k*=1.659;
      weight*=.945;
    }
    return vec3f(slope,height);
  }
`)
// Periodic wind-wave slopes. A sum of integer lattice modes gives a
// seamless field, with its high frequencies filtered by hardware mipmaps.
function windWaves(assets: Resources) {
  const n = 256,
    mask = n - 1
  const rng = random(71175)
  const cosine = Float32Array.from({ length: n }, (_, i) => Math.cos((i * 2 * Math.PI) / n))
  const field = new Float32Array(n * n * 2)
  let amplitude = 0
  for (let k = 0; k < 120; k++) {
    const dir = (rng() - 0.5) * 2.83 + 0.46
    const length = 2 + Math.pow(rng(), 1.7) * 66
    const x = Math.round(Math.cos(dir) * length),
      z = Math.round(Math.sin(dir) * length)
    const weight = Math.pow(length, -0.21) * (0.5 + rng() * 0.68)
    const phase = Math.floor(n * rng())
    amplitude += 0.5 * weight * weight
    for (let j = 0, p = 0; j < n; j++)
      for (let i = 0; i < n; i++, p += 2) {
        const v = (cosine[(phase + i * x + j * z) & mask] * weight) / length
        field[p] += v * x
        field[p + 1] += v * z
      }
  }
  const data = new Uint8Array(n * n * 2)
  const norm = 54 / Math.sqrt(amplitude)
  for (let i = 0; i < field.length; i++) data[i] = Math.min(255, Math.max(0, Math.round(128 + field[i] * norm)))
  const map = new T.DataTexture(data, n, n, T.RGFormat)
  map.generateMipmaps = true
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return assets.keep('swell', map)
}
function bathymetry(site: Site, assets: Resources) {
  const n = 512,
    scale = 5120 / n
  const data = new Uint8Array(n * n)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const depth = site.water! - site.height((i + 0.5 - n / 2) * scale, (j + 0.5 - n / 2) * scale)
      data[j * n + i] = Math.max(0, Math.min(255, Math.round((depth + 2) * 12)))
    }
  const map = new T.DataTexture(data, n, n, T.RedFormat)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return assets.keep('bathymetry', map)
}
export function sea(site: Site, assets: Resources) {
  const p = site.place,
    port = p.id === 'docks',
    river = p.id === 'field'
  const clock = uniform(0)
  const m = new T.MeshBasicNodeMaterial({ fog: false })
  const w = waves(positionWorld, clock) as T.Node<'vec3'>
  const spectrum = windWaves(assets)
  const p0 = positionWorld.xz
  const p1 = vec2(p0.x.mul(0.882).add(p0.y.mul(0.471)), p0.x.mul(-0.471).add(p0.y.mul(0.882)))
  const p2 = vec2(p0.x.mul(0.633).sub(p0.y.mul(0.774)), p0.x.mul(0.774).add(p0.y.mul(0.633)))
  const a = texture(spectrum, p1.div(69).sub(clock.mul(vec2(0.036, 0.009)))).rg.sub(0.5)
  const b = texture(spectrum, p2.div(22).add(clock.mul(vec2(0.057, -0.025)))).rg.sub(0.5)
  const detail = texture(spectrum, p0.div(6.3).sub(clock.mul(vec2(0.072, 0.033)))).rg.sub(0.5)
  const swell = a.mul(0.28).add(b.mul(0.23)).add(detail.mul(0.171)).add(w.xy)
  const n = vec3(swell.x, 1, swell.y).normalize()
  const toEye = cameraPosition.sub(positionWorld)
  const reflected = toEye.normalize().negate().reflect(n)
  const atlas = assets.sky((port ? 'qwantani_sunset' : 'kloofendal_48d_partly_cloudy') + '_puresky')
  const offset = (port ? 0.6 : 0.595) - Math.atan2(p.angle[2], p.angle[0]) / (2 * Math.PI)
  const skyUV = vec2(
    atan(reflected.z, reflected.x)
      .div(Math.PI * 2)
      .add(offset)
      .fract(),
    skyLatitude(p, reflected.y.abs()),
  )
  const sky = texture(atlas, skyUV)
    .level(float(2.65))
    .rgb.mul(port ? vec3(0.69, 0.39, 0.21) : vec3(0.95, 1, 1.07))
    .min(6)
  const uv = positionWorld.xz.div(5120).add(0.5)
  const depth = texture(bathymetry(site, assets), uv).r.mul(21.25).sub(2)
  const shallow = port ? color(0x244351) : river ? color(0x46847f) : color(0x48b9ae)
  const deep = port ? color(0x182838) : river ? color(0x145565) : color(0x075079)
  const base = mix(shallow, deep, smoothstep(0, river ? 5 : 13, depth)).mul(w.z.mul(1.27).add(0.78))
  const f = toEye.normalize().dot(n).max(0.0).oneMinus().pow(4).mul(0.89).add(0.053)
  const light = reflected
    .dot(vec3(...p.angle).normalize())
    .max(0)
    .pow(590)
    .mul(port ? 8.9 : 6.7)
  const waterSky = reflectedStructures(p, positionWorld, reflected, sky)
  const glare = vec3(1, 0.87, 0.68).mul(light)
  const ships = port || p.id === 'islands' ? moorings(site) : undefined
  let glitter = mix(base, waterSky, f).add(glare)
  if (ships) {
    m.positionNode = cargoWaves(clock)
    glitter = cargoLight(
      ships,
      p,
      clock,
      reflected,
      toEye.normalize(),
      vec3(a.x, detail.y, w.z),
      glitter,
      base,
      glare,
      f,
    )
  }
  const foam = smoothstep(0.19, 2.8, depth.add(w.z.mul(3.2)))
    .oneMinus()
    .mul(smoothstep(-0.12, 0.42, a.x.add(detail.y)))
    .mul(0.46)
  const seaColor = port ? glitter : mix(glitter, vec3(0.79, 0.88, 0.89), foam)
  m.colorNode = mix(seaColor, color(p.haze), smoothstep(440, 3030, toEye.length()))
  const mesh = Object.assign(new T.Mesh(ships?.geometry ?? new T.PlaneGeometry(10000, 10000), m), { clock })
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = p.water ?? -10
  mesh.renderOrder = 1
  return mesh
}

function maskTexture(bytes: Uint8Array, n: number, format: T.PixelFormat = T.RedFormat) {
  const tex = new T.DataTexture(bytes, n, n, format)
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipMapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

const detailNormal = wgslFn<T.Node[]>(`
  fn stratumNormal(n:vec3f, ground:vec2f, east:vec2f, up:vec2f, north:vec2f, eye:vec3f, world:vec3f)->vec3f{
    let gradient=pow(abs(n),vec3f(4.));
    let w=gradient/max(.001,gradient.x+gradient.y+gradient.z);
    let stone=vec3f(0.,east.y,east.x)*w.x+vec3f(up.x,0.,up.y)*w.y+vec3f(north.x,north.y,0.)*w.z;
    let soil=vec3f(ground.x,0.,ground.y);
    let slope=smoothstep(.062,.49,1.-n.y);
    let detail=mix(soil*.81,stone*1.29,slope);
    let tangent=detail-n*dot(n,detail);
    let influence=1.-.64*smoothstep(41.,350.,distance(eye,world));
    return normalize(n+tangent*influence);
  }
`)

function surface(
  p: Locale,
  assets: Resources,
  coverMap: T.Texture,
  lightMap: T.Texture,
  quality: Quality,
  fields?: T.Texture,
  cloudShade?: T.Texture,
) {
  const mat = new T.MeshLambertNodeMaterial()
  const desert = p.id === 'canyon',
    island = p.id === 'islands',
    snow = p.id === 'sierra'
  const soil = desert ? 'red_sand' : island ? 'coast_sand_01' : 'grass_ground'
  const crag = desert ? 'sandstone_cracks' : snow ? 'rock_face' : 'rock_face_03'
  const ground = assets.texture(soil)
  const cliff = assets.texture(crag)
  const other = assets.texture(
    snow ? 'snow_field_aerial' : desert ? 'dirt_aerial_02' : island ? 'aerial_rocks_02' : 'aerial_grass_rock',
  )
  const ortho = p.dem ? assets.texture(p.id) : (fields ?? ground)
  const tint = desert
    ? vec3(1.35, 0.92, 0.72)
    : island
      ? vec3(1.04, 1.1, 0.95)
      : snow
        ? vec3(0.74, 0.84, 0.78)
        : vec3(0.85, 1.13, 0.79)
  // Terrain uses the same local origin as physics. UV axes correspond to
  // the along/across-track rotation used when projecting the NAIP mosaic.
  const c = positionWorld
  const macro = vec2(c.x.mul(0.77).sub(c.z.mul(0.64)), c.x.mul(0.64).add(c.z.mul(0.77))).div(93)
  const orthoUV = vec2(c.x.div(5120).add(0.5), c.z.div(-5120).add(0.5)).clamp(0.0001, 0.9999)
  const land = wgslFn<T.Node[]>(`
    fn terrainCover(c: vec3f, n:vec3f, cam:vec3f, tint:vec3f, fine:vec3f, wide:vec3f, cover:vec3f,
      east:vec3f, top:vec3f, north:vec3f, macroRock:vec3f, cracks:vec3f, mosaic:vec3f)->vec3f{
      var axis=pow(abs(normalize(n)),vec3f(5.));
      axis/=max(.0001,axis.x+axis.y+axis.z);
      let slope=1.-normalize(n).y;
      let dist=distance(cam,c);
      let variation=sin(c.x*.027+sin(c.z*.057))*sin(c.z*.033)+.41*sin(c.z*.2+c.x*.041);
      var low=mix(fine,wide,.28+.62*smoothstep(14.,230.,dist))*(1.+variation*.12);
      low*=.9+smoothstep(-.05,.28,wide.g)*.53;
      var rock=east*axis.x+top*axis.y+north*axis.z;
      let grain=dot(macroRock,vec3f(.29,.57,.14));
      rock*=.67+1.3*grain;
      ${
        p.dem
          ? `
        let fracture = smoothstep(.068,.193,cracks.x*.69+cracks.y*.31);

        let crag=clamp(.35+fracture*.68+cracks.x*.96,.34,1.58);
        rock*=crag;
      `
          : ''
      }
      ${
        desert
          ? `let iron=smoothstep(.079,.192,cracks.y);
        let bed=c.y*.83+2.3*sin(c.x*.018+c.z*.023)+grain*1.6+cracks.y*4.5;
        let seam = sin(bed*.59+1.17*sin(bed*.13));
        let beds = .82+.19*smoothstep(-.83,.97,seam)+.055*sin(1.63*bed)+.051*sin(bed*.17);
        let patina=mix(vec3f(.56,.35,.27),vec3f(1.07,.705,.568),iron);
        rock*=patina*beds*(.99+.18*variation);
        let track=1.-smoothstep(20.,55.,max(abs(c.x),abs(c.z)-160.));
        let grains=clamp(.73+1.83*cracks.z,.69,1.34);
        low=mix(low*grains,cover*vec3f(1.22,.97,.84),.43*track);
        let gravel = smoothstep(.04,.31,slope+variation*.03);
        low*=mix(vec3f(1.),vec3f(1.15,.88,.69)*(.65+.36*crag),gravel);`
          : snow
            ? `let snowline=smoothstep(380.,680.,c.y+38.*variation);
        low=mix(low,cover*.9,snowline);
        rock=mix(rock,vec3f(dot(rock,vec3f(.39,.47,.14)))*vec3f(.92,.985,1.08),.91);
        rock=mix(rock,cover,snowline*(1.-smoothstep(.37,.9,slope))*.6);`
            : island
              ? `low=mix(low,cover,smoothstep(.3,6.,c.y)*.86);`
              : `low=mix(low,cover,.19+.23*smoothstep(-.7,1.1,variation));`
      }
      var paint=mix(low*tint,rock,smoothstep(.072,.46,slope+variation*.046));
      ${
        fields
          ? `
        let q=abs(c.xz);
        let farm=(1.-smoothstep(1520.,2390.,max(q.x,q.y)))*(1.-smoothstep(7.,70.,c.y))*
          (1.-smoothstep(.006,.061,slope));
        let grass=dot(low,vec3f(.28,.61,.11));
        let parcel=mosaic*clamp(.49+2.67*grass+.77*cover.g,.62,1.41);
        let alpine=smoothstep(.03,.26,slope)*smoothstep(26.,199.,c.y);
        paint*=mix(vec3f(.93,.97,.90),vec3f(.68,.89,.79),alpine);
        paint=mix(paint,parcel,farm*(.62+.26*smoothstep(18.,180.,dist)));
        let mown=max(abs(c.x+24.)-56.,q.y-351.);
        let stripe=sin(.952*c.x+.019*c.z)*.049+sin(.29*c.x+.012*c.z)*.03;
        paint*=1.+(1.-smoothstep(-7.,3.,mown))*(1.-smoothstep(310.,866.,dist))*stripe;
        let runway=max(q.x-11.,q.y-240.);
        let apron=max(abs(c.x-67.)-19.,q.y-130.);
        let links=max(abs(c.x-29.5)-18.5,abs(q.y-91.)-6.);
        let margin=min(min(runway,apron),links)+fine.g*.66;
        let sand=vec3f(.222,.182,.118)*(.56+2.6*fine.g);
        paint=mix(paint,sand,.85*(1.-smoothstep(.22,1.78,margin)));
      `
          : ''
      }
      ${
        p.dem
          ? `
        let shade=dot(mosaic,vec3f(.25,.65,.1));
        let clear=smoothstep(.011,.125,shade);
        let ortho=pow(max(mix(vec3f(shade),mosaic,.25+.81*clear),vec3f(.004)),vec3f(.86));
        let texel=ortho*(.75+1.42*dot(paint,vec3f(.27,.55,.18)));

        let nearGrain=dot(fine,vec3f(.26,.61,.13));
        let detailFactor=clamp(.6+1.89*nearGrain,.55,1.47);
        let orthoWeight=${snow ? '.19+.29*smoothstep(120.,450.,dist)+.40*smoothstep(450.,1100.,dist)' : '.37+.58*smoothstep(19.,178.,dist)'};
        let apron=smoothstep(16.,72.,max(abs(c.x),abs(c.z)-160.));
        ${
          desert
            ? `
          let wash = smoothstep(.042,.22,slope+variation*.035);
          let deposits = .71 + 2.04*cracks.z;
          let fill=texel*mix(vec3f(.99,.82,.72),vec3f(1.03,.70,.54),wash)*clamp(deposits,.62,1.36);
          paint=mix(paint,fill,orthoWeight*(1.-smoothstep(.20,.66,slope))*(.82-.18*wash)*apron);
          `
            : `let textured=mix(paint*.52,texel,.14+.86*clear);
        paint=mix(paint,textured,orthoWeight*(1.-smoothstep(.31,.73,slope)*.96)*apron);`
        }
        paint*=mix(detailFactor,1.,smoothstep(13.,92.,dist));
      `
          : ''
      }
      ${
        p.id === 'field'
          ? `
        // Paved village lanes follow the terrain exactly. The connector
        // joins the west apron outside the runway's marked strip.
        let q=vec2f(-c.x-101.,66.-c.z);
        let stride=vec2f(22.,26.);
        let gap=abs(q-stride*round(q/stride));
        let edge=max(abs(q.x-88.)-88.,abs(q.y-78.)-78.);
        let driveway=max(abs(gap.x-11.)-1.51,gap.y-6.6);
        let link=max(abs(q.y),abs(q.x+37.5)-37.5);
        let lanes=min(max(min(gap.x,gap.y),edge),link);
        let road=1.-smoothstep(1.94,2.48,lanes);
        let margin=1.-smoothstep(2.34,3.12,lanes);
        let lot=1.-smoothstep(-.08,.15,max(edge,driveway));
        let stripe=1.-smoothstep(.025,.104,abs(lanes-1.68));
        let pavement=mix(vec3f(.114,.107,.097),vec3f(.051,.065,.077),.67+variation*.19)*(.77+.69*fine.g);
        let lawn=1.-smoothstep(-1.,.15,edge);
        let stripes=.77+.076*sin(.94*c.x)+.12*sin(3.*floor(q.y/26.));
        paint*=mix(1.,stripes,lawn);
        paint=mix(paint,vec3f(.205,.172,.134)*(.92+.5*fine.g),max(margin,lot)*.91);
        paint=mix(paint,pavement+vec3f(.37)*stripe*(1.-smoothstep(44.,197.,dist)),road);
      `
          : ''
      }
      return paint;
    }
  `)
  const detail = p.dem ? assets.texture('rock_face_03') : undefined
  const breakup = texture(desert && detail ? detail : other, macro.mul(desert ? 1.11 : 0.69)).rg
  const distortion = breakup.sub(0.38).mul(desert ? 4.6 : 8.7)
  const off = c.add(vec3(distortion.x, distortion.y.mul(0.57), distortion.y))
  if (quality !== 'low') {
    const surface = assets.texture(soil + '-normal'),
      face = assets.texture(crag + '-normal')
    const worldNormal = detailNormal(
      normalWorldGeometry,
      texture(surface, c.xz.div(6.2)).rg.sub(0.5).mul(2),
      texture(face, off.zy.div(12)).rg.sub(0.5).mul(2),
      texture(face, off.xz.div(9.4)).rg.sub(0.5).mul(2),
      texture(face, off.xy.div(13)).rg.sub(0.5).mul(2),
      cameraPosition,
      c,
    ) as T.Node<'vec3'>
    mat.normalNode = cameraViewMatrix.transformDirection(worldNormal)
  }
  const maskUV = c.xz.div(shadeSpan).add(0.5)
  const cover = texture(coverMap, maskUV)
  const baked = texture(lightMap, maskUV).r
  const light = fields ? mix(baked, float(1), smoothstep(fadeStart, fadeEnd, c.x.abs().max(c.z.abs()))) : baked
  // Fade distant shadows in as the camera's live PCF frustum fades out.
  // Under an occluding ridge there is little direct sun to block.
  const distance = cameraPosition.sub(c).length()
  const far =
    quality === 'low' ? float(1) : quality === 'high' ? smoothstep(52, 93, distance) : smoothstep(35, 66, distance)
  const relief = p.dem
    ? mix(light, float(1), smoothstep(0.46, 0.95, normalWorldGeometry.y.oneMinus()).mul(0.56))
    : light
  const lit = cover.r.mul(relief).mul(mix(1, cover.g, far.mul(smoothstep(0.35, 0.94, light))))
  // The orthophoto carries little sidewall information. Two oblique,
  // independently scaled projections break up repeated cliff patterns.
  const joints = detail
    ? vec3(
        texture(detail, vec2(off.z.mul(0.8).add(off.x.mul(0.63)), off.y.mul(1.37).sub(c.z.mul(0.15))).div(73)).g,
        texture(
          detail,
          vec2(c.z.mul(-0.48).add(c.x.mul(0.92)), c.y.mul(0.6).add(c.x.mul(0.053)).add(c.z.mul(0.106))).div(96),
        ).g,
        breakup.y,
      )
    : vec3(0)
  const diffuse = land(
    c,
    normalWorldGeometry,
    cameraPosition,
    tint,
    texture(ground, c.xz.div(7)).rgb,
    texture(ground, macro).rgb,
    texture(other, c.xz.div(39)).rgb,
    texture(cliff, off.zy.div(37)).rgb,
    texture(cliff, off.xz.div(24)).rgb,
    texture(cliff, off.xy.div(29)).rgb,
    texture(cliff, vec2(c.x.add(c.z.mul(0.76)), c.y.mul(1.38).add(c.z.mul(0.28))).div(124)).rgb,
    joints,
    texture(ortho, orthoUV).rgb,
  ) as T.Node<'vec3'>
  if (cloudShade) {
    const sun = vec2(p.angle[0], p.angle[2]).div(p.angle[1])
    const footprint = c.xz
      .sub(sun.mul(c.y))
      .div(vec2(2 * p.half, 2 * p.depth))
      .add(0.5)
    const transmission = texture(cloudShade, footprint).r
    mat.colorNode = diffuse.mul(lit).mul(mix(vec3(0.11, 0.18, 0.26), vec3(1), transmission))
  } else mat.colorNode = diffuse.mul(lit)
  return mat
}

export class Terrain extends T.Group {
  private last = new T.Vector3(Infinity, Infinity, Infinity)
  readonly pins: TerrainPins
  private readonly near: TilePool
  private readonly far: TilePool
  constructor(
    readonly site: Site,
    readonly quality: Quality,
    assets: Resources,
    cloudShade?: T.Texture,
  ) {
    super()
    const detail = quality === 'high' ? 40 : quality === 'medium' ? 24 : 14
    const n = quality === 'high' ? 2048 : 1024
    this.pins = new TerrainPins(site)
    const canopy = assets.keep(
      'ground-occlusion',
      maskTexture(groundCover(site, n, this.pins.ground), n, T.RGFormat),
    )
    const sunlight = assets.terrainLight(site)
    const extended = site.place.id === 'meadow'
    const fields = extended ? assets.keep('farmland', farmland(n)) : undefined
    const material = () => surface(site.place, assets, canopy, sunlight, quality, fields, cloudShade)
    // At the 160→320 m boundary, match the high-detail vertex spacing
    // exactly. Distant ridgelines remain legible in the pilot's long lens.
    const outer = quality === 'high' ? detail * 2 : site.place.dem ? Math.ceil(detail * 1.67) : 0
    this.near = new TilePool(site, material(), detail, outer ? 160 : extended ? 320 : 256)
    this.far = outer ? new TilePool(site, material(), outer, extended ? 160 : 96) : this.near
    this.add(this.near)
    if (this.far !== this.near) this.add(this.far)
  }
  focus(p: T.Vector3, frustum: T.Frustum) {
    if (this.last.distanceToSquared(p) >= 169) {
      this.last.copy(p)
      quadtree(
        p,
        this.site.place.vis,
        (x, z, size) => (size >= 320 ? this.far : this.near).request(x, z, size),
        this.site.place.id === 'meadow',
      )
      this.near.resolve(this.pins, p)
      if (this.far !== this.near) this.far.resolve(this.pins, p)
      this.pins.flush()
    }
    this.near.cull(frustum)
    if (this.far !== this.near) this.far.cull(frustum)
  }
}

export function grass(site: Site, quality: Quality) {
  const rng = random(3942),
    verts: number[] = [],
    colors: number[] = []
  const c = new T.Color()
  for (let i = 0; i < (quality === 'high' ? 24000 : 8300); i++) {
    const x = (rng() - 0.5) * 196,
      z = (rng() - 0.5) * 475
    if (site.place.id === 'meadow' ? x > -70 && x < 89 && Math.abs(z) < 250 : Math.abs(x) < 26 && Math.abs(z) < 169)
      continue
    const y = site.height(x, z) - 0.045
    if (y < (site.water ?? -Infinity) || y > 300) continue
    const size = 0.115 + rng() * 0.28
    c.setHSL(0.2 + rng() * 0.046, 0.32 + rng() * 0.3, 0.2 + rng() * 0.24)
    for (let j = 0; j < 4; j++) {
      const dx = rng() * 0.25,
        dz = rng() * 0.21
      verts.push(x + dx, y, z + dz, x + dx + 0.024, y + size, z + dz + 0.047, x + dx + 0.063, y, z + dz)
      colors.push(c.r * 0.35, c.g * 0.35, c.b * 0.35, c.r, c.g, c.b, c.r * 0.35, c.g * 0.35, c.b * 0.35)
    }
  }
  const geom = new T.BufferGeometry()
  geom.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
  geom.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return new T.Mesh(geom, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }))
}
