import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import * as T from 'three/webgpu'
import {wgslFn,positionWorld,normalLocal,cameraPosition,color,texture,vec2,vec3,uniform,mix,smoothstep,atan,positionLocal} from 'three/tsl'
import type { Site } from '../world/site'
import { random } from '../sim/math'
import type { Locale } from '../world/terrain'

export type Quality='low'|'medium'|'high'
export class Resources {
  private files=new Map<string,T.Texture>()
  private loading:Promise<void>[]=[]
  sky(id:string) {
    let loaded!:()=>void
    this.loading.push(new Promise<void>(done=>{loaded=done}))
    const t=new HDRLoader().load('./sky/'+id+'.hdr',loaded,undefined,loaded)
    t.wrapS=T.RepeatWrapping
    this.files.set(id,t)
    return t
  }
  texture(id:string){
    if(!this.files.has(id)){
      let loaded!:()=>void
      this.loading.push(new Promise<void>(done=>{loaded=done}))
      const t=new T.TextureLoader().load('./textures/'+id+(['fir','pine'].includes(id)?'.webp':'.jpg'),loaded,undefined,loaded)
      t.colorSpace=T.SRGBColorSpace
      t.wrapS=t.wrapT=T.RepeatWrapping
      t.anisotropy=4
      this.files.set(id,t)
    }
    return this.files.get(id)!
  }
  add(promise:Promise<void>){this.loading.push(promise)}
  ready(){return Promise.all(this.loading)}
  dispose(){this.files.forEach(t=>t.dispose());this.files.clear()}
}

export function skyDome(p:Locale,assets:Resources) {
  const sunset=p.id==='docks',night=!!p.night,late=p.id==='canyon'
  const name=night?'qwantani_moonrise':sunset?'qwantani_sunset':late?'qwantani_late_afternoon':'kloofendal_48d_partly_cloudy'
  const atlas=assets.sky(name+'_puresky')
  const angle=(late||sunset||night?.60:.595)-Math.atan2(p.angle[2],p.angle[0])/(2*Math.PI)
  const tint=night?vec3(.047,.067,.132):sunset?vec3(.65,.30,.16):late?vec3(.79,.78,.8):vec3(1.05,1.20,1.46)
  const dir=positionLocal.normalize()
  const skyUV=vec2(atan(dir.z,dir.x).div(Math.PI*2).add(angle).fract(),dir.y.asin().div(Math.PI).add(.5))
  const mat=new T.MeshBasicNodeMaterial({side:T.BackSide,depthWrite:false,depthTest:false,fog:false})
  mat.colorNode=mix(color(p.haze),texture(atlas,skyUV).rgb.mul(tint),smoothstep(-.04,.114,dir.y))
  const sky=new T.Mesh(new T.SphereGeometry(12,32,24),mat)
  sky.frustumCulled=false
  sky.renderOrder=-999
  return sky
}

const seascape=wgslFn<T.Node[]>(`
  fn seascape(point:vec3f, eyePosition:vec3f, sun:vec3f, water:vec3f, haze:vec3f, time:f32)->vec3f{
    let dist=distance(eyePosition,point);
    let eye=normalize(eyePosition-point);
    let p=point.xz+vec2f(sin(point.z*.35),cos(point.x*.34))*.37;
    var slope=vec2f(0.0);
    var direction=vec2f(.76,.62);
    var k=.36;
    var amplitude=.105;
    var phase=time*.83;
    var h=0.0;
    for(var i=0;i<7;i++){
      let theta=dot(direction,p)*k+phase+h;
      let wave=sin(theta);
      slope+=direction*cos(theta)*amplitude;
      h+=wave*amplitude*1.43;
      direction=mat2x2f(.263,.964,-.964,.263)*direction;
      k*=1.812;
      amplitude*=.81;
      phase=phase*1.297+3.61;
    }
    let n=normalize(mix(vec3f(slope.x,1.,slope.y),vec3f(0.,1.,0.),smoothstep(155.,1300.,dist)*.9));
    let reflected=reflect(-eye,n);
    let f=pow(1.-max(dot(eye,n),0.),3.);
    let sparkle=pow(max(dot(sun,reflected),0.),164.);
    let sky=mix(haze,vec3f(.067,.276,.54),smoothstep(0.,.71,reflected.y));
    let teal=mix(water*(.54+h*.46),sky,f*.86)+sparkle*vec3f(3.25,2.7,1.8);
    return mix(teal,haze,smoothstep(300.,2600.,dist));
  }
`)
export function sea(p:Locale){
  const clock=uniform(0)
  const m=new T.MeshBasicNodeMaterial({fog:false})
  m.colorNode=seascape(positionWorld,cameraPosition,vec3(...p.angle).normalize(),color(p.id==='docks'?0x33485a:0x0ba8b3),color(p.haze),clock) as T.Node<'vec3'>
  const mesh=Object.assign(new T.Mesh(new T.PlaneGeometry(10000,10000),m),{clock})
  mesh.rotation.x=-Math.PI/2;mesh.position.y=p.water??-10
  return mesh
}

