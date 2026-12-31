import * as T from 'three/webgpu'
import {texture} from 'three/tsl'
import { useModel } from './library'
import type { Prop } from '../world/objects'
import type { Site } from '../world/site'
import type { Vec } from '../sim/arena'
import type { Quality, Resources } from './landscape'

type Shape='box'|'cylinder'|'stone'|'shadow'|'trunk'|'crown'
type Instance = {transform:T.Matrix4;color:T.Color}
const yUp=new T.Vector3(0,1,0)
const none=new T.Quaternion()
const unit=new T.Vector3()
const size=new T.Vector3()
const turn=new T.Quaternion()
function crown(){
  const verts:number[]=[],uv:number[]=[],idx:number[]=[],normals:number[]=[]
  for(let i=0;i<4;i++){
    const a=i*Math.PI/4,c=Math.cos(a),s=Math.sin(a)
    const k=i*4
    verts.push(-.5*c,-.5,-.5*s,.5*c,-.5,.5*s,.52*c,.5,.52*s,-.52*c,.5,-.52*s)
    for(let j=0;j<4;j++)normals.push(c*(j===1||j===2?.41:-.41),.91,s*(j===1||j===2?.41:-.41))
    uv.push(0,0,1,0,1,1,0,1)
    idx.push(k,k+1,k+2,k,k+2,k+3)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(verts,3))
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx)
  return g
}

function shadow(){
  const c=document.createElement('canvas')
  c.width=c.height=64
  const ctx=c.getContext('2d')!,g=ctx.createRadialGradient(32,32,0,32,32,32)
  g.addColorStop(0,'#0009');g.addColorStop(.51,'#0005');g.addColorStop(1,'#0000')
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64)
  return new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1})
}

