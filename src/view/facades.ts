import * as T from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  normalWorldGeometry,
  positionGeometry,
  positionWorld,
  varying,
  wgslFn,
} from 'three/tsl'
import type { Prop } from '../world/objects'

// World-anchored windows. Floor height, mullions, blinds, illuminated offices,
// air plant and roof parapets stay fixed as the camera moves. Only reflections
// and the interior parallax use view direction.
export function facades(props: Prop[], night: boolean) {
  const blocks = props.filter((t) => t.kind === 'office')
  const geometry = new T.BoxGeometry()
  const dimensions = new T.InstancedBufferAttribute(new Float32Array(blocks.length * 4), 4)
  geometry.setAttribute('tower', dimensions)
  const shader = wgslFn<T.Node[]>(`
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
      let cladding=style<.283;
      let lobby=cell.y==0.;
      let sill=select(select(.377,.294,cladding),.434,lobby);
      let edge=vec2f(select(.458,.396,cladding),sill);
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
      ${
        night
          ? `
      base*=select(.52,1.14,cladding);
      let spandrel=step(.987,fract(uv.x*.2))*step(.29,style);
      base+=vec3f(.026,.058,.092)*spandrel;
      glass*=.61;
      glass+=lights*bayLights*blind*divider*(.44+.31*luminance+ceiling*.846);
      if( style>.54&&cell.y%9.==0. ){
        glass=mix(glass,vec3f(.048,.09,.119),.86);
      }`
          : `
      base*=vec3f(1.29,.98,.81);
      glass*=vec3f(1.78,1.38,1.12);
      glass+=warm*bayLights*blind*divider*(.083+ceiling*.26);
      `
      }
      base*=1.-.69*border.x*border.y;
      // Trace the ray through the nearest box in a 3-bay office. A ray can
      // hit the ceiling, floor, sides or the back wall. All details are
      // anchored to a floor/bay ID so changing the view moves only parallax.
      if(dist<288.&&abs(n.y)<.8){
        let span=select(3.,2.,style<.28);
        let localX=(cell.x%span+coord.x)/span;
        let origin=vec3f(localX,coord.y,0.);
        let roomDepth=4.1+2.7*bay;
        let ray=vec3f(-view.x*roomDepth/(span*2.09),-view.y*roomDepth/3.58,max(.004,facingFactor));
        let edge3=select(vec3f(0.),vec3f(1.),ray>=vec3f(0.));
        let safe=select(min(ray,vec3f(-.0001)),max(ray,vec3f(.0001)),ray>=vec3f(0.));
        let exit=(edge3-origin)/safe;
        let travel=min(min(exit.x,exit.y),exit.z);
        let point=origin+ray*travel;
        let horizontal=exit.y<min(exit.x,exit.z);
        let overhead=horizontal&&ray.y>0.;
        let side=exit.x<min(exit.y,exit.z);
        let fw=select(point.x,point.z,side);
        let grid=abs(fract(point.xz*vec2f(6.,7.))-.5);
        let ceilingTile=.85+.135*step(max(grid.x,grid.y),.475);
        let shade=mix(.74,.25,point.z);
        let topPanel=(1.-smoothstep(.12,.18,abs(fract(point.x*2.)-.5)))*(1.-smoothstep(.16,.21,abs(fract(point.z*3.)-.5)));
        let trim=1.-.7*step(point.y,.11);
        let mullionShade=1.-.8*step(.472,abs(fract(fw*3.)-.5));
        let rearDoor=min(step(.22,fw),step(fw,.44))*step(point.y,.76)*step(.34,bay);
        let back=select(.54,.39,side)*trim*mullionShade*(1.-.7*rearDoor);
        var fill=select(back,shade*.55,horizontal);
        fill=select(fill,ceilingTile*.74+topPanel*2.61,overhead);
        // A second, nearer plane for desk edges, storage and monitors.
        let deskZ=.17+.37*bay;
        let ledge=origin.xy+ray.xy*(deskZ/ray.z);
        let desk=fract(ledge.x*2.+bay);
        let screen=step(.22,desk)*step(desk,.52)*step(.33,ledge.y)*step(ledge.y,.49);
        let counter=step(.099,desk)*step(desk,.94)*step(ledge.y,.298);
        let storage=step(.765,desk)*step(.47,bay)*step(ledge.y,.6);
        let furniture=max(max(screen,counter),storage);
        fill*=1.-.9*furniture*step(deskZ,point.z);
        let inside=(lights*(.032+bayLights)*fill+screen*vec3f(.076,.152,.214)*step(deskZ,point.z))*blind;
        let across=fract((position.x+position.z)*.042-view.x*.59+seed*.029);
        let otherWindow=step(.637,fract((position.y*.16-view.y*7.)*.94))*step(.116,fract(across*12.));
        let rimGlow=(.052+.23*abs(view.x))*vec3f(.127,.245,.51)*(.68+otherWindow*1.7);
        let transmission=mix(.82,.16,pow(1.-abs(facingFactor),2.));
        let reflection=rimGlow+vec3f(.048,.064,.113)*smoothstep(.04,.68,-view.y);
        let featured=mix(glass*.39,inside+reflection,transmission)*1.45;
        glass=mix(glass,featured,1.-smoothstep(130.,285.,dist));
      }
      let sideLight=select(1.,.42,cell.x<1.||cell.x>columns-2.);
      let wall=mix(base,glass,mask.x*mask.y*sideLight);
      let farColor=mix(base,tint*.7+lights*bayLights*.17,.64);
      let color=mix(wall,farColor,smoothstep(450.,1400.,dist)*.87);
      return select(color,vec3f(.086,.106,.124),abs(n.y)>.8);
    }`)
  const material = new T.MeshBasicNodeMaterial()
  material.colorNode = shader(
    positionGeometry,
    positionWorld,
    normalWorldGeometry,
    cameraPosition,
    // One descriptor per instance. Perspective interpolation can flip floor()
    // across an integer boundary and produce two lighting patterns in one pane.
    varying(attribute('tower', 'vec4')).setInterpolation(
      T.InterpolationSamplingType.FLAT,
      T.InterpolationSamplingMode.EITHER,
    ),
  ) as T.Node<'vec3'>
  const mesh = new T.InstancedMesh(geometry, material, blocks.length)
  const m = new T.Matrix4()
  blocks.forEach(({ x, y, z, w, h, d, seed }, i) => {
    m.makeScale(w, h, d).setPosition(x, y, z)
    dimensions.setXYZW(i, w, h, d, seed)
    mesh.setMatrixAt(i, m)
  })
  mesh.castShadow = true
  return mesh
}
