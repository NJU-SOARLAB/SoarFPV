import * as T from 'three/webgpu'
import { float, wgslFn } from 'three/tsl'
import type { Locale } from '../world/terrain'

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
