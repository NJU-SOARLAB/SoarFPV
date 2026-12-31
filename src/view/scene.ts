import * as T from 'three/webgpu'
import { FlightRenderer,requestGpu } from './gpu'
import { Site } from '../world/site'
import { Resources, Terrain, grass, sea, skyDome, type Quality } from './landscape'
import { Library } from './library'
import { Scenery } from './props'
import { airfield } from './airfield'
import { disposeTree } from './studio'
import type { Gate } from '../world/course'
import type { Locale } from '../world/terrain'
import type { Vec } from '../sim/arena'

const normal=new T.Vector3(0,0,1)
const highlight='#d8ff33',next='#52e6fb',distant='#ff7f33'
function hoop(g:Gate){
  const root=new T.Group()
  const r=g.radius
  const rim=new T.MeshBasicMaterial({color:distant,toneMapped:false})
  const body=new T.MeshLambertMaterial({color:'#222d3b'})
  const ring=new T.Mesh(new T.TorusGeometry(r,Math.min(.38,r*.066),8,52),rim)
  const outer=new T.Mesh(new T.TorusGeometry(r*1.067,Math.min(.34,r*.043),7,52),body)
  root.add(ring,outer)
  const piece=new T.BoxGeometry(r*.164,r*.116,r*.081)
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6
    const mesh=new T.Mesh(piece,body)
    mesh.rotation.z=a
    mesh.position.set(Math.sin(-a)*r,Math.cos(a)*r,0)
    root.add(mesh)
  }
  root.position.copy(g.center)
  root.quaternion.setFromUnitVectors(normal,g.axis)
  return {root,rim}
}

export class Stage extends T.Scene {
  readonly assets=new Resources()
  readonly terrain?:Terrain
  readonly library:Library
  readonly decor:Scenery
  readonly sky?:ReturnType<typeof skyDome>
  readonly water?:ReturnType<typeof sea>
  private sun=new T.DirectionalLight()
  private readonly frustum=new T.Frustum()
  private readonly projection=new T.Matrix4()
  private direction=new T.Vector3()
  private rings:ReturnType<typeof hoop>[]=[]
  constructor(readonly site:Site, readonly quality:Quality, showGates=false){
    super()
    const p=site.place
    this.background=new T.Color(p.haze)
    this.fog=new T.FogExp2(p.haze,(p.indoor?.94:1.69)/p.vis)
    const day=!p.night
    const fill=p.id==='garage'?1.03:p.night?1.33:1.6
    this.add(new T.HemisphereLight(day?'#d9eaff':'#a2baff',p.id==='canyon'?'#ba896c':day?'#9e9c96':'#50607e',fill))
    this.sun.color.set(p.sun)
    this.sun.intensity=p.id==='garage'?.66:p.night?.62:p.indoor?1.63:2.64
    this.direction.set(...p.angle).normalize().multiplyScalar(p.indoor?38:174)
    this.sun.castShadow=quality!=='low'
    const shadow=this.sun.shadow
    const r=p.indoor?25:quality==='high'?83:57
    Object.assign(shadow.camera,{near:.5,far:p.indoor?105:410,top:r,bottom:-r,left:-r,right:r})
    shadow.camera.layers.enable(1)
    shadow.camera.updateProjectionMatrix()
    shadow.mapSize.setScalar(quality==='high'?2048:1024)
    shadow.normalBias=p.indoor?.019:.032
    shadow.bias=-.00013
    this.add(this.sun,this.sun.target)
    if(p.indoor){
      for(const x of [-13,13])for(const z of [-19,13]){
        const lamp=new T.PointLight(p.id==='garage'?x<0?'#04d9ff':'#ff337a':'#ffebc3',p.id==='garage'?108:190,22,1.75)
        lamp.position.set(x,p.ceiling*.72,z)
        this.add(lamp)
      }
    }else{
      this.sky=skyDome(p,this.assets)
      this.add(this.sky)
      if(!['docks','metro'].includes(p.id)){
        this.terrain=new Terrain(site,quality,this.assets)
        this.add(this.terrain)
        if(quality!=='low'&&p.id!=='canyon')this.add(grass(site,quality))
      }
      if(p.water!==undefined){
        this.water=sea(p)
        this.add(this.water)
      }
    }
    this.library=new Library(site,quality)
    this.assets.add(this.library.ready)
    this.add(this.library)
    this.decor=new Scenery(site,quality,this.assets)
    airfield(this.decor)
    this.decor.finish()
    this.add(this.decor)
    if(showGates){
      this.rings=site.gates.map(hoop)
      for(const {root} of this.rings)this.add(root)
    }
  }
  update(camera:T.PerspectiveCamera,dt:number,goal=0){
    const p=camera.position
    camera.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem,camera.reversedDepth)
    this.terrain?.focus(p,this.frustum)
    this.sky?.position.copy(p)
    if(this.water)this.water.clock.value+=dt
    this.sun.target.position.copy(p)
    this.sun.position.copy(p).add(this.direction)
    if(this.sun.castShadow){
      this.sun.updateMatrixWorld()
      this.sun.target.updateMatrixWorld()
      this.sun.shadow.updateMatrices(this.sun)
    }
    this.library.focus(p,this.frustum,this.sun.castShadow?this.sun.shadow.getFrustum():undefined)
    this.decor.tick(dt)
    this.rings.forEach(({rim},i)=>rim.color.set(i===goal?highlight:i===(goal+1)%this.rings.length?next:distant))
  }
  dispose(){
    this.library.release()
    this.assets.dispose()
    disposeTree(this)
    this.clear()
  }
}

const locations:Record<Locale['id'],[Vec,Vec]>={
  field:[[44,29,129],[-29,4,-38]],
  hangar:[[-4,5.4,27],[3.3,2.9,-4]],
  garage:[[1,2.3,28],[-5,1.85,-9]],
  canyon:[[124,126,288],[-126,94,-360]],
  sierra:[[-11,208,460],[24,133,-318]],
  islands:[[28,103,-152],[-284,44,-303]],
  docks:[[-94,37,144],[0,24,-59]],
  metro:[[-11,96,142],[47,25,-287]],
}
export async function preview(canvas:HTMLCanvasElement,site:Site) {
  const renderer=new FlightRenderer(await requestGpu(),canvas,'high')
  await renderer.prepare()
  renderer.setSize(960,540,false)
  const scene=new Stage(site,'high',site.indoor)
  const camera=new T.PerspectiveCamera(site.indoor?67:61,960/540,.12,8200)
  const [origin,look]=locations[site.place.id]
  camera.position.set(...origin)
  camera.lookAt(...look)
  scene.update(camera,0)
  await scene.assets.ready()
  scene.update(camera,0)
  await renderer.compileAsync(scene,camera)
  renderer.render(scene,camera)
  await new Promise<void>(r=>requestAnimationFrame(()=>r()))
  renderer.render(scene,camera)
  const url=canvas.toDataURL('image/webp',.9)
  scene.dispose()
  renderer.dispose()

  return url
}
