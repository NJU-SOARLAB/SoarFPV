import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Prop } from '../world/objects'
import type { Site } from '../world/site'
import { random } from '../sim/math'
import type { Quality } from './landscape'
import { disposeTree } from './studio'

type Placement={x:number;y:number;z:number;w:number;h:number;d:number;yaw:number;shade:number;distance:number}
type Part={mesh:T.InstancedMesh; normalize:T.Matrix4}
type Batch={spots:Placement[];parts:Part[];budget:number}
const turn=Math.PI/2
const byKind:Record<string,string>={
  tower:'mesh-tower',fire:'mesh-fire',van:'mesh-van',tug:'mesh-tug',utility:'mesh-utility',cabinet:'mesh-cabinet',
  forklift:'forklift',radar:'mesh-satel',beacon:'mesh-lighthouse',house:'mesh-villa',ship:'mesh-cargo',
  crane:'mesh-crane',barrier:'barrier',dolly:'dolly',barrel:'barrel',lamp:'street',extinguisher:'extinguisher'
}

export function useModel(kind:string){return kind in byKind||kind==='crate'||kind==='car'}
const local=new T.Matrix4(),normal=new T.Matrix4(),quat=new T.Quaternion()
const axis=new T.Vector3(0,1,0),v=new T.Vector3(),size=new T.Vector3()
const shade=new T.Color()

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
    if(!batch){batch={spots:[],parts:[],budget};this.batches.set(id,batch)}
    batch.spots.push({x,y,z,w,h,d,yaw,shade:variation,distance})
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
      this.addModel(id%3? 'mesh-coupe':'mesh-hatch',x,y,z,d,h,w,quarter,126,.72+.46*t)
    }else if(kind==='tree'&&this.quality!=='low'){
      const near=(this.quality==='high'?47:33)
      const model=h<8?'sapling':id%2?'fir':'pine'
      this.addModel(model,x,y,z,w,h,w,t*6.28,near,.85+t*.28,model==='sapling'?11:8)
    }else if(kind==='boulder'){
      const model=this.site.place.id==='canyon'?id%3?'sandstone':'mesh-rock':this.site.place.id==='islands'?'reef':'stone'
      this.addModel(model,x,y,z,w,h,d,t*6.28,84*level,.77+t*.39,this.quality==='high'?105:60)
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
    const result=await this.loader.loadAsync('./models/'+id+'.glb')
    const src=result.scene
    if(this.expired){disposeTree(src);return}
    src.updateMatrixWorld(true)
    const box=new T.Box3().setFromObject(src)
    const extent=box.getSize(new T.Vector3())
    const center=box.getCenter(new T.Vector3())
    normal.makeScale(1/extent.x,1/extent.y,1/extent.z).multiply(local.makeTranslation(-center.x,-box.min.y,-center.z))
    src.traverse(o=>{
      if(!(o instanceof T.Mesh))return
      const mesh=new T.InstancedMesh(o.geometry,o.material,Math.min(b.budget,b.spots.length))
      mesh.count=0;mesh.frustumCulled=false
      mesh.castShadow=this.quality!=='low'&&id!=='grass'
      mesh.receiveShadow=true
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      if(o.material instanceof T.MeshStandardMaterial){
        o.material.envMapIntensity=.68
        if(o.material.map)o.material.map.anisotropy=4
        if(o.material.transparent){o.material.alphaTest=.29;o.material.transparent=false}
        o.material.side=T.DoubleSide
      }
      b.parts.push({mesh,normalize:normal.clone().multiply(o.matrixWorld)})
      this.add(mesh)
    })
    this.last.setScalar(Infinity)
  }
  focus(pos:T.Vector3){
    if(this.last.distanceToSquared(pos)<5)return
    this.last.copy(pos)
    for(const b of this.batches.values()){
      if(!b.parts.length)continue
      const dist=(o:Placement)=>(pos.x-o.x)**2+(pos.y-o.y-o.h*.5)**2+(pos.z-o.z)**2
      const show=b.spots.filter(t=>dist(t)<t.distance*t.distance)
      if(show.length>b.budget)show.sort((a,b)=>dist(a)-dist(b))
      const n=Math.min(show.length,b.budget)
      for(const part of b.parts) {
        const m=part.mesh
        m.count=n
        for(let i=0;i<n;i++){
          const {x,y,z,w,h,d,yaw,shade:sh}=show[i]
          const transform=local.compose(v.set(x,y,z),quat.setFromAxisAngle(axis,yaw),size.set(w,h,d)).multiply(part.normalize)
          m.setMatrixAt(i,transform)
          m.setColorAt(i,shade.setScalar(sh))
        }
        m.instanceMatrix.needsUpdate=true
        if(m.instanceColor)m.instanceColor.needsUpdate=true
      }
    }
  }
  release(){this.expired=true}
}
