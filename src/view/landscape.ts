import {TilePool, quadtree} from './terrain-grid'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import * as T from 'three/webgpu'
import {wgslFn,positionWorld,normalWorldGeometry,cameraPosition,color,texture,vec2,vec3,uniform,mix,smoothstep,atan,positionLocal} from 'three/tsl'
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
      t.colorSpace=/-(rough|normal)$/.test(id)?T.NoColorSpace:T.SRGBColorSpace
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
  mat.colorNode=land(c,normalWorldGeometry,cameraPosition,tint,texture(ground,c.xz.div(7)).rgb,
    texture(ground,macro).rgb,texture(other,c.xz.div(39)).rgb,
    texture(cliff,c.zy.div(27)).rgb,texture(cliff,c.xz.div(34)).rgb,texture(cliff,c.xy.div(27)).rgb,
    texture(cliff,c.xz.div(151)).rgb,texture(ortho,orthoUV).rgb) as T.Node<'vec3'>
  return mat
}

export class Terrain extends T.Group {
  private last=new T.Vector3(Infinity,Infinity,Infinity)
  private readonly near:TilePool
  private readonly far:TilePool
  constructor(readonly site:Site,readonly quality:Quality,assets:Resources){
    super()
    const detail=quality==='high'?40:quality==='medium'?24:14
    this.near=new TilePool(site,surface(site.place,assets),detail,site.place.dem?160:256)
    this.far=site.place.dem?new TilePool(site,surface(site.place,assets),Math.ceil(detail*1.67),96):this.near
    this.add(this.near)
    if(this.far!==this.near)this.add(this.far)
  }
  focus(p:T.Vector3,frustum:T.Frustum){
    if(this.last.distanceToSquared(p)>=169){
      this.last.copy(p)
      quadtree(p,this.site.place.vis,(x,z,size)=>(size>=320?this.far:this.near).request(x,z,size))
      this.near.resolve()
      if(this.far!==this.near)this.far.resolve()
    }
    this.near.cull(frustum)
    if(this.far!==this.near)this.far.cull(frustum)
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
