import * as T from 'three/webgpu'
import { cameraPosition, positionWorld, texture, wgslFn } from 'three/tsl'
import type { Scenery } from './props'

// A single surface covers both axes of the street grid. Road paint is
// filtered against the pixel footprint. Lamp pools and the short streaks
// on wet pavement are analytical, not extra shadow-casting point lights.
export function streets(s: Scenery) {
  const asphalt = s.resources.texture('asphalt_02')
  const grain = s.resources.texture('asphalt_02-normal')
  const rough = s.resources.texture('asphalt_02-rough')
  const stone = s.resources.texture('concrete_wall_004')
  const shade = wgslFn<T.Node[]>(`
    fn nightRoad(p:vec3f, eye:vec3f, a:vec3f, n:vec3f, r:f32, stone:vec3f)->vec4f{
      let block=vec2f(58.,61.);
      let ij=floor(p.xz/block+.5);
      let local=p.xz-ij*block;
      let edge=block*.5-abs(local);
      let dx=max(.012,fwidth(p.x));
      let dz=max(.012,fwidth(p.z));
      let blur=clamp(vec2f(dx,dz)*.72,vec2f(.015),vec2f(1.65));
      let roads=1.-smoothstep(vec2f(7.,5.8)-blur,vec2f(7.,5.8)+blur,edge);
      let airport=1.-smoothstep(0.,1.,max(abs(p.x)-24.,abs(p.z)-158.));
      let road=max(roads.x,roads.y)*(1.-airport);
      let seed=fract(dot(ij,vec2f(.5269,.6864)));
      let curb=1.-smoothstep(vec2f(.05)-blur,vec2f(.13)+blur,abs(edge-vec2f(6.38,5.26)));
      let lines=1.-smoothstep(vec2f(.035)-blur,vec2f(.123)+blur,abs(edge-.19));
      let outside=smoothstep(vec2f(7.5,6.7),vec2f(8.1,7.3),edge);
      let paint=dot(lines,outside.yx);
      let band=dot(curb,outside.yx);
      let dashes=1.-smoothstep(vec2f(.036)-blur,vec2f(.14)+blur,abs(edge-vec2f(3.42,2.95)));
      let skips=step(vec2f(.582),fract(p.zx*.132));
      let mid=dot(dashes,outside.yx*skips);
      let zebra=1.-smoothstep(vec2f(1.12)-blur,vec2f(1.18)+blur,abs(edge-vec2f(9.,8.)));
      let white=1.-smoothstep(vec2f(.19)-blur,vec2f(.23)+blur,abs(fract(local*1.05)-.5));
      let crossing=dot(zebra,roads.yx*white.yx);
      let footprint=max(dx,dz);
      let fade=1.-smoothstep(.29,1.1,footprint);
      let grout=abs(fract(p.xz*vec2f(.82,1.21))-.5);
      let joint=smoothstep(.48,.498,max(grout.x,grout.y))*fade;
      let concrete=(.41+stone.rgb*.95)*mix(vec3f(.062,.097,.154),vec3f(.112,.123,.159),seed);
      // Alternating brake lanes, thermoplastic markings and drain channels.
      let wheels=.5+.5*cos(min(edge.x,edge.y)*3.64+.3);
      var tarmac=vec3f(.023,.034,.058)*(.42+a*2.8)*(.85+.23*wheels);
      tarmac+=vec3f(.83,.413,.067)*paint*(.51+.42*fade);
      tarmac+=vec3f(.45,.55,.64)*(.7*band+.6*mid+crossing)*(.29+.69*fade);
      let paving=concrete*(1.-.61*joint);
      let base=mix(paving,tarmac,road);
      let warm=vec3f(1.,.46,.13);
      let ice=vec3f(.22,.62,1.);
      let pink=vec3f(.96,.131,.311);
      let blue=mix(ice,pink,step(.69,seed));
      let arm=vec2f(5.2,15.);
      let street=floor(p.x/58.);
      let q=vec2f(p.x-58.*street-29.,local.y);
      let d=q-sign(q.x)*arm;
      let d2=q+sign(q.x)*arm;
      let d3=vec2f(edge.x-8.,edge.y-7.);
      let pair=select(d,d2,dot(d2,d2)<dot(d,d));
      let eyeVec=normalize(eye-p);
      let v=eyeVec.xz;
      let projected=pair-v*min(21.,7./max(.05,eyeVec.y))+1.7*(n.xz-.5);
      let stretch=vec2f(dot(projected,vec2f(v.y,-v.x)),dot(projected,v)*.23);
      let wet=smoothstep(.13,.71,1.-r+.27*a.g);
      let spec=(.22+.78*wet)/(.74+dot(stretch,stretch)*1.54);
      let alternating=step(.5,fract((street+ij.y+.5)*.5));
      let pool=select(1.,.14,alternating>.5);
      let lamp=(.145/(1.+.066*dot(pair,pair))+spec*.34)*pool;
      let signal=1./(1.+.15*dot(d3,d3));
      let path=vec2f(edge.x-10.7,fract((p.z+2.)/12.)*12.-6.);
      let walkway=.074/(.55+.65*dot(path,path));
      let glow=lamp*warm+signal*blue*.146+walkway*ice;
      let reflectance=pow(max(0.,1.-eyeVec.y),3.)*(.018+wet*.043);
      let streak=sin(p.x*3.+n.y*2.)*sin(p.z*1.7+3.*n.x)*.35+.68;
      let gleam=reflectance*streak*mix(blue,warm,step(.49,seed));
      let city=1.-smoothstep(780.,970.,max(abs(p.x),abs(p.z)));
      let lit=(base+glow+gleam)*(1.-airport*.59);
      return vec4f(mix(vec3f(.024,.042,.076),lit,city),.65+.31*wet);
    }`)
  const xz = positionWorld.xz
  const result = shade(
    positionWorld,
    cameraPosition,
    texture(asphalt, xz.div(9)).rgb,
    texture(grain, xz.div(7.6)).rgb,
    texture(rough, xz.div(29)).g,
    texture(stone, xz.div(12)).rgb,
  ) as T.Node<'vec4'>
  const material = new T.MeshLambertNodeMaterial()
  material.colorNode = result.rgb.mul(0.74)
  material.emissiveNode = result.rgb.mul(result.a)
  const ground = new T.Mesh(new T.PlaneGeometry(5400, 5400).rotateX(-Math.PI * 0.5), material)
  ground.receiveShadow = true
  s.add(ground)
  const b = s.block.bind(s)
  for (let k = -13; k <= 13; k++)
    for (let j = -13; j <= 13; j++) {
      const avenue = k * 58 + 29,
        z = 61 * j
      for (const side of [-1, 1]) {
        const x = avenue + side * 5.94,
          offset = z + side * 15
        if (Math.abs(avenue) < 30 && Math.sign(avenue) !== side && Math.abs(z) < 165) continue
        b('#7e868e', avenue + side * 6.96, 0.102, z, 0.21, 0.204, 45.3)
        if ((j + k) % 2 === 0) {
          s.round('#596679', x, 3.57, offset, 0.088, 7.14)
          s.round('#303947', x, 0.51, offset, 0.23, 1.02)
          b('#6a7684', x - side * 0.63, 7.21, offset, 1.55, 0.14, 0.45)
          b('#ffb779', x - side * 0.71, 7.1, offset, 1.32, 0.096, 0.32, 'shine')
        }
        if (Math.abs(k) < 8 && Math.abs(j) < 8) {
          // Traffic signal on the downstream corner of each junction.
          const ax = avenue + side * 7.61,
            az = z + side * 21.75
          s.round('#535966', ax, 2.31, az, 0.113, 4.62)
          b('#11171f', ax, 4.28, az, 0.49, 1.35, 0.34)
          if ((j + k) % 3 === 0) {
            const sx = ax + side * 1.42
            b('#2f4551', sx, 3.52, az, 2.64, 0.81, 0.096)
            s.signs.put(
              24 + (Math.abs(k + 3 * j) % 8),
              sx,
              3.52,
              az - side * 0.056,
              2.61,
              0.78,
              side > 0 ? Math.PI : 0,
            )
          }
          const stop = (k + j) % 3 === 0
          for (const lamp of [-1, 1])
            b(
              stop ? '#f54626' : '#45ffbe',
              ax,
              4.28 + (stop ? 0.397 : -0.397),
              az + lamp * 0.18,
              0.243,
              0.225,
              0.065,
              'shine',
            )
        }
      }
    }
}