function surface(p:Locale,assets:Resources){
  const mat=new T.MeshLambertNodeMaterial()
  const desert=p.id==='canyon',island=p.id==='islands',snow=p.id==='sierra'
  const ground=assets.texture(desert?'red_sand':island?'coast_sand_01':'grass_ground')
  const cliff=assets.texture(desert?'sandstone_cracks':snow?'rock_face':'rock_face_03')
  const other=assets.texture(snow?'snow_field_aerial':desert?'dirt_aerial_02':island?'aerial_rocks_02':'aerial_grass_rock')
  const ortho=p.dem?assets.texture(p.id):ground
  const tint=desert?vec3(1.35,.92,.72):island?vec3(1.04,1.1,.95):snow?vec3(.74,.84,.78):vec3(.85,1.13,.79)
  // Terrain uses the same local origin as physics. UV axes correspond to
  // the along/across-track rotation used when projecting the NAIP mosaic.
  const c=positionWorld
  const macro=vec2(c.x.mul(.77).sub(c.z.mul(.64)),c.x.mul(.64).add(c.z.mul(.77))).div(93)
  const orthoUV=vec2(c.x.div(5120).add(.5),c.z.div(-5120).add(.5)).clamp(.0001,.9999)
  const land=wgslFn<T.Node[]>(`
    fn terrainCover(c: vec3f, n:vec3f, cam:vec3f, tint:vec3f, fine:vec3f, wide:vec3f, cover:vec3f,
      east:vec3f, top:vec3f, north:vec3f, macroRock:vec3f, mosaic:vec3f)->vec3f{
      var axis=pow(abs(normalize(n)),vec3f(5.));
      axis/=max(.0001,axis.x+axis.y+axis.z);
      let slope=1.-normalize(n).y;
      let dist=distance(cam,c);
      let variation=sin(c.x*.027+sin(c.z*.057))*sin(c.z*.033)+.41*sin(c.z*.2+c.x*.041);
      var low=mix(fine,wide,.28+.62*smoothstep(14.,230.,dist))*(1.+variation*.12);
      low*=.9+smoothstep(-.05,.28,wide.g)*.53;
      var rock=east*axis.x+top*axis.y+north*axis.z;
      rock*=.79+.7*macroRock.r;
      ${desert?`rock*=vec3f(1.23,.71,.48)*(.98+.16*sin(c.y*.58+c.x*.028+sin(c.z*.12))+.05*sin(c.y*3.2));
        low=mix(low,cover*vec3f(1.12,.87,.68),.48);`:
        snow?`let snowline=smoothstep(380.,680.,c.y+38.*variation);
        low=mix(low,cover*.9,snowline);
        rock=mix(rock,vec3f(dot(rock,vec3f(.39,.47,.14)))*vec3f(.92,.985,1.08),.91);
        rock=mix(rock,cover,snowline*(1.-smoothstep(.37,.9,slope))*.6);`:
        island?`low=mix(low,cover,smoothstep(.3,6.,c.y)*.86);`:
        `low=mix(low,cover,.19+.23*smoothstep(-.7,1.1,variation));`}
      var paint=mix(low*tint,rock,smoothstep(.072,.46,slope+variation*.046));
      ${p.dem?`
        let shade=dot(mosaic,vec3f(.25,.65,.1));
        let ortho=pow(max(mix(vec3f(shade),mosaic,1.13),vec3f(.002)),vec3f(.89));
        let textured=ortho*(.75+1.42*dot(paint,vec3f(.27,.55,.18)));
        let farMix=smoothstep(19.,178.,dist);
        let apron=smoothstep(16.,72.,max(abs(c.x),abs(c.z)-160.));
        paint=mix(paint,textured,(.37+.58*farMix)*(1.-smoothstep(.31,.73,slope)*.96)*apron);
      `:''}
      return paint;
    }
  `)
  mat.colorNode=land(c,normalLocal,cameraPosition,tint,texture(ground,c.xz.div(7)).rgb,
    texture(ground,macro).rgb,texture(other,c.xz.div(39)).rgb,
    texture(cliff,c.zy.div(27)).rgb,texture(cliff,c.xz.div(34)).rgb,texture(cliff,c.xy.div(27)).rgb,
    texture(cliff,c.xz.div(151)).rgb,texture(ortho,orthoUV).rgb) as T.Node<'vec3'>
  return mat
}

