import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Vec } from '../../sim/arena'
import { clamp, mix } from '../../sim/math'

export type Mat = T.MeshStandardMaterial
export const paint=(color:T.ColorRepresentation,metalness=.12,roughness=.38)=>new T.MeshStandardMaterial({color,metalness,roughness,side:T.DoubleSide})
export function lamp(color:T.ColorRepresentation){
  const m=paint(color)
  m.emissive.set(color);m.emissiveIntensity=2.8
  return m
}
export function materials(accent:string){
  const carbon=paint(0x414653,.44,.38)
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=64
  const ctx=canvas.getContext('2d')!
  for(let x=0;x<8;x++)for(let y=0;y<8;y++){
    const dir=(x+y)%4<2
    const g=ctx.createLinearGradient(x*8,y*8,(x+Number(dir))*8,(y+Number(!dir))*8)
    g.addColorStop(0,'#45454a');g.addColorStop(.6,dir?'#dedee8':'#9999a0');g.addColorStop(1,'#727279')
    ctx.fillStyle=g
    ctx.fillRect(x*8,y*8,8,8)
  }
  carbon.map=new T.CanvasTexture(canvas)
  carbon.map.wrapS=carbon.map.wrapT=T.RepeatWrapping
  carbon.map.repeat.set(4,4)
  carbon.map.anisotropy=8
  return {
    carbon, accent:paint(accent,.14,.32), white:paint(0xf1f5f8,.13,.29), dark:paint(0x141922,.31,.36),
    steel:paint(0xb0b9c3,.8,.2),gold:paint(0xef9a41,.74,.29), rubber:paint(0x161820,.04,.81),
    canopy:paint(0x1a3954,.62,.143),red:paint(0xd93117), blue:paint(0x0069e2), glass:paint(0x074072,.64,.07),
    led:lamp(0x60fbe4),port:lamp(0xff1717),starboard:lamp(0x00ff78),
  }
}
export type Palette=ReturnType<typeof materials>

export const group=(parent:T.Object3D,x=0,y=0,z=0)=>{
  const g=new T.Group()
  g.position.set(x,y,z)
  parent.add(g)
  return g
}
export function part(parent:T.Object3D,geometry:T.BufferGeometry,m:T.Material,x=0,y=0,z=0) {
  const mesh=new T.Mesh(geometry,m)
  mesh.position.set(x,y,z)
  mesh.castShadow=mesh.receiveShadow=true
  parent.add(mesh)
  return mesh
}
export function box(g:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number,r=0){
  return part(g,r?new RoundedBoxGeometry(w,h,d,1,r):new T.BoxGeometry(w,h,d),m,x,y,z)
}
export function cylinder(g:T.Object3D,m:T.Material,x:number,y:number,z:number,r:number,h:number,axis:'x'|'y'|'z'='y',top=r,n=20){
  const obj=part(g,new T.CylinderGeometry(top,r,h,n),m,x,y,z)
  if(axis==='x')obj.rotation.z=-Math.PI/2
  if(axis==='z')obj.rotation.x=Math.PI/2
  return obj
}
const up=new T.Vector3(0,1,0)
export function rod(g:T.Object3D,m:T.Material,start:Vec,end:Vec,r:number,n=10){
  const a=new T.Vector3(...start),b=new T.Vector3(...end)
  const obj=cylinder(g,m,0,0,0,r,a.distanceTo(b),'y',r,n)
  obj.position.lerpVectors(a,b,.5)
  obj.quaternion.setFromUnitVectors(up,b.sub(a).normalize())
  return obj
}
export function ring(g:T.Object3D,m:T.Material,x:number,y:number,z:number,r:number,s:number,axis:'x'|'y'|'z'='y'){
  const obj=part(g,new T.TorusGeometry(r,s,8,44),m,x,y,z)
  if(axis==='x')obj.rotation.y=Math.PI/2
  if(axis==='y')obj.rotation.x=Math.PI/2
  return obj
}
export function cable(g:T.Object3D,m:T.Material,r:number,...points:Vec[]){
  const curve=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
  return part(g,new T.TubeGeometry(curve,points.length*5,r,7,false),m)
}
export function ball(g:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number){
  const mesh=part(g,new T.SphereGeometry(1,24,16),m,x,y,z)
  mesh.scale.set(w,h,d)
  return mesh
}
export function decal(g:T.Object3D,text:string,color:string,x:number,y:number,z:number,width:number,height:number,flip=false){
  const canvas=document.createElement('canvas')
  canvas.width=512;canvas.height=128
  const c=canvas.getContext('2d')!
  c.fillStyle=color;c.textAlign='center';c.font='italic 1000 112px sans-serif'
  c.fillText(text,256,105,501)
  const map=new T.CanvasTexture(canvas)
  map.anisotropy=8;map.colorSpace=T.SRGBColorSpace
  const m=new T.MeshStandardMaterial({map,transparent:true,alphaTest:.25,roughness:.6,side:T.DoubleSide})
  const mesh=part(g,new T.PlaneGeometry(width,height),m,x,y,z)
  mesh.rotation.x=-Math.PI/2
  if(flip)mesh.rotateZ(Math.PI)
  return mesh
}

