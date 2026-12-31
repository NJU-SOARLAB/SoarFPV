import * as T from 'three'
import { materials, type Spin } from './parts'
import { airplane, type Surface } from './wing'
import { helicopter } from './heli'
import { quad } from './quad'
import type { Frame } from '../../sim/fleet'

export class Aircraft extends T.Group {
  private spins:Spin[]=[]
  private surfaces:Surface[]=[]
  constructor(readonly frame:Frame,color=frame.paint,ghost=false){
    super()
    const m=materials(color)
    if(frame.kind==='quad')quad(frame,this,m,this.spins)
    if(frame.kind==='heli')helicopter(frame,this,m,this.spins)
    if(frame.kind==='wing')airplane(frame,this,m,this.spins,this.surfaces)
    if(ghost){
      const g=new T.MeshBasicMaterial({color:0x83f3ff,wireframe:true,transparent:true,opacity:.14,depthWrite:false})
      this.traverse(ch=>{if(ch instanceof T.Mesh){ch.material=g;ch.castShadow=false}})
    }
  }
  move(dt:number,rpm:number,controls?:T.Vector3,motors?:number[]){
    this.spins.forEach((spin,i)=>{
      const rate=(motors?.[i]??rpm)*this.frame.maxRPM*spin.ratio
      spin.hub.rotation.y=(spin.hub.rotation.y+spin.sign*rate*Math.PI/30*dt)%(Math.PI*2)
      const blurred=rate>(this.frame.kind==='heli'?670:1600)
      spin.blades.visible=!blurred
      spin.disc.visible=blurred
    })
    if(controls)for(const {pivot,control,sign} of this.surfaces)pivot.rotation.x=sign*controls[control]*.38
  }
}
