import type { Vector3 } from 'three'
import { random } from '../sim/math'
import {relief,type Locale} from './terrain'
import { nearLine, type Gate } from './course'

export type ObjectKind = 'crate'|'container'|'column'|'car'|'rack'|'beam'|'barrier'|'factory'|'tank'|'pipe'|'crane'|'tower'|'hangar'|'windsock'|'turbine'|'house'|'tree'|'boulder'|'beacon'|'ship'|'bridge'|'pier'|'office'|'lamp'|'gantry'|'cactus'|'antenna'|'fire'|'van'|'forklift'|'tug'|'cabinet'|'radar'|'utility'|'dolly'|'barrel'|'cart'|'hydrant'|'pendant'
export type Prop = {
  kind:ObjectKind; x:number; y:number; z:number; w:number; h:number; d:number; seed:number
}
export type Solid = {x:number;y:number;z:number;w:number;h:number;d:number}

export function objects(place:Locale,height:(x:number,z:number)=>number,gates:Gate[]) {
  const props:Prop[]=[]
  const solids:Solid[]=[]
  const rng=random(812391+place.id.length)
  const add=(kind:ObjectKind,x:number,z:number,w:number,h:number,d:number,base=height(x,z),avoid=false)=>{
    if(avoid) {
      const margin=Math.hypot(w,d)*.5+1
      if(nearLine(x,z,gates,margin)) return
      // A restart is tangent to the gate, even on the inside of sharp turns.
      for(const g of gates){
        const lead=place.indoor?5.3:g.radius*2.12
        if((x-g.center.x+g.axis.x*lead)**2+(z-g.center.z+g.axis.z*lead)**2<(margin+.85*g.radius)**2)return
      }
    }
    const obj={kind,x,y:base+h/2,z,w,h,d,seed:rng()}
    props.push(obj)
    const extra:(s:Solid)=>void=s=>{solids.push(s)}
    if(kind==='tree'||kind==='cactus') extra({...obj,w:w*.56,d:d*.56})
    else if(kind==='turbine'){
      extra({...obj,w:w*.085,d:d*.085})
      extra({...obj,y:base+h,w,h:w,d:2,z:z-2})
    }else if(kind==='crane'){
      extra({...obj,w:3,d:3})
      extra({...obj,y:base+h,w,h:1.5,d:2})
    }else if(kind==='hangar'){
      // Open towards the runway, with two solid ends and a roof.
      for(const side of [-1,1])extra({...obj,d:.36,z:z+side*d*.5})
      extra({...obj,w:.36,x:x+Math.sign(x)*w*.5})
      extra({...obj,h:1.1,y:base+h-.5})
    }else if(kind==='gantry'){
      for(const side of [-1,1])extra({...obj,w:.25,x:x+side*w*.5})
      extra({...obj,h:.32,y:base+h})
    }else extra(obj)
  }

  if(place.indoor){
    if(place.id==='hangar'){
      add('forklift',4.65,16.8,1.33,2.19,3.29,0)
      add('forklift',-5.7,-25,1.33,2.19,3.29,0)
      add('cart',-11,24.6,1.61,1.38,1.1,0,true)
      add('cart',10.9,-25,1.61,1.38,1.1,0,true)
      for(const side of [-1,1])for(let i=-3;i<=3;i++)add('pendant',side*13.5,i*9,.64,1.57,.64,9.2)
      add('utility',-5.2,15,1.4,1.47,2.27,0)
      add('cabinet',-5.9,29,1.27,1.43,.74,0)
      add('dolly',4.75,25,.63,1.28,.62,0)
      for(const x of [-1,1])for(let i=0;i<5;i++){
        add('barrel',x*(4.3+i*.78),30,.61,.93,.61,0)
        add('cabinet',x*(5.32+i*1.51),-32.3,1.27,1.43,.74,0)
      }
      for(let i=-3;i<=3;i++){
        for(const side of [-1,1]){
          add('column',side*19.8,i*10,.57,12.9,.6)
          add('rack',side*18.7,i*9.5,2.3,5+rng()*2,6.1,0,true)
        }
      }
      for(const x of [-8,8])for(const z of [-12,0,12]){
        add('column',x,z,.52,10.3,.52)
      }
      for(const z of [-12,0,12])add('beam',0,z,41,1.1,.62,10.3)
      for(const [x,z,n] of [[-5,6,1],[6,6,2],[6,-14,1],[-13,-25,2],[5,25,1],[-6,-29,2],[13,12,1]]){
        for(let j=0;j<n;j++)add('container',x,z,2.48,2.58,6.06,j*2.58,true)
      }
      for(let i=0;i<153;i++){
        const x=(rng()-.5)*39,z=(rng()-.5)*66
        if(Math.abs(x)<2.5||props.some(o=>Math.abs(o.x-x)<1.1+o.w*.5&&Math.abs(o.z-z)<1.1+o.d*.5&&o.h<7))continue
        add('crate',x,z,1+rng()*.65,.9+rng()*2.1,1.22,0,true)
      }
    }else{
      for(const x of [-22,-15,-9,-3,4,10,16,23])for(let z=-36;z<40;z+=9){
        add('column',x,z,.82,4.6,.82,0,true)
        if(rng()>.28)add('car',x,z+3.5,1.85,1.51,4.35,0,true)
      }
      for(const x of [-24,24,-10,10]) for(let z=-35;z<=35;z+=5){
        if(rng()<.6)add('car',x,z,1.92,1.64,4.44,0,true)
      }
      for(let i=0;i<24;i++)add('barrier',rng()*44-22,rng()*74-37,2.4,.78,.57,0,true)
    }
    return {props,solids}
  }

  // Flight line and apron, common to the outdoor maps.
  for(const side of [-1,1]) {
    add('windsock',side*14,side*122,.24,4.6,.24)
    for(let i=0;i<3;i++)add('hangar',side*20,-70+i*35,11,6.4,23,0,true)
  }
  add('tower',-19,-116,7.6,18,7.6,0,true)
  add('fire',-13.5,73,3,3.88,8.75,0,true)
  add('van',13.8,55,2.02,2.15,4.79,0,true)
  add('tug',-11.7,-87,2,1.73,5.23,0,true)
  add('utility',11.7,101,1.5,1.72,2.75,0,true)
  add('forklift',-11.61,3,1.38,2.35,3.41,0,true)
  add('radar',-21,141,8,12,13,0,true)
  for(let i=0;i<18;i++)add('crate',-14-rng()*6,13+rng()*22,1.4,1.15+rng(),1.4,0,true)

  for(const sign of [-1,1]){
    for(const z of [-83,12,33])add('hydrant',sign*22.8,z,.42,.95,.44,0,true)
  }
  if(place.id==='docks'){
    for(let row=0;row<10;row++){
      for(let col=0;col<20;col++){
        if(rng()>.69)continue
        const x=39+row*9,z=col*14-135
        for(let j=0;j<1+rng()*4;j++)add('container',x,z,2.48,2.59,12,j*2.59,true)
      }
    }
    for(let i=0;i<8;i++){
      add('crane',-50,-279+i*75,69,43+rng()*21,45,0)
      add('tank',157+27*(i%2),-87+41*(i>>1),21,20+rng()*9,21,0,true)
      add('factory',246,-275+i*75,53,16+rng()*24,49,0,true)
    }
    for(const z of [-170,100])add('ship',-113,z,32,17,170,-4,true)
    for(let i=0;i<22;i++)add('pipe',163+i*5,-180,3,39+rng()*22,3,0,true)
  }
  if(place.id==='islands'||place.id==='docks'){
    const z=place.id==='islands'?-338:458
    for(let i=-8;i<=8;i++){
      add('pier',i*56,z,7,39,16,-9)
      add('bridge',i*56,z,56,3,15,30)
    }
    for(const x of [-168,168])for(const dz of [-8,8])add('pier',x,z+dz,6,95,4,-6)
    if(place.id==='islands'){
      for(let i=0;i<24;i++){
        const x=-381-103*(i%4),z=-590+183*(i>>2)
        add('turbine',x,z,76,84,76,Math.max(-6,height(x,z)-1))
      }
      add('beacon',-62,-145,6,29,6,Math.max(-6,height(-62,-145)))
      for(let i=0;i<6;i++)add('ship',300+rng()*550,rng()*450-215,16,10,68,-6,true)
    }
  }
  if(place.id==='metro'||place.id==='docks'){
    for(let i=-13;i<=13;i++)for(let j=-13;j<=13;j++){
      const x=i*58,z=j*61
      if(place.id==='docks' && (x<470||Math.abs(z)>700))continue
      if(Math.abs(x)<30 || rng()<.18 || (Math.abs(x)<120&&Math.abs(z)<154))continue
      add('office',x,z,19+rng()*21,22+Math.pow(rng(),1.4)*231,22+rng()*17,place.id==='docks'?-12:0,true)
    }
    if(place.id==='metro'){
      for(let i=-9;i<=9;i++){
        add('bridge',i*42,-264,42,1.6,13,13)
        add('pier',i*42,-264,3.2,13,9)
        for(const x of [-33,33])add('lamp',x,i*17,.24,7,.24)
      }
      for(const x of [125,-145])add('antenna',x,0,6,128,6)
      for(let i=-13;i<=13;i++)for(let j=-13;j<=13;j++)for(const side of [-1,1]){
        const x=i*58+29+side*3.15,z=j*61+side*rng()*16
        if(rng()<.39&&!(Math.abs(x)<32&&Math.abs(z)<174))add('car',x,z,1.79,1.47,4.23,0,true)
      }
    }
  }
  if(place.id==='field'){
    for(let j=0;j<6;j++)for(let i=0;i<8;i++){
      if(rng()>.2)add('house',-112-i*22,53-j*26,11+rng()*4,6+rng()*4,13,undefined,true)
    }
    for(let i=0;i<10;i++){
      const x=318+i*78,z=-210+Math.sin(i*.9)*80
      add('turbine',x,z,51,65,51,height(x,z)-3,true)
    }
  }
  if(place.id!=='docks'&&place.id!=='metro'){
    const desert=place.id==='canyon'
    const island=place.id==='islands'
    const attempts=desert?5800:island?16000:place.dem?22500:27100
    for(let i=0;i<attempts;i++){
      const a=rng()*Math.PI*2,r=35+Math.pow(rng(),1.27)*1830
      const x=Math.cos(a)*r,z=Math.sin(a)*r
      if(Math.abs(x)<30 && Math.abs(z)<200 || x< -95 && x> -285 && Math.abs(z)<120 && place.id==='field')continue
      // Broad patches of canopy with meadows between them. Keep the open
      // approach, runway shoulders and the margins of all gates clear.
      if(!desert&&r>105&&relief(x/192+36.1,z/192,3)<.275+rng()*.27)continue
      const h=height(x,z)
      if(h<(place.water??-Infinity)+1.4)continue
      const slope=Math.abs(height(x+2,z+1)-h)
      if(!desert&&(h>500||slope>4)&&rng()>.18)continue
      const stone=slope>1.45||h>410||rng()<(desert?.84:.12)
      const size=stone?.9+rng()**2*6.8:desert?1.65+rng()*3.3:island?3+rng()*7.3:5.6+rng()*16
      const w=stone?size*1.35:island?size*.91:size*.45
      add(stone?'boulder':desert?'cactus':'tree',x,z,w,size,w,h-(stone?size*.35:.28),true)
    }
  }
  return {props,solids}
}

