import * as T from 'three'
import type { Heli } from '../../sim/fleet'
import {bodyWrap} from './livery'
import { ball, batch, box, cable, cylinder, foil, group, hull, ring, rod, rotor, type Palette, type Spin } from './parts'

export function helicopter(f:Heli,main:T.Group,m:Palette,spins:Spin[]) {
  const l=f.length,large=f.id==='zen700'
  const base=group(main)
  base.scale.setScalar(l)
  const g=group(base)
  hull(g,bodyWrap(f,m.accent.color.getStyle()),[[-.304,.004,.006,-.017],[-.282,.044,.053,-.016],[-.211,.071,.087,.005],[-.127,.08,.103,.021],[-.062,.074,.105,.026],[.021,.066,.086,.006],[.135,.038,.04,.008],[.23,.003,.003,.017]])
  hull(g,m.canopy,[[-.296,.007,.009,-.007],[-.26,.049,.05,.018],[-.191,.07,.064,.04],[-.10,.069,.058,.079],[-.065,.047,.021,.109],[-.043,.002,.002,.114]])
  box(g,m.carbon,.002,-.043,.035,.092,.09,.139,.01)
  for(const s of [-1,1]){
    // Rubber canopy grommets, quarter-turn locks and servo housings.
    for(const z of [-.147,-.086]){
      cylinder(g,m.rubber,s*.077,.002,z,.007,.006,'x')
      cylinder(g,m.steel,s*.081,.002,z,.004,.003,'x',.004,8)
    }
    box(g,m.rubber,s*.048,-.036,.095,.019,.031,.052,.002)
    box(g,m.accent,s*.058,-.035,.1,.002,.018,.034)
    cylinder(g,m.steel,s*.059,-.028,.082,.006,.007,'x')
    rod(g,m.steel,[s*.061,-.029,.08],[s*.034,.091,.026],.0016)
    cable(g,s===1?m.red:m.dark,.0024,[s*.044,-.078,.104],[s*.06,-.084,.079],[s*.054,-.079,.028],[s*.066,-.045,-.029])
    for(const z of [-.08,-.056,-.032]){
      box(g,m.dark,s*.068,-.014,z,.01,.017,.007,.002).rotation.x=-.38
    }
    rod(g,m.steel,[s*.04,-.052,.081],[s*.018,-.002,.422],.003)
    box(g,m.carbon,s*.046,-.061,.048,.008,.077,.12,.003)
    for(let j=0;j<5;j++)cylinder(g,m.steel,s*.052,-.065,.01+j*.022,.006,.006,'x')
    const y=.007-f.clearance/l
    for(const z of [-.106,.06])rod(g,m.white,[s*.033,-.053,z],[s*.089,y,z+.022],.007)
    cable(g,m.dark,.006,[s*.09,y+.04,-.212],[s*.09,y+.006,-.17],[s*.09,y,-.09],[s*.09,y,.129])
    for(const z of [-.139,.116])box(g,m.accent,s*.09,y,z,.018,.018,.02,.004)
  }
  cylinder(g,m.carbon,0,.019,.369,.021,.59,'z',.012)
  for(const z of [.21,.38,.574,.632])cylinder(g,m.accent,0,.019,z,.021,.019,'z')
  // Torsion tube clamps, bellcrank and pushrod on the tail drive.
  for(const z of [.18,.284,.395,.506,.592]){
    const radius=.024-(z-.18)*.019
    cylinder(g,m.dark,0,.019,z,radius,.008,'z',radius,22)
    box(g,m.steel,.002,-.005,z,.016,.017,.009,.002)
  }
  rod(g,m.steel,[0,-.013,.12],[0,-.013,.658],.0015)
  box(g,m.dark,0,.021,.66,.033,.033,.039,.006)
  cylinder(g,m.gold,0,.023,.656,.011,.052,'x')
  const fin=group(g,0,.02,.613)
  fin.rotation.z=Math.PI/2
  for(const s of [-1,1]){
    foil(fin,m.accent,{root:-.021,span:s>0?.108:.145,chord:.077,tip:.37,sweep:.08,rise:0,thickness:.1},s)
    foil(g,m.carbon,{root:.485,span:.107,chord:.054,tip:.7,sweep:.034,rise:.026,thickness:.13},s)
  }
  cylinder(g,m.steel,0,.119,0,.007,.159)
  for(const [y,r] of [[.084,.048],[.105,.034],[.143,.035],[.18,.02]]){
    cylinder(g,m.dark,0,y,0,r,.012);ring(g,m.steel,0,y+.005,0,r,.002)
  }
  for(const s of [-1,1]){
    rod(g,m.steel,[s*.044,.067,.021],[s*.022,.147,.013],.0025)
    rod(g,m.steel,[s*.034,.14,-.009],[s*.058,.199,-.011],.002)
  }
  for(let j=0;j<3;j++){
    const a=j*Math.PI*2/3+.41,x=Math.cos(a),z=Math.sin(a)
    rod(g,m.gold,[.043*x,.095,.043*z],[.037*x,.144,.037*z],.0016,8)
    for(const y of [.095,.144])ball(g,m.rubber,(y<.1?.043:.037)*x,y,(y<.1?.043:.037)*z,.004,.004,.004)
  }
  for(let i=0;i<36;i++){
    const a=i*Math.PI/18
    box(g,m.steel,.047*Math.cos(a),.084,.047*Math.sin(a),.006,.011,.004).rotation.y=-a
  }
  const head=group(base,0,.198,0)
  const mainRotor=rotor(head,large?m.white:m.carbon,f.span*.5/l,2,.042,1,1,.15)
  for(const s of [-1,1]){
    box(mainRotor.hub,m.steel,s*.033,0,0,.07,.016,.021,.004)
    cylinder(mainRotor.hub,m.dark,s*.061,0,0,.007,.021)
    cylinder(mainRotor.hub,m.gold,s*.061,.011,0,.0049,.003,'y',.0049,6)
    box(mainRotor.hub,m.dark,s*.047,0,-s*.015,.023,.011,.021,.003)
    rod(mainRotor.hub,m.steel,[s*.047,0,-s*.023],[s*.029,-.051,-s*.016],.0019)
    box(mainRotor.blades,m.dark,s*f.span*.418/l,0,.012*s,.009,.0065,.036)
    box(mainRotor.blades,m.accent,s*f.span*.445/l,0,.012*s,.058,.006,.033)
  }
  batch(mainRotor.blades)
  const tail=group(base,.021,.024,.662)
  tail.rotation.z=-Math.PI/2
  cylinder(g,m.steel,0,.024,.662,.012,.06,'x')
  ball(g,m.port,-.035,.024,.662,.01,.01,.01)
  spins.push(mainRotor,rotor(tail,m.accent,.089,2,.017,-1,4.7))
  batch(g)
}
