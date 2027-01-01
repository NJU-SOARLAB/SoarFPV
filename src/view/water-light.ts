import * as T from 'three/webgpu'
import { attribute, float, positionLocal, positionWorld, varying, vec3, wgslFn } from 'three/tsl'
import type { Locale } from '../world/terrain'
import type { moorings } from './cargo-water'

// Intersect a reflected water ray with the long bridge, repeated pier
// bays, tower legs and quay. These shapes extend outside the screen, so
// the reflection doesn't disappear when the pilot pitches the camera down.
// One surface pass. No second view of the entire world is needed.
const waterStructures = wgslFn<T.Node[]>(`
 fn waterStructures(p:vec3f, r:vec3f, sky:vec3f, axis:f32, harbor:f32)->vec3f{
   let ray=vec3f(r.x,max(.001,r.y),r.z);
   let dz=select(max(.001,ray.z),min(-.001,ray.z),ray.z<0.);
   let dt=(axis-p.z)/dz;
   let mid=p+ray*dt;
   let q=abs(mid.x-round(mid.x/56.)*56.);
   let under=p+ray*((30.-p.y)/ray.y);
   let deck=abs(under.z-axis)<7.6&&abs(under.x)<476.;
   let visible=dt>0.&&dt<2100.&&abs(mid.x)<476.;
   let edge=visible&&mid.y>29.6&&mid.y<34.;
   let mast=abs(abs(mid.x)-168.)<3.4&&mid.y<89.;
   let column=visible&&((q<3.67&&mid.y<30.)||mast);
   let longSide=p+ray*((axis-p.z-select(-8.,8.,ray.z>0.))/dz);
   let side=abs(longSide.x-round(longSide.x/56.)*56.)<3.4&&longSide.y<30.&&longSide.y>p.y&&abs(longSide.x)<465.;
   let waterline=1.-smoothstep(0.,6.,mid.y-p.y);
   let wallColor=mix(vec3f(.218,.212,.198),vec3f(.059,.072,.078),waterline);
   var reflected=select(sky,wallColor,column||side);
   reflected=select(reflected,vec3f(.213,.221,.219),edge);
   reflected=select(reflected,vec3f(.029,.041,.058),deck);
   let surface=abs(p.z-axis);
   let extent=abs(p.x-round(p.x/56.)*56.);
   let foundation=length(max(vec2f(0.),vec2f(extent-3.38,surface-7.83)));
   let shade=(1.-smoothstep(.12,6.8,foundation))*step(abs(p.x),465.);
   reflected*=1.-shade*.49;
   if(harbor>.5){
     let bank=p+ray*((-64.-p.x)/max(.0001,ray.x));
     if(p.x< -64.&&ray.x>0.&&abs(bank.z)<366.){
       if(bank.y<.1){reflected=vec3f(.082,.062,.048);}
       let bay=abs(fract((bank.z+279.)/75.+.5)-.5)*75.;
       if(bank.y>=0.&&bank.y<42.&&bank.z<279.&&bank.z> -313.&&bay<6.5){
         reflected=mix(reflected,vec3f(.56,.302,.071),.66);
       }
     }
   }
   return mix(sky,reflected,smoothstep(-.041,.058,r.y));
 }
`)

export function reflectedStructures(
  p: Locale,
  world: T.Node<'vec3'>,
  direction: T.Node<'vec3'>,
  sky: T.Node<'vec3'>,
) {
  if (p.id !== 'islands' && p.id !== 'docks') return sky
  return waterStructures(
    world,
    direction,
    sky,
    float(p.id === 'islands' ? -338 : 458),
    float(p.id === 'docks' ? 1 : 0),
  ) as T.Node<'vec3'>
}

