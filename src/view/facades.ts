import * as T from 'three/webgpu'
import {attribute,cameraPosition,normalWorldGeometry,positionGeometry,positionWorld,wgslFn} from 'three/tsl'
import type {Prop} from '../world/objects'

// World-anchored windows. Floor height, mullions, blinds, illuminated offices,
// air plant and roof parapets stay fixed as the camera moves. Only reflections
// and the interior parallax use view direction.
export function facades(props:Prop[],night:boolean){
  const blocks=props.filter(t=>t.kind==='office')
  const geometry=new T.BoxGeometry()
  const dimensions=new T.InstancedBufferAttribute(new Float32Array(blocks.length*4),4)
  geometry.setAttribute('tower',dimensions)
  const shader=wgslFn<T.Node[]>(`
    fn facade(local:vec3f, position:vec3f, n:vec3f, eye:vec3f, data:vec4f)->vec3f{
      let lateral=abs(n.x)>.51;
      let width=select(data.x,data.z,lateral);
      let column=select(local.x,local.z,lateral)+.5;
      let seed=floor(data.w*17001.);
      let floorCount=max(1.,floor(data.y/(3.15+fract(seed*.699)*.73)));
      let columns=max(2.,floor(width/(1.68+fract(seed*.47)*.73)));
      let uv=vec2f(column*columns,(local.y+.5)*floorCount);
      let cell=floor(uv);
      let coord=fract(uv);
      let dist=distance(position,eye);
      let facing=normalize(eye-position);
      let pixel=clamp(fwidth(uv)*.53,vec2f(.001),vec2f(.35));
      let door=fract(sin(dot(cell,vec2f(13.556,43.761))+seed)*4735.23);
      let floorRandom=fract(sin(cell.y*17.77+seed)*13475.593);
      let style=fract(seed*.17763);
      let bay=fract(sin(floor(cell.x*.25)*74.48+seed+cell.y*18.725)*4971.121);
      let luminance=fract(door*4.6+bay*.35);
      let tint=mix(vec3f(.053,.085,.117),vec3f(.152,.162,.171),style);
      var base=tint*(.65+.33*abs(n.x)+.25*fract(seed*.14));
      let rim=abs(coord-.5);
      let sill=select(.374,.301,style<.293);
      let edge=vec2f(.448,sill);
      let mask=vec2f(1.)-smoothstep(edge-pixel,edge+pixel,rim);
      let border=vec2f(1.)-smoothstep(edge+.042-pixel,edge+.042+pixel,rim);
      let view=vec2f(select(facing.x,facing.z,lateral),facing.y);
      let room=coord-view*.124;
      let blindLine=1.-smoothstep(.29,.47,abs(fract(room.y*17.)-.5));
      let blind=select(1.,mix(.26,.87,blindLine),room.y>.29+.57*door&&bay>.24);
      let divider=1.-smoothstep(.47,.566,abs(room.x-.5));
      let ceiling=1.-smoothstep(.016,.064,abs(room.y-.749));
      let bayLights=smoothstep(.39,.66,.27*floorRandom+.61*bay+.24*door);
      let warm=vec3f(1.53,.81,.34);
      let cold=vec3f(.31,.75,1.39);
      let lights=mix(cold,warm,step(.52,fract(bay*1.43+style*.19)));
      let facingFactor=dot(n,facing);
      var glass=mix(vec3f(.025,.04,.081),vec3f(.137,.204,.29),smoothstep(-.06,.68,-facing.y));
      glass*=.84+.33*door+.54*pow(1.-abs(facingFactor),2.);
      ${night?`
      base*=.53;
      glass*=.61;
      glass+=lights*bayLights*blind*divider*(.44+.31*luminance+ceiling*.846);
      if( style>.54&&cell.y%9.==0. ){
        glass=mix(glass,vec3f(.048,.09,.119),.86);
      }`:`
      base*=vec3f(1.29,.98,.81);
      glass*=vec3f(1.78,1.38,1.12);
      glass+=warm*bayLights*blind*divider*(.083+ceiling*.26);
      `}
      base*=1.-.69*border.x*border.y;
      let sideLight=select(1.,.42,cell.x<1.||cell.x>columns-2.);
      let wall=mix(base,glass,mask.x*mask.y*sideLight);
      let farColor=mix(base,tint*.7+lights*bayLights*.17,.64);
      let color=mix(wall,farColor,smoothstep(450.,1400.,dist)*.87);
      return select(color,vec3f(.086,.106,.124),abs(n.y)>.8);
    }`)
  const material=new T.MeshBasicNodeMaterial()
  material.colorNode=shader(positionGeometry,positionWorld,normalWorldGeometry,cameraPosition,attribute('tower','vec4')) as T.Node<'vec3'>
  const mesh=new T.InstancedMesh(geometry,material,blocks.length)
  const m=new T.Matrix4()
  blocks.forEach(({x,y,z,w,h,d,seed},i)=>{
    m.makeScale(w,h,d).setPosition(x,y,z)
    dimensions.setXYZW(i,w,h,d,seed)
    mesh.setMatrixAt(i,m)
  })
  mesh.castShadow=true
  return mesh
}