// Broad phase buckets also cover long structures crossing several cells.
export class Grid {
  private buckets=new Map<number,Solid[]>()
  constructor(solids:Solid[],readonly cell:number) {
    for(const o of solids){
      for(let x=Math.floor((o.x-o.w/2)/cell);x<=Math.floor((o.x+o.w/2)/cell);x++)
        for(let z=Math.floor((o.z-o.d/2)/cell);z<=Math.floor((o.z+o.d/2)/cell);z++){
          const k=x*65536+z
          const list=this.buckets.get(k)
          if(list)list.push(o)
          else this.buckets.set(k,[o])
        }
    }
  }
  test(a:Vector3,b:Vector3,r:number) {
    for(let x=Math.floor((Math.min(a.x,b.x)-r)/this.cell);x<=Math.floor((Math.max(a.x,b.x)+r)/this.cell);x++){
      for(let z=Math.floor((Math.min(a.z,b.z)-r)/this.cell);z<=Math.floor((Math.max(a.z,b.z)+r)/this.cell);z++){
        const list=this.buckets.get(x*65536+z)
        if(list)for(const o of list)if(intersects(o,a,b,r))return true
      }
    }
    return false
  }
}

function intersects(o:Solid,a:Vector3,b:Vector3,r:number) {
  let near=0,far=1
  for(const dim of ['x','y','z'] as const){
    const extent=(dim==='x'?o.w:dim==='y'?o.h:o.d)*.5+r
    const offset=o[dim]-a[dim],delta=b[dim]-a[dim]
    if(Math.abs(delta)<1e-8){if(Math.abs(offset)>extent)return false;continue}
    const u=(offset-extent)/delta,v=(offset+extent)/delta
    near=Math.max(near,Math.min(u,v))
    far=Math.min(far,Math.max(u,v))
    if(near>far)return false
  }
  return true
}