// A small, stationary wash on the actual surface, strongest at the
// waterline. Keep the long waves in phase with the main swell field.
const waterline = wgslFn<T.Node[]>(`
 fn hullWaves(local:vec3f,gap:f32,clock:f32)->vec3f{
   if(abs(gap)>=5.5){return local;}
   let point=vec2f(local.x,-local.y);
   let swell=sin(dot(point,vec2f(.219,.141))+.17-clock*1.022);
   let chop=sin(dot(point,vec2f(-.62,.78))-clock*2.31+swell);
   let lap=cos(1.82*gap+.6*chop)*sin(clock*2.65+dot(point,vec2f(.67,.31)));
   let height=(.075*swell+.055*chop+.041*lap)*(1.-smoothstep(.4,5.5,abs(gap)));
   return vec3f(local.xy,local.z+height);
 }
`)

export function cargoWaves(clock: T.Node<'float'>) {
  return waterline(positionLocal, attribute('cargoDistance', 'float'), clock) as T.Node<'vec3'>
}

// Five rows of twelve samples from the cargo atlas, deck to roof.
// Two bits per bay keep the colours aligned without another sampler.
const tiers = ['wwrrrrbbbbrr', 'rrwwbbwwbbrb', 'rrbtwrbbrrrb', 'rrbbrbrrwrbr', 'rwbrrrbbrrbb']
  .map((row) => Array.from(row).reduce((bits, c, i) => bits | ('brwt'.indexOf(c) << (2 * i)), 0) + 'u')
  .join(',')

