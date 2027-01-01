import * as T from 'three/webgpu'
import { float, rtt, texture, screenUV, uniform, sampler, wgslFn } from 'three/tsl'
import { ProjectionHistory } from './reprojection'
import type { FlightRenderer } from './gpu'

// Camera-space resolve for a static environment. Store scene-linear colour
// and sqrt(reversed Z) in RGBA16F. Clip reprojected samples to the current
// neighbourhood and reject disocclusions before the lens and its shutter.
const resolveShader = (multisampled: boolean) => `
fn resolveHistory(picture:texture_2d<f32>,zBuffer:${multisampled ? 'texture_depth_multisampled_2d' : 'texture_depth_2d'},
    history:texture_2d<f32>,linearFilter:sampler,uv:vec2f,previous:mat4x4f,blend:f32,illumination:f32)->vec4f{
  let dims=vec2f(textureDimensions(picture));
  let px=vec2i(uv*dims);
  let present=textureLoad(picture,px,0).rgb*illumination;
  let z=textureLoad(zBuffer,px,0);
  let fresh=vec4f(present,sqrt(max(0.,z)));
  if(blend<.01){return fresh;}
  let p=previous*vec4f((uv-.5)*vec2f(2.,-2.),z,1.);
  let priorUV=.5+vec2f(.5,-.5)*p.xy/max(.001,p.w);
  let distancePx=length((priorUV-uv)*dims);
  if(p.w<=.001||any(priorUV<=vec2f(0.))||any(priorUV>=vec2f(1.))||distancePx>=42.){return fresh;}
  let old=textureSampleLevel(history,linearFilter,priorUV,0.);
  let destZ=p.z/p.w;
  let prior=textureLoad(history,vec2i(priorUV*dims),0).a;
  let depthError=abs(prior*prior-destZ)/max(.000002,destZ);
  // Sub-texel jitter can change which MSAA sample covers a thin twig or
  // wire. At rest depth discontinuities are not evidence of motion. Still
  // reject history that lies outside the current RGB neighbourhood.
  let stable=1.-smoothstep(.1,1.65,distancePx);
  let reliability=mix(1.-smoothstep(.032,.16,depthError),1.,stable);
  if(reliability<.001){return fresh;}
  // Express the clipping bounds in the receiver's light. Reusing its
  // scalar for the bounds avoids a second full-size HDR target. Every
  // actual colour sample still uses its own contact and horizon terms.
  var lo=present;
  var hi=present;
  var sum=vec3f(0.);
  var sq=vec3f(0.);
  for(var y=-1;y<=1;y++){
    for(var x=-1;x<=1;x++){
      let q=clamp(px+vec2i(x,y),vec2i(0),vec2i(dims)-1);
      let rgb=textureLoad(picture,q,0).rgb*illumination;
      lo=min(lo,rgb);
      hi=max(hi,rgb);
      sum+=rgb;
      sq+=rgb*rgb;
    }
  }
  let avg=sum/9.;
  let sigma=sqrt(max(vec3f(0.),sq/9.-avg*avg));
  let low=min(present,max(lo,avg-1.28*sigma));
  let high=max(present,min(hi,avg+1.28*sigma));
  let slack=(hi+.08)*.06*stable;
  let clipped=clamp(old.rgb,max(vec3f(0.),mix(low,lo,stable)-slack),mix(high,hi,stable)+slack);
  let delta=abs(old.rgb-clipped)/(.032+hi);
  let stale=smoothstep(.08,.72,max(delta.x,max(delta.y,delta.z)));
  let weight=blend*reliability*(1.-.93*stale)*(1.-smoothstep(1.,42.,distancePx));
  // Weight in compressed luminance to keep a single hot glint from
  // becoming a streak in the accumulated linear colour.
  let luminance=vec3f(.2126,.7152,.0722);
  let a=(1.-weight)/(.65+dot(present,luminance));
  let b=weight/(.65+dot(clipped,luminance));
  return vec4f((a*present+b*clipped)/(a+b),fresh.a);
}`

export function temporalResolve(
  renderer: FlightRenderer,
  camera: T.PerspectiveCamera,
  source: T.TextureNode,
  depth: T.TextureNode,
  scale: number,
  visibility?: T.Node<'float'>,
) {
  const view = new ProjectionHistory()
  const previous = uniform(view.matrix)
  const blend = uniform(0)
  const size = new T.Vector2()
  let back = new T.RenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false })
  const old = texture(back.texture)
  const resolve = wgslFn<T.Node[]>(resolveShader(renderer.sceneSamples > 1))
  const surface = rtt(
    resolve(source, depth, old, sampler(old), screenUV, previous, blend, visibility ?? float(1)),
    null,
    null,
    {
      depthBuffer: false,
      resolutionScale: scale,
    },
  )
  surface.name = 'temporalColour'
  return {
    surface,
    begin(dt: number, station: string) {
      renderer.getDrawingBufferSize(size)
      const width = Math.max(1, Math.floor(size.x * scale)),
        height = Math.max(1, Math.floor(size.y * scale))
      if (back.width !== width || back.height !== height) {
        back.setSize(width, height)
        renderer.initRenderTarget(back)
      }
      old.value = back.texture
      view.begin(camera, width, height, dt, station)
      blend.value = view.weight
    },
    end() {
      view.restore(camera)
      const current = surface.renderTarget!
      surface.renderTarget = back
      back = current
    },
    dispose() {
      surface.dispose()
      back.dispose()
    },
  }
}
