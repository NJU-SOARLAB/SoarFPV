import { godrays } from 'three/addons/tsl/display/GodraysNode.js'
import * as T from 'three/webgpu'
import { pass, vec2, vec3, vec4, screenUV, screenSize, smoothstep, mix, uniform, float, wgslFn } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import type { Flight } from '../sim/flight'
import { prefs } from '../ui/common'
import { clamp, smooth } from '../sim/math'
import { sensorPoint, type LensCamera } from './lens'
import type { FlightRenderer } from './gpu'
import type { Stage } from './scene'

// Map display rays back to the rectilinear scene, before sampling any pass.
// Fisheye is radial in physical pixels, not in the rectangular UV domain.
const warp = wgslFn<T.Node[]>(`
fn lensRay(uv:vec2f,dims:vec2f,angle:f32,analog:f32,clock:f32)->vec3f{
  let centred=uv-vec2f(.5);
  let r=length(centred*dims)*2./length(dims);
  let radius=max(r,.0001);
  let theta=max(angle,.0001);
  let k=tan(radius*theta)/(radius*tan(theta));
  let row=floor(uv.y*min(576.,dims.y));
  let jitter=analog*(sin(row*231.31+clock*19.)*.31+sin(row*.047-clock*6.)*.34);
  return vec3f(vec2f(.5)+centred*k+vec2f(jitter/dims.x,0.),r);
}`)

// Optical flow during one shutter interval, from camera-space twist. A
// distant sky has no translational flow. Cap the kernel to protect detail
// at the prop tips and the inside edges of fast rolls.
const motion = wgslFn<T.Node[]>(`
fn shutter(uv:vec2f,dims:vec2f,z:f32,projection:vec4f,spin:vec3f,speed:vec3f)->vec3f{
  let tangent=projection.xy;
  let p=vec3f((uv*2.-1.)*tangent*vec2f(1.,-1.),-1.);
  let change=-cross(spin,p)-speed*min(1.6,z*projection.z);
  let delta=(change.xy+p.xy*change.z)*vec2f(.5,-.5)/tangent;
  let d=delta*projection.w;
  let mag=length(d*dims);
  return vec3f(d*min(1.,14./max(.001,mag)),smoothstep(.5,3.,mag));
}`)

// The entrance pupil must be visible at the sun's projected location before
// any internal lens reflection can appear. All radii use sensor-height units.
const flare = wgslFn<T.Node[]>(`
fn scatter(uv:vec2f, sun:vec2f, aspect:f32, visible:f32, tint:vec3f)->vec3f{
  if(visible<.0001){return vec3f(0.);}
  let axis=(sun-.5)*vec2f(aspect,1.);
  let p=(uv-.5)*vec2f(aspect,1.);
  let off=p-axis;
  let radius=length(off);
  let a=atan2(off.y,off.x);
  let spikes=pow(abs(cos(5.*a+.21)),36.);
  let sunburst=(.22+spikes*.86)*exp(-radius*22.)+.036/(.065+10.*radius*radius);
  let streak=exp(-abs(off.y)*345.-abs(off.x)*7.)*.34;
  let halo=exp(-pow(abs(radius-.163)*91.,2.))*.045;
  let q=p+axis*.58;
  let u=abs(q);
  let iris=max(dot(u,vec2f(.8660254,.5)),u.y);
  let green=(1.-smoothstep(.046,.058,iris))*.045+.039*exp(-abs(iris-.049)*600.);
  let edge=length(p+axis*1.12);
  let violet=.049*exp(-abs(edge-.113)*196.)+.013*(1.-smoothstep(.105,.123,edge));
  let bead=.12*(1.-smoothstep(.012,.022,length(p+axis*.93)))+.065*(1.-smoothstep(.006,.011,length(p-axis*.43)));
  let veil=(green*vec3f(.2,1.,.66)+violet*vec3f(.62,.38,.95)+bead*vec3f(.66,.82,1.))*smoothstep(.025,.23,length(axis));
  return visible*(tint*(streak+halo+sunburst)+veil);
}`)