// Grouping by material, geometry and district keeps the number of draws bounded
// while allowing Three to cull entire neighbourhoods of forest behind the pilot.
export class Scenery extends T.Group {
  private batches=new Map<string,Instance[]>()
  private materials=new Map<string,T.Material>()
  private geometries:Record<Shape,T.BufferGeometry>={
    box:new T.BoxGeometry(),cylinder:new T.CylinderGeometry(.5,.5,1,12),
    stone:new T.DodecahedronGeometry(.52,0),
    trunk:new T.CylinderGeometry(.18,.55,1,5),crown:crown(),
    shadow:new T.PlaneGeometry(1,1).rotateX(-Math.PI*.5),
  }
  private rotating:T.Group[]=[]
  private sector=''
  constructor(readonly site:Site, readonly quality:Quality,readonly resources:Resources){
    super()
    if(!site.indoor&&site.place.id!=='metro'&&site.place.id!=='docks'){
      for(const k of ['fir','pine']){
        const map=resources.texture(k)
        map.anisotropy=4
        this.materials.set(k,new T.MeshBasicMaterial({map,side:T.DoubleSide,alphaTest:.28,alphaToCoverage:true}))
      }
    }
    this.materials.set('lit',new T.MeshLambertMaterial())
    this.materials.set('shine',new T.MeshBasicMaterial({toneMapped:false}))
    this.materials.set('shadow',shadow())
    for(const prop of site.props)this.addProp(prop)
  }
  private instance(shape:Shape,c:string,x:number,y:number,z:number,w:number,h:number,d:number,texture='lit',q=none){
    const key=shape+':'+texture+':'+this.sector
    let list=this.batches.get(key)
    if(!list){list=[];this.batches.set(key,list)}
    list.push({transform:new T.Matrix4().compose(unit.set(x,y,z),q,size.set(w,h,d)),color:new T.Color(c)})
  }
  block(c:string,x:number,y:number,z:number,w:number,h:number,d:number,tex='lit',yaw=0) {
    this.instance('box',c,x,y,z,w,h,d,tex,yaw?turn.setFromAxisAngle(yUp,yaw):none)
  }
  beam(c:string,start:Vec,end:Vec,w:number,tex='lit',round=false){
    const a=new T.Vector3(...start),b=new T.Vector3(...end),length=a.distanceTo(b)
    const mid=a.clone().lerp(b,.5)
    this.instance(round?'cylinder':'box',c,mid.x,mid.y,mid.z,w,length,w,tex,turn.setFromUnitVectors(yUp,b.sub(a).normalize()))
  }
  round(c:string,x:number,y:number,z:number,w:number,h:number,tex='lit'){
    this.instance('cylinder',c,x,y,z,w,h,w,tex)
  }
  finish(){
    this.sector=''
    for(const [key,items] of this.batches){
      const [shape,tex]=key.split(':')
      const s=shape as Shape
      let material=this.materials.get(tex)
      if(!material){
        const map=this.resources.texture(tex)
        const mat=new T.MeshLambertNodeMaterial()
        mat.colorNode=texture(map).rgb.mul(.82).add(.38)
        material=mat
        this.materials.set(tex,material)
      }
      const mesh=new T.InstancedMesh(this.geometries[s],material,items.length)
      items.forEach(({transform,color},i)=>{mesh.setMatrixAt(i,transform);mesh.setColorAt(i,color)})
      mesh.receiveShadow=tex!=='shadow'&&tex!=='shine'
      mesh.castShadow=mesh.receiveShadow&&this.quality!=='low'
      mesh.computeBoundingSphere()
      this.add(mesh)
    }
    this.batches.clear()
  }
  tick(dt:number){for(const r of this.rotating)r.rotation.z+=dt*.74}
  private addProp(o:Prop) {
    const site=this.site,p=site.place
    const {x,y,z,w,h,d,seed:t,kind}=o,base=y-h*.5,top=base+h
    const night=p.night,garage=p.id==='garage'
    const id=Math.floor(t*1000)
    const pick=(...s:string[])=>s[id%s.length]
    this.sector=(kind==='tree'||kind==='boulder'||kind==='cactus')?Math.floor(x/520)+','+Math.floor(z/520):''
    const block=this.block.bind(this),bar=this.beam.bind(this),round=this.round.bind(this)
    const steel='#657684',black='#243142',yellow='#ffad1c',light='#ecf1eb'
    const metal='corrugated_iron_02'
    if(kind==='tree'){
      this.instance('trunk','#604737',x,base+h*.28,z,.112*w,.56*h,.112*w)
      const species=id%2?'fir':'pine'
      this.instance('crown',pick('#f3ffed','#d9ebda','#d5e4de','#a6c6bd'),x,y,z,h*.5,h,h*.5,species,turn.setFromAxisAngle(yUp,t*6))
      if(Math.abs(x)+Math.abs(z)<840)this.instance('shadow','#ffffff',x,base+.32,z,w*1.55,1,w*1.55,'shadow')
      this.sector=''
      return
    }
    if(kind==='boulder'){
      const c=p.id==='canyon'?pick('#884229','#b66138','#c07648','#99543b'):pick('#a49c8a','#776f60','#a5a397','#858471')
      this.instance('stone',c,x,y-h*.19,z,w*.73,h*.75,d*.75,'lit',turn.setFromEuler(new T.Euler(t,t*11,t*2)))
      this.sector=''
      return
    }
    if(kind==='cactus'){
      const color=pick('#657743','#878a4e','#85914b')
      round(color,x,y,z,w*.25,h)
      for(const s of [-1,1]){
        const y1=y+s*.17*h
        block(color,x+s*.16*w,y1,z,.34*w,.18*w,.18*w)
        round(color,x+s*.32*w,y1+h*.12,z,w*.16,h*.29)
      }
      this.sector=''
      return
    }
    if(kind!=='bridge'&&kind!=='beam'&&base>=-.1&&h<110&&w>.4)this.instance('shadow','#ffffff',x,base+.018,z,w*1.73,1,d*1.69,'shadow')
    if(useModel(kind))return
    switch(kind){
      case 'column':
        block(garage?'#627183':'#374353',x,y,z,w,h,d,'concrete_wall_004')
        for(const s of [-1,1])block(garage?'#688aaf':steel,x,y,z+s*d*.48,w*1.28,h,.085)
        block(garage?(z<0?'#ff4087':'#00e4ed'):yellow,x,base+1.32,z,w+.26,.48,d+.13,garage?'shine':'lit')
        for(let i=0;i<4;i++)block(i%2===0?black:yellow,x,base+.13+.24*i,z,w+.24,.24,d+.15)
        break
      case 'beam':
        block(yellow,x,y,z,w,h,d)
        for(const s of [-1,1])block(black,x,y+s*h*.41,z,w,.095,d+.12)
        block('#fff5d8',x,base-.04,z,w*.67,.075,.18,'shine')
        break
      case 'container': {
        const c=pick('#933c28','#22728c','#a84428','#2c709b','#689392','#dc7d34','#369691','#28435e')
        block(c,x,y,z,w,h,d,metal)
        for(const s of [-1,1]){
          block(steel,x,base+.1,z+s*d*.49,w,.14,.12)
          block('#ccc9b9',x,y,z+s*d*.502,w*.015,h*.9,.034)
          block('#504947',x,y+s*h*.46,z,w+.01,.09,d+.06)
          for(let j=0;j<12;j++)block(c,x+s*w*.5,y,z+d*(j/12-.46),.045,h*.88,.066)
          for(const a of [-1,1])block('#bcbfbd',x+s*w*.28,y,z+a*(d*.5+.05),.047,h*.86,.057)
        }
        break
      }
      case 'rack':
        for(const a of [-1,1])for(const b of [-1,1])block('#28689a',x+a*w*.47,y,z+b*d*.49,.135,h,.135)
        for(let i=0;i<4;i++){
          const y1=base+h*i/4
          block('#ee722f',x,y1+.07,z,w,.14,d)
          for(let j=0;j<4;j++)block((id+i+j)%3?'#ba986d':'#807455',x,y1+.18+h*.076,z+d*(j/4-.38),w*.84,h*.15,d*.207)
        }
        break
      case 'hangar': {
        const s=Math.sign(x)
        for(const v of [-1,1])block('#d8d8d2',x,y,z+v*d*.5,w,h,.26,metal)
        block('#bdc6c8',x+s*w*.5,y,z,.32,h,d,metal)
        block('#81939c',x,top-.36,z,w+.7,.78,d+.7,metal)
        block('#c2642f',x-s*w*.51,top-.87,z,.22,.52,d)
        for(let j=-1;j<=1;j++)block('#fffcbb',x,top-.83,z+j*d*.29,w*.69,.12,.28,'shine')
        for(const v of [-1,1]){
          block('#566c78',x,top-1.71,z+v*(d*.5+.15),w*.88,.73,.11)
          block('#c36639',x,base+.63,z+v*(d*.5+.15),w,1.24,.1)
        }
        break
      }
      case 'windsock':
        round(light,x,y,z,.088,h)
        for(let i=0;i<6;i++)bar(i%2?'#e2421b':light,[x+i*.36,top-i*.067,z],[x+(i+1)*.36,top-(i+1)*.067,z],.48-i*.052,'lit',true)
        break
      case 'turbine':{
        this.instance('trunk','#dddeda',x,y,z,5,h,5)
        block('#ececec',x,top,z,3,3,7)
        const pivot=new T.Group()
        pivot.position.set(x,top,z-3.7)
        pivot.rotation.z=t*5
        for(let i=0;i<3;i++){
          const root=new T.Group()
          root.rotation.z=i*Math.PI*2/3
          const blade=new T.Mesh(new T.CylinderGeometry(.31,1.07,w*.48,5),new T.MeshLambertMaterial({color:0xe5ecf2}))
          blade.position.y=w*.24
          root.add(blade);pivot.add(root)
        }
        this.rotating.push(pivot);this.add(pivot)
        break
      }
      case 'pier':
        block('#b8b4ad',x,y,z,w,h,d,'concrete_wall_004')
        break
      case 'bridge':
        block('#586271',x,y,z,w,h,d)
        for(const s of [-1,1])block('#d9d6d0',x,top+.36,z+s*d*.49,w,.8,.21)
        for(let j=-2;j<=2;j++)block('#ead6a2',x+j*w*.2,top+.03,z,w*.12,.04,.22)
        break
      case 'office':{
        const c=night?pick('#324262','#35485d','#42586e','#567083'):pick('#846a62','#615560','#967061')
        block(c,x,y,z,w,h,d)
        block('#202934',x,top+.79,z,w*.62,1.6,d*.65)
        for(const v of [-1,1]){
          if(night&&t>.62)block(pick('#3d83ff','#eba630','#ed4f8c'),x+v*w*.5,y,z,.3,h,.5,'shine')
          for(let j=1;j<h/5.5;j++){
            if((id+j)%6<2)continue
            const c1=night?['#8ec6ee','#30435f','#eac084','#6d96ac'][(id+j)%4]:'#cca087'
            block(c1,x,base+j*5.4,z+v*d*.502,w*.83,1.55,.21,'shine')
            block(c1,x+v*w*.502,base+j*5.4,z,.21,1.55,d*.84,'shine')
          }
        }
        break
      }
      case 'tank':
      case 'pipe':
        round('#bac4c7',x,y,z,w,h)
        for(let j=1;j<5;j++)round(kind==='tank'?steel:'#b45943',x,base+j*h/5,z,w+.24,h*.054)
        round('#cbd4db',x,top,z,w+.3,.6)
        break
      case 'factory':
        block('#aba09a',x,y,z,w,h,d,metal)
        block('#6a7177',x,top,z,w+2,2,d+2)
        break
      case 'antenna':
        round(steel,x,y,z,w*.6,h)
        round('#ff2356',x,top,z,2,.54,'shine')
        break
    }
  }
}