// Split the heightfield around the moving camera. The tiny downturned skirt at a
// tile edge fills the gap between different sample rates without visible cracks.
function tile(site:Site,mat:T.Material,x:number,z:number,size:number,n:number) {
  const step=size/n
  const side=n+1
  const positions:number[]=[],triangles:number[]=[]
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
    const px=x+i*step,pz=z+j*step
    positions.push(px,site.height(px,pz),pz)
    if(i<n&&j<n){
      const k=j*side+i
      triangles.push(k,k+side,k+1,k+1,k+side,k+side+1)
    }
  }
  const edge:number[]=[]
  for(let i=0;i<n;i++)edge.push(i)
  for(let i=0;i<n;i++)edge.push(n+side*i)
  for(let i=n;i>0;i--)edge.push(n*side+i)
  for(let i=n;i>0;i--)edge.push(side*i)
  const first=positions.length/3
  for(let i=0;i<edge.length;i++){
    const k=edge[i],u=first+i,v=first+(i+1)%edge.length,b=edge[(i+1)%edge.length]
    positions.push(positions[k*3],positions[k*3+1]-2.7*step,positions[k*3+2])
    triangles.push(k,b,u,u,b,v)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geo.setIndex(triangles)
  geo.computeVertexNormals()
  // Border normals are shared by neighbouring patches at the same world point.
  const normals=geo.attributes.normal
  for(let i=0;i<edge.length;i++){
    const k=edge[i],x=positions[3*k],z=positions[3*k+2],d=Math.min(1.5,step)
    const v=new T.Vector3(site.height(x-d,z)-site.height(x+d,z),2*d,site.height(x,z-d)-site.height(x,z+d)).normalize()
    normals.setXYZ(k,v.x,v.y,v.z)
    normals.setXYZ(first+i,v.x,v.y,v.z)
  }
  const mesh=new T.Mesh(geo,mat)
  mesh.receiveShadow=true
  return mesh
}
export class Terrain extends T.Group {
  private tiles=new Map<string,T.Mesh>()
  private last=new T.Vector3(1e6,1e6,1e6)
  private mat:T.Material
  constructor(readonly site:Site,readonly quality:Quality,assets:Resources){
    super()
    this.mat=surface(site.place,assets)
  }
  focus(p:T.Vector3){
    if(this.last.distanceToSquared(p)<169)return
    this.last.copy(p)
    const keep=new Set<string>()
    const detail=this.quality==='high'?40:this.quality==='medium'?24:14
    const split=(x:number,z:number,size:number)=>{
      const dx=Math.max(0,Math.abs(p.x-x-size*.5)-size*.5)
      const dz=Math.max(0,Math.abs(p.z-z-size*.5)-size*.5)
      const distance=dx*dx+dz*dz
      if(distance>this.site.place.vis**2*1.19)return
      const apron=(x<=26&&x+size>=-26&&z<=169&&z+size>=-169)
      if(size>40&&(distance<size*size*.86||(apron&&size>80))){
        const h=size*.5
        split(x,z,h);split(x+h,z,h);split(x,z+h,h);split(x+h,z+h,h)
        return
      }
      const id=x+'/'+z+'/'+size
      keep.add(id)
      if(this.tiles.has(id))return
      const mesh=tile(this.site,this.mat,x,z,size,this.site.place.dem&&size>=320?Math.ceil(detail*1.67):detail)
      this.add(mesh)
      this.tiles.set(id,mesh)
    }
    split(-2560,-2560,5120)
    for(const [key,m] of this.tiles)if(!keep.has(key)){
      this.remove(m)
      m.geometry.dispose()
      this.tiles.delete(key)
    }
  }
}

export function grass(site:Site,quality:Quality) {
  const rng=random(3942),verts:number[]=[],colors:number[]=[]
  const c=new T.Color()
  for(let i=0;i<(quality==='high'?24000:8300);i++){
    const x=(rng()-.5)*196,z=(rng()-.5)*475
    if(Math.abs(x)<26&&Math.abs(z)<169)continue
    const y=site.height(x,z)-.045
    if(y<(site.water??-Infinity)||y>300)continue
    const size=.115+rng()*.28
    c.setHSL(.2+rng()*.046,.32+rng()*.3,.20+rng()*.24)
    for(let j=0;j<4;j++){
      const dx=rng()*.25,dz=rng()*.21
      verts.push(x+dx,y,z+dz,x+dx+.024,y+size,z+dz+.047,x+dx+.063,y,z+dz)
      colors.push(c.r*.35,c.g*.35,c.b*.35,c.r,c.g,c.b,c.r*.35,c.g*.35,c.b*.35)
    }
  }
  const geom=new T.BufferGeometry()
  geom.setAttribute('position',new T.Float32BufferAttribute(verts,3))
  geom.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  return new T.Mesh(geom,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
}