// Colour and sensor response operate in scene-linear HDR, before the
// renderer applies ACES and the display transform. The OSD is a later layer.
const develop = wgslFn<T.Node[]>(`
fn developFrame(rgb:vec3f,uv:vec2f,dim:vec2f,r:f32,analog:f32,digital:f32,clock:f32,night:f32)->vec3f{
  let lum=max(0.,dot(rgb,vec3f(.2126,.7152,.0722)));
  let weight=smoothstep(.023,.58,lum);
  let shadows=mix(vec3f(.86,.946,1.03),vec3f(.95,.99,1.065),night);
  let warm=mix(vec3f(1.045,1.004,.969),vec3f(1.016,1.,.996),night);
  let palette=mix(shadows,warm,weight);
  let contrast=mix(.86,1.065,smoothstep(.008,.36,lum));
  let radial=1.-smoothstep(.23,1.09,r)*(.112+.147*digital+.225*analog);
  var result=max(vec3f(0.),mix(vec3f(lum),rgb,1.055)*palette*contrast*radial);
  if(analog>.5){
    let pixel=floor(uv*dim);
    let index=dot(pixel,vec2f(.06711056,.00583715))+floor(clock*30.)*.271;
    let noise=fract(52.982*fract(index))-.5;
    let scan=.925+.075*sin(uv.y*min(288.,dim.y*.5)*6.2831853);
    let luma=dot(result,vec3f(.299,.587,.114));
    result=mix(vec3f(luma),result,.76)*scan+vec3f((.007+luma*.104)*noise+.003);
  }
  return max(result,vec3f(0.));
}`)

