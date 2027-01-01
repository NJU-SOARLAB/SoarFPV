import type * as T from 'three/webgpu'
import { rtt, screenUV, wgslFn } from 'three/tsl'

// FidelityFX Super Resolution 1.0 for the simulator's opaque WebGPU output.
// Formulae from AMD FSR 1 and Three's FSR1Node (MIT, see public/NOTICE.txt).
// EASU is the only full-size intermediate. RCAS writes directly into the
// presentation pass so there is no extra fullscreen copy or RGBA16F target.
// Four taps per vector. Cache every RGB load across the luma and weight steps.
const footprint = [
  [0, -1],
  [1, -1],
  [-1, 0],
  [0, 0],
  [1, 0],
  [2, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
  [2, 1],
  [0, 2],
  [1, 2],
]
const taps = footprint
  .map(
    ([x, y], i) =>
      `let t${i}=textureLoad(src,clamp(pixel+vec2i(${x},${y}),vec2i(0),last),0).rgb;
   let l${i}=dot(t${i},vec3f(.5,1.,.5));`,
  )
  .join('\n')
function block(index: number) {
  const start = index * 4
  const pos = (axis: number) =>
    footprint
      .slice(start, start + 4)
      .map((p) => p[axis] + '.')
      .join(',')
  return `{
    let x=vec4f(${pos(0)})-f.x;
    let y=vec4f(${pos(1)})-f.y;
    let a=(x*dir.x+y*dir.y)*scale.x;
    let b=(y*dir.x-x*dir.y)*scale.y;
    let r=min(a*a+b*b,vec4f(1./lobe));
    let u=.4*r-1.;
    let v=lobe*r-1.;
    let w=(1.5625*u*u-.5625)*v*v;
    sum+=dot(w,vec4f(1.));
    colour+=t${start}*w.x+t${start + 1}*w.y+t${start + 2}*w.z+t${start + 3}*w.w;
  }`
}
export const easuShader = `
fn edgeAdaptive(src:texture_2d<f32>,uv:vec2f)->vec4f{
  let size=textureDimensions(src);
  let p=uv*vec2f(size)-.5;
  let pixel=vec2i(floor(p));
  let last=vec2i(size)-1;
  let f=fract(p);
  ${taps}
  let weight=vec4f(1.-f.x,f.x,1.-f.x,f.x)*vec4f(1.-f.y,1.-f.y,f.y,f.y);
  let center=vec4f(l3,l4,l7,l8);
  let west=vec4f(l2,l3,l6,l7);
  let east=vec4f(l4,l5,l8,l9);
  let north=vec4f(l0,l1,l3,l4);
  let south=vec4f(l7,l8,l10,l11);
  let dx=east-west;
  let dy=south-north;
  let gx=clamp(abs(dx)/max(max(abs(east-center),abs(center-west)),vec4f(.000015259)),vec4f(0.),vec4f(1.));
  let gy=clamp(abs(dy)/max(max(abs(south-center),abs(center-north)),vec4f(.000015259)),vec4f(0.),vec4f(1.));
  let gradient=vec2f(dot(dx,weight),dot(dy,weight));
  let magnitude=dot(gradient,gradient);
  let dir=select(gradient*inverseSqrt(max(magnitude,.000030518)),vec2f(1.,0.),magnitude<.000030518);
  let strength=dot(gx*gx+gy*gy,weight)*.5;
  let edge=strength*strength;
  let stretch=1./max(abs(dir.x),abs(dir.y));
  let scale=vec2f(1.+(stretch-1.)*edge,1.-.5*edge);
  let lobe=.5-.29*edge;
  var sum=0.;
  var colour=vec3f(0.);
  ${block(0)}
  ${block(1)}
  ${block(2)}
  let lower=min(min(t3,t4),min(t7,t8));
  let upper=max(max(t3,t4),max(t7,t8));
  return vec4f(clamp(colour/max(.0001,sum),lower,upper),1.);
}`

export const rcasShader = `
fn adaptiveSharpen(src:texture_2d<f32>,uv:vec2f)->vec4f{
  let size=textureDimensions(src);
  let pixel=vec2i(uv*vec2f(size));
  let end=vec2i(size)-1;
  let c=textureLoad(src,pixel,0).rgb;
  let n=textureLoad(src,max(pixel-vec2i(0,1),vec2i(0)),0).rgb;
  let s=textureLoad(src,min(pixel+vec2i(0,1),end),0).rgb;
  let w=textureLoad(src,max(pixel-vec2i(1,0),vec2i(0)),0).rgb;
  let e=textureLoad(src,min(pixel+vec2i(1,0),end),0).rgb;
  let low=min(min(n,s),min(e,w));
  let high=max(max(n,s),max(e,w));
  let limit=max(-min(c,low)/max(4.*high,vec3f(.00001)),
                (max(c,high)-1.)/max(4.-4.*low,vec3f(.00001)));
  let amount=clamp(max(limit.r,max(limit.g,limit.b)),-.1875,0.)*exp2(-.43);
  let luma=vec3f(.5,1.,.5);
  let y=dot(luma,c);
  let ring=vec4f(dot(luma,n),dot(luma,s),dot(luma,w),dot(luma,e));
  let peak=max(y,max(max(ring.x,ring.y),max(ring.z,ring.w)));
  let trough=min(y,min(min(ring.x,ring.y),min(ring.z,ring.w)));
  let noise=clamp(abs(dot(ring,vec4f(.25))-y)/max(.000015259,peak-trough),0.,1.);
  let lobe=amount*(1.-.5*noise);
  return vec4f((c+lobe*(n+s+w+e))/(1.+4.*lobe),1.);
}`

const easu = wgslFn<T.Node[]>(easuShader)
const rcas = wgslFn<T.Node[]>(rcasShader)

export function spatialUpscale(input: T.TextureNode) {
  const enlarged = rtt(easu(input, screenUV), null, null, { depthBuffer: false })
  enlarged.name = 'easuColour'
  const output = rcas(enlarged, screenUV) as T.Node<'vec4'>
  return { output, dispose: () => enlarged.dispose() }
}
