import {AssetError} from '../ui/errors'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Prop } from '../world/objects'
import type { Site } from '../world/site'
import { random } from '../sim/math'
import type { Quality } from './landscape'
import { batchPaint } from './models/palette'
import { disposeTree } from './studio'

type Placement={x:number;y:number;z:number;w:number;h:number;d:number;yaw:number;shade:number;distance:number;radius:number;range:number}
type Part={mesh:T.InstancedMesh; shadow?:T.InstancedMesh; normalize:T.Matrix4}
type Batch={spots:Placement[];parts:Part[];budget:number; nearby:Placement[]; visible:Placement[]; casting:Placement[]}
const turn=Math.PI/2
const byKind:Record<string,string>={
  tower:'mesh-tower',fire:'mesh-fire',van:'mesh-van',tug:'mesh-tug',utility:'mesh-utility',cabinet:'mesh-cabinet',
  pendant:'pendant',cart:'cart',hydrant:'hydrant',rack:'racking',hangar:'shed',forklift:'forklift',radar:'mesh-satel',beacon:'mesh-lighthouse',house:'mesh-villa',ship:'mesh-cargo',
  crane:'mesh-crane',barrier:'barrier',dolly:'dolly',barrel:'barrel',lamp:'street',extinguisher:'extinguisher'
}

export function useModel(kind:string){return kind in byKind||kind==='crate'||kind==='car'}
const local=new T.Matrix4(),normal=new T.Matrix4(),quat=new T.Quaternion()
const axis=new T.Vector3(0,1,0),v=new T.Vector3(),size=new T.Vector3()
const shade=new T.Color(),bounds=new T.Sphere()

function stream(src:T.Mesh,capacity:number,shadow=false){
  const mesh=new T.InstancedMesh(src.geometry,src.material,capacity)
  mesh.count=0
  mesh.frustumCulled=false
  mesh.castShadow=shadow
  mesh.receiveShadow=!shadow
  if(shadow)mesh.layers.set(1)
  // Allocate before shader compilation, even for a species that is only
  // encountered later in flight. Avoid pipeline changes when it first appears.
  mesh.setColorAt(0,shade.setScalar(1))
  return mesh
}

// Keep the camera and the sun's visibility lists independent. Objects outside
// the FPV frustum can still cast shadows into the frame.
function submit(batch:Batch,frustum:T.Frustum,shadow:boolean){
  const prior=shadow?batch.casting:batch.visible
  let i=0,dirty=false
  for(const item of batch.nearby){
    const {x,y,z,w,h,d,yaw,shade:sh,radius}=item
    bounds.center.set(x,y+.5*h,z)
    bounds.radius=radius
    if(!frustum.intersectsSphere(bounds))continue
    if(item!==prior[i]){
      prior[i]=item
      dirty=true
      quat.setFromAxisAngle(axis,yaw)
      v.set(x,y,z)
      size.set(w,h,d)
      shade.setScalar(sh)
      for(const part of batch.parts){
        const m=shadow?part.shadow!:part.mesh
        m.setMatrixAt(i,local.compose(v,quat,size).multiply(part.normalize))
        m.setColorAt(i,shade)
      }
    }
    ++i
  }
  if(!dirty&&i===prior.length)return
  prior.length=i
  for(const part of batch.parts){
    const m=shadow?part.shadow!:part.mesh
    m.count=i
    if(dirty){
      m.instanceMatrix.addUpdateRange(0,i*16)
      m.instanceMatrix.needsUpdate=true
      m.instanceColor!.addUpdateRange(0,i*3)
      m.instanceColor!.needsUpdate=true
    }
  }
}