export function opticalPass(renderer: FlightRenderer, scene: Stage, camera: LensCamera) {
  const site = scene.site.place,
    high = scene.quality === 'high',
    low = scene.quality === 'low'
  const frame = pass(scene, camera)
  const source = frame.getTextureNode(),
    depth = frame.getTextureNode('depth')
  const pipeline = new T.RenderPipeline(renderer)
  const pupil = uniform(new T.Vector2(0.5, 0.5)),
    reflection = uniform(new T.Vector2(0.5, 0.5))
  const solar = uniform(0),
    bend = uniform(0),
    analog = uniform(0),
    digital = uniform(0),
    clock = uniform(0)
  const twist = uniform(new T.Vector3()),
    speed = uniform(new T.Vector3()),
    projection = uniform(new T.Vector4(1, 1, 1, 0))
  const inverse = new T.Quaternion()
  const lens = warp(screenUV, screenSize, bend, analog, clock) as T.Node<'vec3'>
  const uv = lens.xy
  const r = lens.z
  const raw = source.sample(uv)
  // Lateral chromatic aberration is sub-pixel near the optical axis. In
  // analog mode red/blue have a horizontal chroma delay as well.
  const shift = uv
    .sub(0.5)
    .mul(r.mul(r))
    .mul(digital.mul(0.00185).add(analog.mul(0.0031)))
    .add(vec2(analog.mul(1.15).div(screenSize.x), 0))
  const colour = low ? raw.rgb : vec3(source.sample(uv.add(shift)).r, raw.g, source.sample(uv.sub(shift)).b)
  let light = colour
  if (high) {
    // Compensate the bilinear interpolation of the lens in detailed regions
    // without ringing around luminaires or high-contrast silhouettes.
    const step = vec2(0.83, 0.83).div(screenSize)
    const side = vec2(step.x, step.y.negate())
    const mean = source
      .sample(uv.add(step))
      .rgb.add(source.sample(uv.sub(step)).rgb)
      .add(source.sample(uv.add(side)).rgb)
      .add(source.sample(uv.sub(side)).rgb)
      .mul(0.25)
    const detail = raw.rgb.sub(mean).clamp(-0.13, 0.13).mul(0.25)
    const clear = colour.add(detail).max(0)
    const flow = motion(uv, screenSize, depth.sample(uv).r, projection, twist, speed) as T.Node<'vec3'>
    const trail = (k: number) =>
      source.sample(uv.add(flow.xy.mul(k))).rgb.add(source.sample(uv.sub(flow.xy.mul(k))).rgb)
    const integrated = colour.mul(0.28).add(trail(0.21).mul(0.22)).add(trail(0.43).mul(0.14))
    light = mix(clear, integrated, flow.z)
  }
  const occlusion = high ? ao(depth, null as unknown as T.Node, camera) : null
  if (occlusion) {
    occlusion.radius.value = site.indoor ? 0.81 : 1.38
    occlusion.samples.value = 8
    occlusion.thickness.value = site.indoor ? 0.42 : 0.85
    occlusion.scale.value = 1.3
    const texture = occlusion.getTextureNode()
    const sample = (x: number, y: number) => texture.sample(uv.add(vec2(x, y).div(screenSize))).r
    const filtered = sample(-0.75, 0.5)
      .add(sample(0.75, -0.5))
      .add(sample(0.5, 0.75))
      .add(sample(-0.5, -0.75))
      .mul(0.25)
    light = light.mul(mix(0.34, 1, filtered))
  }
  const baseStrength = site.night ? 0.256 : site.indoor ? 0.135 : site.id === 'docks' ? 0.105 : 0.102
  const bloomPass = low
    ? null
    : bloom(source, baseStrength, site.indoor ? 0.42 : 0.57, site.night ? 0.8 : site.indoor ? 1.38 : 1.6)
  if (bloomPass) {
    bloomPass.smoothWidth.value = site.night ? 0.42 : 0.77
    if (!high) bloomPass.setResolutionScale(0.3)
    // r188 exposes the texture via getTextureNode; @types still calls it getTexture.
    const blur = (bloomPass as unknown as { getTextureNode: () => T.TextureNode }).getTextureNode()
    light = light.add(blur.sample(uv).rgb)
  }
  if (!site.indoor) {
    const visibility = (x: number, y: number) => {
      const coords = pupil.add(vec2(x, y).div(screenSize))
      const open = smoothstep(0.00000005, 0.000003, depth.sample(coords).r).oneMinus()
      const hot = source.sample(coords).rgb.dot(vec3(0.25, 0.65, 0.1))
      return open.mul(smoothstep(site.night ? 0.2 : 2, site.night ? 1.3 : 6, hot))
    }
    const mask = visibility(0, 0)
      .mul(0.32)
      .add(visibility(2, 1).add(visibility(-2, -1)).add(visibility(1, -2)).add(visibility(-1, 2)).mul(0.17))
    const tint = site.night ? vec3(0.38, 0.64, 1) : site.id === 'docks' ? vec3(1, 0.55, 0.23) : vec3(1, 0.86, 0.61)
    light = light.add(
      flare(screenUV, reflection, screenSize.x.div(screenSize.y), mask.mul(solar), tint) as T.Node<'vec3'>,
    )
  }
  const shafts = high && site.id === 'hangar' ? godrays(depth, camera, scene.sun) : null
  if (shafts) {
    shafts.resolutionScale = 0.33
    shafts.raymarchSteps.value = 26
    shafts.density.value = 0.7
    shafts.maxDensity.value = 0.105
    shafts.distanceAttenuation.value = 1.1
    const lit = shafts.getTextureNode().sample(uv).r
    light = light.add(lit.mul(vec3(0.88, 0.77, 0.61)))
  }
  const finished = develop(
    light,
    screenUV,
    screenSize,
    r,
    analog,
    digital,
    clock,
    float(site.night ? 1 : 0),
  ) as T.Node<'vec3'>
  pipeline.outputNode = vec4(finished, 1)
  const direction = new T.Vector3(...site.angle).normalize(),
    sun = new T.Vector3()
  return {
    render(ship?: Flight) {
      const fpv = prefs.camera === 'fpv' && camera.lensAngle !== undefined
      if (high) {
        const v = Math.tan((camera.fov * Math.PI) / 360)
        const time = ship && fpv ? clamp(prefs.shutter / 100) * 0.012 : 0
        projection.value.set(v * camera.aspect, v, 1 / camera.near, time)
        if (ship && time) {
          inverse.copy(camera.quaternion).invert()
          twist.value.copy(ship.dyn.omega).applyQuaternion(ship.q).applyQuaternion(inverse)
          speed.value.copy(ship.vel).applyQuaternion(inverse)
        }
      }
      bend.value = camera.lensAngle ?? 0
      analog.value = fpv && prefs.sensor === 'analog' ? 1 : 0
      digital.value = fpv && prefs.sensor === 'digital' ? 1 : 0
      clock.value = (performance.now() * 0.001) % 1024
      renderer.toneMappingExposure =
        (site.night ? 1.04 : site.indoor ? 0.97 : 0.94) * 2 ** clamp(prefs.exposure, -1.5, 1.5)
      if (bloomPass) bloomPass.strength.value = baseStrength * clamp(prefs.glow / 65, 0, 1.55)
      solar.value = 0
      if (!site.indoor) {
        sun.copy(direction).transformDirection(camera.matrixWorldInverse)
        if (sun.z < -0.01) {
          sun.applyMatrix4(camera.projectionMatrix)
          pupil.value.set(0.5 + sun.x * 0.5, 0.5 - sun.y * 0.5)
          sensorPoint(sun, camera)
          reflection.value.set(0.5 + sun.x * 0.5, 0.5 - sun.y * 0.5)
          const edge = Math.max(Math.abs(sun.x), Math.abs(sun.y))
          solar.value = (1 - smooth(0.86, 1, edge)) * (site.night ? 0.19 : 1.75) * clamp(prefs.flare / 100)
        }
      }
      pipeline.render()
    },
    dispose() {
      pipeline.dispose()
      occlusion?.dispose()
      bloomPass?.dispose()
      shafts?.dispose()
      frame.dispose()
    },
  }
}