// Only the nearest hull reaches this shader. Clip the perturbed reflection
// and the sun direction against the side, bow rake and transom in plan.
// The same silhouette therefore occludes the sun glint below the vessel.
const vessel = wgslFn<T.Node[]>(`
 fn mooredCargo(p:vec3f,ray:vec3f,eye:vec3f,sun:vec3f,anchor:vec3f,shape:vec3f,
                gap:f32,clock:f32,chop:vec3f,sea:vec3f,base:vec3f,glare:vec3f,f:f32)->vec3f{
   let aa=min(2.,.5*fwidth(gap));
   let d=max(0.,gap);
   if(d>=shape.y*1.55){return sea;}
   let blend=1.-smoothstep(.86,1.55,d/shape.y);
   let uv=vec2f((p.z-anchor.y)*anchor.z,p.x-anchor.x)/shape.xy+vec2f(.5,0.);
   let direct=cargoRay(uv,sun,anchor.z,shape);
   let still=vec3f(-eye.x,eye.y,-eye.z);
   let scatter=vec3f(chop.x,chop.z,chop.y)*.13*smoothstep(.2,6.,d);
   let mirror=mix(ray,still,.32)+scatter;
   let surface=cargoRay(uv,mirror,anchor.z,shape);
   let shade=direct.w*blend;
   let facing=surface.w*blend;
   let near=exp2(-.42*d);
   var color=max(vec3f(0.),sea-glare*max(shade,facing)*.986)*(1.-.22*shade);

   // Deck, painted steel, the individual container bays and the white
   // aft deckhouse break up into short streaks on the moving normals.
   let u=surface.x;
   let h=surface.z;
   let rows=array<u32,5>(${tiers});
   let bay=u32(clamp((u-.18)*17.65,0.,11.));
   let tier=u32(clamp((h-.19)*16.,0.,4.));
   let tint=(rows[tier]>>(bay*2u))&3u;
   var paint=select(vec3f(.033,.054,.093),vec3f(.29,.057,.029),tint==1u);
   paint=select(paint,vec3f(.47,.46,.4),tint==2u);
   paint=select(paint,vec3f(.039,.105,.107),tint==3u);
   let bridge=mix(vec3f(.19,.21,.22),vec3f(.61,.63,.62),smoothstep(.11,.3,fract(h*16.)));
   let cabin=select(paint,bridge,u>.854||u<.187);
   let hull=mix(vec3f(.009,.019,.034),vec3f(.022,.043,.083),smoothstep(.0,.13,h));
   let image=mix(hull,cabin,smoothstep(.135,.198,h));
   let light=mix(vec3f(.85,.93,1.),vec3f(1.,.65,.39),step(.5,sun.x));
   let reflection=mix(base*.68,image*light,max(f,.13));
   color=mix(color,reflection,facing*mix(.92,.66,smoothstep(.02,.74,d/shape.y)));
   color*=1.-.49*near;
   if(d>=6.){return color;}

   // A moored hull makes a broken meniscus and a few short ripples,
   // not a downstream trail. Fade individual rings below pixel size.
   let flecks=dot(chop,vec3f(1.24,1.68,3.9));
   let lap=sin(.73*p.z-.59*p.x+clock*1.13+flecks);
   let crest=smoothstep(-.18,.48,flecks+.38*lap);
   let phase=5.1*d+1.8*lap+2.1*flecks;
   let ring=max(0.,cos(phase)*sin(2.41*clock+.47*p.z+.35*p.x+flecks));
   let fine=1.-smoothstep(.12,.69,aa);
   let ripple=ring*ring*ring*fine*exp2(-1.16*d)*(1.-smoothstep(4.,6.,d));
   let width=.43+.21*crest+.12*lap;
   let line=1.-smoothstep(.03,width+aa,max(0.,d+.13*flecks));
   let foam=(line*(.059+.59*crest*crest)+.14*ripple)*(.34+.66*fine);
   return mix(color,vec3f(.79,.88,.85)*mix(light,vec3f(1.),.57)*(1.-.25*shade),foam);
 }

 fn cargoRay(uv:vec2f,dir:vec3f,stern:f32,shape:vec3f)->vec4f{
   let rate=vec2f(dir.z*stern,dir.x)/shape.xy;
   let planes=vec4f(uv,uv.y-1.74*uv.x,uv.y+1.74*uv.x);
   let delta=vec4f(rate,rate.y-1.74*rate.x,rate.y+1.74*rate.x);
   let slope=select(max(vec4f(.000001),delta),min(vec4f(-.000001),delta),delta<vec4f(0.));
   let a=(vec4f(.03,-.474,-2.13,.074)-planes)/slope;
   let b=(vec4f(1.,.474,-.074,2.13)-planes)/slope;
   let enter=min(a,b);
   let exit=max(a,b);
   let t=max(0.,max(max(enter.x,enter.y),max(enter.z,enter.w)));
   let end=min(min(exit.x,exit.y),min(exit.z,exit.w));
   let hit=uv+rate*t;
   let h=t*max(.003,dir.y)/shape.z;
   let stack=select(.46,.565,hit.x>.854);
   let roof=select(stack,.24,hit.x<.187);
   let mask=smoothstep(-.13,.21,end-t)*smoothstep(-.084,.056,dir.y);
   return vec4f(hit,h,mask*(1.-smoothstep(roof-.055,roof+.047,h)));
 }
`)

export function cargoLight(
  ships: NonNullable<ReturnType<typeof moorings>>,
  p: Locale,
  clock: T.Node<'float'>,
  ray: T.Node<'vec3'>,
  eye: T.Node<'vec3'>,
  chop: T.Node<'vec3'>,
  sea: T.Node<'vec3'>,
  base: T.Node<'vec3'>,
  glare: T.Node<'vec3'>,
  fresnel: T.Node<'float'>,
) {
  const anchor = varying(attribute('cargoAnchor', 'vec3')).setInterpolation(
    T.InterpolationSamplingType.FLAT,
    T.InterpolationSamplingMode.EITHER,
  )
  return vessel(
    positionWorld,
    ray,
    eye,
    vec3(...p.angle).normalize(),
    anchor,
    vec3(ships.length, ships.beam, ships.height),
    attribute('cargoDistance', 'float'),
    clock,
    chop,
    sea,
    base,
    glare,
    fresnel,
  ) as T.Node<'vec3'>
}