// Models come in different units, origins and orientations. Compose their
// original node transforms with the world-space obstruction, preserving the
// glTF vertex quantization transform. One instanced draw per rigid material.
export class Library extends T.Group {
  private loader=new GLTFLoader()
  private batches=new Map<string,Batch>()
  private last=new T.Vector3(Infinity,Infinity,Infinity)
  readonly ready:Promise<void>
  private expired=false
  constructor(readonly site:Site,readonly quality:Quality) {
    super()
    for(const prop of site.props)this.collect(prop)
    this.extras()
    this.ready=Promise.all([...this.batches].map(([name,batch])=>this.load(name,batch))).then(()=>{})
  }
  private addModel(id:string,x:number,y:number,z:number,w:number,h:number,d:number,yaw=0,distance=230,variation=1,budget=256){
    let batch=this.batches.get(id)
    if(!batch){batch={spots:[],parts:[],budget,nearby:[],visible:[],casting:[]};this.batches.set(id,batch)}
    batch.spots.push({x,y,z,w,h,d,yaw,shade:variation,distance:distance*distance,radius:.501*Math.hypot(w,h,d),range:0})
  }
  private collect(o:Prop) {
    const {kind,x,z,w,h,d,seed:t}=o,y=o.y-o.h*.5
    const id=Math.floor(t*1000)
    const quarter=id%2?turn:-turn
    const level=this.quality==='high'?1.26:this.quality==='medium'?1:.63
    if(kind==='crate'){
      const model=['case','crate','tank','case','crate','barrel'][id%6]
      const tiers=h>1.72?2:1
      for(let floor=0;floor<tiers;floor++){
        this.addModel(model,x,y+floor*h/tiers,z,w,h/tiers,d,t*.07,87,.73+t*.48)
      }
    }else if(kind==='car'){
      const city=this.site.place.id==='metro'
      const sign=Math.sign(x-29-Math.round((x-29)/58)*58)
      this.addModel(id%3?'mesh-coupe':'mesh-hatch',x,y,z,d,h,w,city?sign*turn:quarter,city?210:126,.72+.46*t,48)
    }else if(kind==='tree'&&this.quality!=='low'){
      const near=(this.quality==='high'?47:33)
      const model=this.site.place.id==='islands'?id%2?'coastal':'coastal2':h<8?'sapling':id%2?'fir':'pine'
      this.addModel(model,x,y,z,w,h,w,t*6.28,near,.85+t*.28,model==='sapling'?11:8)
    }else if(kind==='boulder'){
      const model=this.site.place.id==='canyon'?id%3?'sandstone':'mesh-rock':this.site.place.id==='islands'?'reef':'stone'
      this.addModel(model,x,y,z,w,h,d,t*6.28,84*level,.77+t*.39,this.quality==='high'?105:60)
    }else if(kind==='factory'){
      for(let j=-2;j<=2;j++)for(let i=1;i<h/5;i++)
        this.addModel('factory-window',x-w/2-.07,y+5*i-2,z+j*d*.173,5.2,3.1,.35,-turn,420,.98,140)
    }else if(kind==='tank'){
      this.addModel('valve',x-w/2-.48,y+.45,z-1.1,.83,1.34,.72,turn,355)
    }else if(kind==='office'){
      for(let j=-1;j<=1;j++){
        this.addModel('cooler',x+j*2.21,y+h+1.67,z,2.01,1.94,1.06,0,218,1,42)
      }
    }else if(kind==='column'&&this.site.place.id==='garage'){
      this.addModel('sconce',x,y+2.8,z+d*.5+.051,.46,.36,.29,0,54,1,20)
    }else if(kind==='hangar'){
      this.addModel('shed',x,y,z,d,h,w,Math.sign(x)*turn,1800,.9+.17*t)
      for(const q of [-1,1])this.addModel('cooler',x+Math.sign(x)*3.26,1.86,z+q*(d/2+.13),1.22,1.13,.48,q<0?Math.PI:0,145)
    }else if(kind==='rack'){
      this.addModel('racking',x,y,z,d,h,w,Math.sign(x)*turn,120,.84+.28*t)
    }else if(kind==='forklift'&&x>0){
      this.addModel('lift',x,y,z,w,h,d,Math.PI,250)
    }else if(kind==='ship'||kind==='fire'||kind==='tug'||kind==='van'||kind==='forklift'||kind==='utility'){
      this.addModel(byKind[kind],x,y,z,d,h,w,quarter,kind==='ship'?2200:312)
    }else if(kind==='crane'){
      this.addModel('mesh-crane',x-14,y,z,w,h,Math.min(19,d),0,1540)
    }else if(kind==='house'){
      this.addModel('mesh-villa',x,y-.45,z,w,h*1.35,d,t<.49?.03:Math.PI,640,.77+t*.48,36)
    }else if(byKind[kind]){
      this.addModel(byKind[kind],x,y,z,w,h,d,kind==='cabinet'?Math.PI:0,h>7?1490:146)
    }
  }
  private extras(){
    const {place:p,height}=this.site
    const rng=random(37676)
    if(p.id==='hangar'){
      for(const side of [-1,1]){
        for(let j=-3;j<=3;j++)this.addModel('lamp',side*(p.half-.35),6.82,j*9.46,.56,.7,.6,side*turn,95)
      }
    }
    if(p.indoor||p.id==='metro'||p.id==='docks')return
    for(let i=0;i<3200;i++){
      const phi=rng()*6.28,distance=38+rng()**1.7*525
      const x=distance*Math.cos(phi),z=distance*Math.sin(phi)*1.6
      if(Math.abs(x)<28&&Math.abs(z)<176)continue
      const y=height(x,z)
      if(y<(p.water??-Infinity)+.48)continue
      if(y>81||Math.abs(height(x+1,z)-y)>.67){
        const w=rng()*12+4
        const id=p.id==='canyon'?'mesa':p.id==='islands'?'reef':rng()<.5?'slab':'granite'
        this.addModel(id,x,y-w*.58,z,w,w*(.48+rng()*.29),w*.74,rng()*6,175,.83+rng()*.42,23)
      }else{
        const w=.46+rng()*1.8
        if(p.id!=='canyon'&&rng()<.083)this.addModel('log',x,y-.11,z,w*2.7,w*.45,w*.51,phi,62,.97,12)
        else this.addModel('bush',x,y-.13,z,w,w*.83,w,rng()*6,85,.61+rng()*.69,63)
      }
    }
    if(this.quality!=='low')for(let i=0;i<2600;i++){
      const x=(rng()>.5?1:-1)*(8.95+rng()**2*126),z=(rng()-.5)*415
      if(x<0&&x>-24&&Math.abs(z+33)<79)continue
      const w=.12+rng()*.47
      const y=height(x,z)
      if(y>(p.water??-Infinity))this.addModel('grass',x,y-.04,z,w,w*.85,w,rng()*6,35,.74+rng()*.37,195)
    }
  }
  private async load(id:string,b:Batch){
    const result=await this.loader.loadAsync('./models/'+id+'.glb').catch(cause=>{throw new AssetError(cause)})
    const src=result.scene
    if(this.expired){disposeTree(src);return}
    if(['lift','racking','shed'].includes(id))batchPaint(src)
    src.updateMatrixWorld(true)
    const box=new T.Box3().setFromObject(src)
    const extent=box.getSize(new T.Vector3())
    const center=box.getCenter(new T.Vector3())
    normal.makeScale(1/extent.x,1/extent.y,1/extent.z).multiply(local.makeTranslation(-center.x,-box.min.y,-center.z))
    src.traverse(o=>{
      if(!(o instanceof T.Mesh))return
      const capacity=Math.min(b.budget,b.spots.length)
      const mesh=stream(o,capacity)
      const shadow=this.quality!=='low'&&id!=='grass'?stream(o,capacity,true):undefined
      if(shadow)this.add(shadow)
      if(o.material instanceof T.MeshStandardMaterial){
        if(o.material.map&&!o.geometry.hasAttribute('uv')){
          // The scan's lowest trunk segment ships without UVs. Project the
          // bark over the cylinder in local object space.
          const g=o.geometry,position=g.attributes.position
          g.computeBoundingBox()
          const bounds=g.boundingBox!,mid=bounds.getCenter(new T.Vector3())
          const uv=new T.BufferAttribute(new Float32Array(position.count*2),2)
          for(let k=0;k<position.count;k++){
            uv.setXY(k,Math.atan2(position.getZ(k)-mid.z,position.getX(k)-mid.x)/(2*Math.PI)+.5,
              (position.getY(k)-bounds.min.y)/Math.max(.001,bounds.max.y-bounds.min.y))
          }
          g.setAttribute('uv',uv)
          for(const tex of [o.material.map,o.material.normalMap,o.material.roughnessMap,o.material.metalnessMap,o.material.aoMap]){
            if(tex){tex.repeat.set(1,6);tex.offset.set(0,0)}
          }
        }
        o.material.envMapIntensity=.68
        if(o.material.map)o.material.map.anisotropy=4
        if(o.material.transparent){o.material.alphaTest=.29;o.material.transparent=false}
        o.material.side=T.DoubleSide
      }
      b.parts.push({mesh,shadow,normalize:normal.clone().multiply(o.matrixWorld)})
      this.add(mesh)
    })
    this.last.setScalar(Infinity)
  }
  focus(pos:T.Vector3,view:T.Frustum,sun?:T.Frustum){
    const moved=this.last.distanceToSquared(pos)>=5
    if(moved)this.last.copy(pos)
    for(const b of this.batches.values()){
      if(!b.parts.length)continue
      if(moved){
        const list=b.nearby
        list.length=0
        for(const spot of b.spots){
          const dx=pos.x-spot.x,dy=pos.y-spot.y-spot.h*.5,dz=pos.z-spot.z
          spot.range=dx*dx+dy*dy+dz*dz
          if(spot.range<spot.distance)list.push(spot)
        }
        if(list.length>b.budget){
          list.sort((a,b)=>a.range-b.range)
          list.length=b.budget
        }
      }
      submit(b,view,false)
      if(sun&&b.parts[0].shadow)submit(b,sun,true)
    }
  }
  release(){this.expired=true}
}
