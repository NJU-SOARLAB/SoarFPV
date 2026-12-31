import type {PerspectiveCamera,Vector3} from 'three'
import {DEG} from '../sim/math'

// An inertial velocity is a direction, not an endpoint a fixed distance in
// front of the lens. In particular, an FPV mount offset must not add parallax.
export function projectTrack(velocity:Vector3,camera:PerspectiveCamera,point:Vector3){
  if(velocity.lengthSq()<.36)return false
  point.copy(velocity).transformDirection(camera.matrixWorldInverse)
  if(point.z>=-.01)return false
  point.applyMatrix4(camera.projectionMatrix)
  return Math.abs(point.x)<.76&&Math.abs(point.y)<.72
}

// Canvas Y points down. A positive bank lowers the right wing and therefore
// raises the apparent horizon on the right side of the pilot's display.
export function ladder(roll:number,pitch:number,fov:number,height:number){
  const focal=.5*height/Math.tan(fov*.5*DEG)
  const at=(angle:number)=>{
    const error=pitch-angle*DEG
    if(Math.abs(error)>fov*.47*DEG)return undefined
    return focal*Math.tan(error)
  }
  return {rotation:-roll,at}
}