// Join adjacent parametric rows. Rings have duplicated seams for continuous UVs.
export function skin(rows:number,columns:number,fn:(u:number,v:number)=>Vec){
  const vtx:number[]=[],idx:number[]=[],uv:number[]=[]
  for(let i=0;i<=rows;i++)for(let j=0;j<=columns;j++){
    const k=i*(columns+1)+j
    const u=i/rows,v=j/columns
    vtx.push(...fn(u,v));uv.push(u,v)
    if(i<rows&&j<columns)idx.push(k,k+1,k+columns+1,k+columns+1,k+1,k+columns+2)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(vtx,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(idx);geo.computeVertexNormals()
  return geo
}

// Stations: longitudinal position, lateral radius, vertical radius, vertical centre.
type Station=[number,number,number,number]
export function hull(g:T.Object3D,m:T.Material,sections:Station[],squareness=.82){
  const shape=(v:number)=>Math.sign(v)*Math.abs(v)**squareness
  const curves=[1,2,3].map(i=>new T.CatmullRomCurve3(sections.map(p=>new T.Vector3(p[0],p[i],0))))
  return part(g,skin(sections.length*4,32,(u,v)=>{
    const width=curves[0].getPoint(u),height=curves[1].getPoint(u).y,mid=curves[2].getPoint(u).y
    return [width.y*shape(Math.cos(v*2*Math.PI)),mid+height*shape(Math.sin(v*2*Math.PI)),width.x]
  }),m)
}

export type WingPlan = {hinge?:number;root:number;span:number;chord:number;tip:number;sweep:number;rise:number;thickness:number;camber?:number}
// Modified NACA four-digit thickness along swept, tapered panels.
export function foil(g:T.Object3D,m:T.Material,p:WingPlan,side:number,u0=0,u1=1,inflate=0){
  return part(g,skin(Math.ceil((u1-u0)*18)+2,44,(raw,v)=>{
    const u=mix(u0,u1,raw),t=(1-Math.cos(v*2*Math.PI))*.5*(p.hinge??1)
    const chord=p.chord*mix(1,p.tip,u)
    const thick=5*p.thickness*(.2969*Math.sqrt(t)-.126*t-.3516*t*t+.2843*t**3-.1036*t**4)
    const cap=.02+.98*Math.sqrt(clamp((1-u)*30))
    const cut=p.hinge?clamp((p.hinge-t)*90):1
    const h=(v<.5?1:-1)*(Math.max(0,thick)*chord*cap+inflate)*cut+4*(p.camber??0)*t*(1-t)*chord
    return [side*p.span*u,p.rise*u+h,p.root+p.sweep*u+t*chord]
  }),m)
}
export function blade(g:T.Object3D,m:T.Material,r:number,chord:number,start=.12,end=1,twist=.47){
  return part(g,skin(16,12,(u,v)=>{
    const s=mix(start,end,u)
    const sweep=chord*s**3*.46
    const c=chord*(.73+.27*Math.sin(Math.PI*s))*Math.min(1,Math.sqrt((1-s)*9))
    const t=Math.cos(2*Math.PI*v)*c*.5
    const angle=twist*(1.19-s*.68)
    return [s*r,Math.sin(angle)*t+Math.sin(v*2*Math.PI)*chord*.048,Math.cos(angle)*t+sweep]
  }),m)
}
export type Spin={hub:T.Group; blades:T.Group; disc:T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>; sign:number; ratio:number}
export function rotor(g:T.Group,m:Mat,r:number,n:number,chord:number,sign:number,ratio=1,twist=.47):Spin{
  const hub=group(g),blades=group(hub);hub.rotation.y=.67*sign
  for(let i=0;i<n;i++)blade(blades,m,r,chord,n===2?.063:.098,1,twist*sign).rotation.y=i*2*Math.PI/n
  // Shutter integration leaves high-RPM blades visible as a translucent
  // swept area. Tip and root taper keep the disc from looking solid.
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=256
  const ctx=canvas.getContext('2d')!
  const sweep=ctx.createConicGradient(0,128,128)
  for(let i=0;i<n;i++){
    for(const [t,a] of [[0,.16],[.11,.97],[.37,.63],[.74,.25],[1,.16]]){
      sweep.addColorStop((i+t)/n,'rgba(255,255,255,'+a+')')
    }
  }
  ctx.fillStyle=sweep
  ctx.fillRect(0,0,256,256)
  ctx.globalCompositeOperation='destination-in'
  const mask=ctx.createRadialGradient(128,128,0,128,128,128)
  for(const [r,a] of [[0,0],[.07,.18],[.21,.96],[.49,.74],[.86,.38],[.97,.53],[1,0]]){
    mask.addColorStop(r,'rgba(255,255,255,'+a+')')
  }
  ctx.fillStyle=mask;ctx.fillRect(0,0,256,256)
  const mat=new T.MeshBasicMaterial({color:m.color,map:new T.CanvasTexture(canvas),transparent:true,opacity:.53,side:T.DoubleSide,depthWrite:false})
  const disc=new T.Mesh(new T.RingGeometry(.075*r,r,72),mat)
  disc.rotation.x=Math.PI/2
  disc.visible=false
  g.add(disc)
  return {hub,blades,disc,sign,ratio}
}

// Merge rigid parts per material. Rotors and control surfaces are separate nodes.
export function batch(root:T.Group) {
  root.updateWorldMatrix(true,true)
  const inv=root.matrixWorld.clone().invert()
  const sets=new Map<T.Material,T.BufferGeometry[]>()
  root.traverse(child=>{
    if(!(child instanceof T.Mesh))return
    const geo=child.geometry.index?child.geometry.toNonIndexed():child.geometry.clone()
    geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inv,child.matrixWorld))
    if(!sets.has(child.material))sets.set(child.material,[])
    sets.get(child.material)!.push(geo)
    child.geometry.dispose()
  })
  root.clear()
  for(const [m,geos] of sets){
    const g=mergeGeometries(geos)
    part(root,g,m)
    for(const geo of geos)geo.dispose()
  }
}
