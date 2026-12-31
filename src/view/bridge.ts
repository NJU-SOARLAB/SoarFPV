import type {Prop} from '../world/objects'
import type {Scenery} from './props'

// Repeated elements get assembled by the same geometry/material batches as
// the rest of the site, including the undersides seen on a racing pass.
export function bridgeDetails(s:Scenery,p:Prop){
  const {x,y,z,w,h,d,kind}=p
  const base=y-h*.5,top=base+h
  const b=s.block.bind(s),beam=s.beam.bind(s)
  const sea=s.site.water
  const beamPaint='#465665',edge='#a8b5b7',rust='#986c4b'
  if(kind==='bridge'){
    for(const side of [-1,1]){
      const pz=z+side*d*.43
      b(beamPaint,x,base-.27,pz,w,1.15,.23)
      b('#77818b',x,base-.88,pz,w,.15,.91)
      b(edge,x,base+.24,pz+side*.56,w,.086,.067)
      b(rust,x,base+.06,pz+side*.56,w,.065,.067)
      for(let j=0;j<14;j++){
        const a=x+w*((j+.5)/14-.5)
        b('#60747d',a,base-.29,pz+.14*side,.097,.96,.37)
        if(j%2===0)b('#222e3b',a,top+.32,pz+side*d*.069,.71,.23,.043)
      }
    }
    for(let j=0;j<7;j++){
      const a=x+w*((j+.5)/7-.5)
      b(beamPaint,a,base-.23,z,.31,.98,d*.85)
      for(const side of [-1,1])beam('#869797',[a,base-.6,z+side*d*.412],[a+w/7,base-.6,z],.096)
    }
    b('#45515e',x-w*.49,top+.017,z,.16,.035,d*.96)
    if(Math.abs(x)===168){
      for(const side of [-1,1]){
        b('#2a3946',x,top+5.54,z+side*d*.5, .33,11.06,.34)
        b('#475867',x,top+10.8,z+side*5.88,.43,.36,4.18)
        b('#2a4d59',x,top+9.23,z+side*4.43,.3,2.87,6.6)
        s.signs.put(side<0?25:28,x+.161,top+9.23,z+side*4.43,6.45,2.58,Math.PI/2)
        s.signs.put(side<0?28:25,x-.161,top+9.23,z+side*4.43,6.45,2.58,-Math.PI/2)
      }
    }
    return
  }
  if(sea===undefined)return
  if(h>60){
    // Painted caps, stay anchor plates and railings on the cross beams.
    for(const side of [-1,1]){
      b('#6e726e',x+side*(w*.5+.02),top-3.52,z,.36,7.15,1.76)
      for(let j=0;j<8;j++){
        const a=top-j*.65
        b('#26333d',x+side*(w*.5+.17),a,z,.47,.39,.81)
        beam('#c0bdac',[x+side*(w*.5+.31),a,z],[x+side*(w*.5+1.3),a-.5,z],.52,'lit',true)
      }
    }
    return
  }
  for(const side of [-1,1]){
    b('#27323b',x+side*1.38,top+.037,z,1.14,.29,d*.67)
    b('#828d8d',x+side*w*.54,top-1.16,z,.5,1.05,d*1.11)
    // Wet line, algae, rubber fender and a yellow cap with dark chevrons.
    b('#34504c',x,sea+.43,z+side*d*.538,w*1.22,1.44,.44)
    b('#30404a',x,sea+1.16,z+side*d*.57,w*1.1,.47,.35)
    b('#efb237',x,sea+1.55,z+side*d*.54,w*1.13,.34,.39)
    b('#242d31',x+side*w*.574,sea+.65,z,.43,1.98,d*1.07)
    b('#c1a65d',x+side*w*.589,sea+1.57,z,.43,.206,d*1.09)
    for(let j=-3;j<=3;j++){
      b('#20292b',x+j*.93,sea+1.54,z+side*(d*.54+.208),.49,.342,.042)
      b('#152630',x+j*.94,sea+.36,z+side*(d*.54+.28),.185,1.08,.31)
    }
    const lane=side*Math.PI*.5
    b('#40545e',x+side*(w*.504),sea+5.13,z,.29,4.65,3.1)
    b((Math.round(x/56)%2===0)===(side>0)?'#ff4631':'#48d7b0',x+side*(w*.537),sea+6.53,z,.26,1.22,1.4,'shine')
    s.signs.put(8+Math.abs(Math.round(x/56))%8,x+side*w*.536,sea+4.45,z,2.46,.71,lane)
  }
  const px=x+2.13,pz=z+d*.534
  for(const a of [-1,1])b(edge,px+a*.337,sea+13.51,pz,.072,24,.09)
  for(let j=0;j<49;j++)b(edge,px,sea+1.74+j*.49,pz,.71,.048,.09)
  b('#707f86',px,sea+25.71,pz,.98,.23,1.46)
}
