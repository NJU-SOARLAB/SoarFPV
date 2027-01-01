import { Vector3, Quaternion, Vector4, type PerspectiveCamera } from 'three'
import { clamp, DEG } from '../sim/math'

// Fixed sensor timebase. Changing display refresh or internal resolution
// never changes exposure. The saved value is the fraction of one turn.
export const sensorHz = 60
export function shutterSeconds(percent: number) {
  return Number.isFinite(percent) ? clamp(percent * 0.01) / sensorHz : 0
}
export function shutterReadout(percent: number) {
  const seconds = shutterSeconds(percent)
  return seconds ? Math.round(seconds * sensorHz * 360) + '° · 1/' + Math.round(1 / seconds) + ' s' : '0°'
}

// A shutter integrates the lens pose rather than the fuselage gyro. In the
// camera frame the incremental rotation is log(q_previous⁻¹ q_current).
// Translation includes the offset of a camera that rotates about the CG.
export class Exposure {
  readonly rotation = new Vector3()
  readonly travel = new Vector3()
  readonly frustum = new Vector4()
  private readonly previous = new Quaternion()
  private readonly position = new Vector3()
  private readonly delta = new Quaternion()
  private active = false
  private station = -1
  private fov = 0
  private aspect = 0
  reset() {
    this.active = false
    this.rotation.setScalar(0)
    this.travel.setScalar(0)
  }
  measure(
    camera: PerspectiveCamera,
    dt: number,
    percent: number,
    station: number,
    enabled: boolean,
    simulated = dt,
  ) {
    const { quaternion, position, fov, aspect, near, far } = camera
    const tan = Math.tan(fov * DEG * 0.5)
    this.frustum.set(tan * aspect, tan, 1 / near - 1 / far, 1 / far)
    const time = shutterSeconds(percent)
    const coherent =
      this.active &&
      enabled &&
      dt > 0 &&
      dt <= 0.125 &&
      time > 0 &&
      station === this.station &&
      this.aspect === aspect &&
      Math.abs(fov - this.fov) < 0.01
    // Above the 120 Hz physics rate some presentation ticks share a
    // rigid camera pose. Retain its last exposure until integration moves
    // again. A pause/reset (dt=0) never reuses the previous sample.
    if (
      coherent &&
      simulated === 0 &&
      this.position.equals(position) &&
      Math.abs(this.previous.dot(quaternion)) > 1 - 1e-10
    )
      return
    if (coherent) {
      const elapsed = simulated > 0 ? simulated : dt
      const change = this.delta.copy(this.previous).invert().multiply(quaternion).normalize()
      // q and -q denote the same attitude. Choose the shorter arc, including
      // rotations that cross the ±π boundary.
      const sin = Math.hypot(change.x, change.y, change.z)
      const angle = 2 * Math.atan2(sin, Math.abs(change.w))
      const scale = time / elapsed
      this.rotation
        .set(change.x, change.y, change.z)
        .multiplyScalar(sin > 1e-8 ? ((change.w < 0 ? -1 : 1) * scale * angle) / sin : 0)
      this.travel
        .subVectors(position, this.position)
        .applyQuaternion(this.delta.copy(quaternion).invert())
        .multiplyScalar(scale)
      // A respawn, an instantaneous camera tilt or a dropped tab is a cut.
      if (angle > Math.min(1.4, elapsed * 32 + 0.02) || this.travel.lengthSq() > (time * 210) ** 2) this.reset()
    } else this.reset()
    this.fov = fov
    this.aspect = aspect
    this.station = station
    this.active = enabled
    this.previous.copy(quaternion)
    this.position.copy(position)
  }
}

// Integrate in the rectilinear render target. Each ray is rotated about
// the measured axis along a second-order arc and reprojected per tap. Depth
// is reversed WebGPU depth. Translation vanishes at infinity. Depth taps
// gate incompatible parallax across a silhouette, but a pure pan or roll
// remains continuous across sky and ground.
export const exposureShader = (pairs: number, multisampled: boolean | 'r32') => `
fn cameraExposure(picture:texture_2d<f32>,linearFilter:sampler,zBuffer:${multisampled === 'r32' ? 'texture_2d<f32>' : multisampled ? 'texture_depth_multisampled_2d' : 'texture_depth_2d'},
  uv:vec2f,base:vec3f,projection:vec4f,turn:vec3f,shift:vec3f,locked:f32)->vec3f{
  if(dot(turn,turn)+dot(shift,shift)<1e-12){return base;}
  let size=vec2f(textureDimensions(picture));
  let zi=textureLoad(zBuffer,vec2i(clamp(uv*size,vec2f(0.),size-1.)),0)${multisampled === 'r32' ? '.r' : ''};
  let invZ=select(0.,zi*projection.z+projection.w,zi>0.);
  if(invZ*locked>1.){return base;}
  let tanF=projection.xy;
  let ray=vec3f((uv*2.-1.)*tanF*vec2f(1.,-1.),-1.);
  let angular=cross(turn,ray);
  let acceleration=cross(turn,angular)*.5;
  let velocity=angular+shift*invZ;
  let toUV=vec2f(.5,-.5)/tanF;
  let flow=(velocity.xy+ray.xy*velocity.z)*toUV;
  let pixels=length(flow*size);
  if(pixels<.55){return base;}
  let cap=clamp(.093*size.y,32.,104.);
  let span=min(pixels,cap);
  let extent=span/pixels;
  let offset=length((shift.xy+ray.xy*shift.z)*toUV*size);
  let count=min(${pairs}u, u32(ceil(.43*span)));
  // Stratified positive/negative pairs are centred at the current pose.
  // The spatial dither is stable on successive frames and has zero mean.
  let ix=dot(floor(uv*size),vec2f(.06711056,.00583715));
  let jitter=(fract(52.982*fract(ix))-.5)*.82;
  let spacing=extent/(2.*f32(count)+1.);
  var accum=base;
  var total=1.;
  for(var i=1u;i<=count;i++){
    let tau=(f32(i)+jitter)*spacing;
    let center=ray+acceleration*(tau*tau);
    let displacement=velocity*tau;
    let rolloff=1.-.8*tau*tau;
    for(var side=0u;side<2u;side++){
      let point=center+select(displacement,-displacement,side==1u);
      let coord=vec2f(.5)+toUV*point.xy/max(.1,-point.z);
      let loc=clamp(coord*size,vec2f(0.),size-1.);
      let z=textureLoad(zBuffer,vec2i(loc),0)${multisampled === 'r32' ? '.r' : ''};
      let other=select(0.,z*projection.z+projection.w,z>0.);
      let parallax=offset*tau*abs(other-invZ);
      var weight=rolloff*(1.-smoothstep(1.,4.,parallax));
      if(other*locked>1.||any(coord<vec2f(0.))||any(coord>vec2f(1.))){weight=0.;}
      accum+=textureSampleLevel(picture,linearFilter,coord,0.).rgb*weight;
      total+=weight;
    }
  }
  return mix(base,accum/total,smoothstep(.55,2.,pixels));
}`
