import * as T from 'three'
import type { Heli } from '../../sim/fleet'
import { ball, batch, box, cable, cylinder, foil, group, hull, ring, rod, rotor, type Palette, type Spin } from './parts'

export function helicopter(f:Heli,main:T.Group,m:Palette,spins:Spin[]) {
  const l=f.length,large=f.id==='zen700'
  const base=group(main)
  base.scale.setScalar(l)
  const g=group(base)
  hull(g,m.accent,[[-.304,.004,.006,-.017],[-.282,.044,.053,-.016],[-.211,.071,.087,.005],[-.127,.08,.103,.021],[-.062,.074,.105,.026],[.021,.066,.086,.006],[.135,.038,.04,.008],[.23,.003,.003,.017]])
  hull(g,m.canopy,[[-.296,.007,.009,-.007],[-.26,.049,.05,.018],[-.191,.07,.064,.04],[-.10,.069,.058,.079],[-.065,.047,.021,.109],[-.043,.002,.002,.114]])
  box(g,m.carbon,.002,-.043,.035,.092,.09,.139,.01)
  for(const s of [-1,1]){
    rod(g,m.white,[s*.074,.062,-.141],[s*.064,-.022,.06],.011)
    rod(g,m.dark,[s*.076,.032,-.141],[s*.059,-.038,.072],.005)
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
  const head=group(base,0,.198,0)
  const mainRotor=rotor(head,large?m.white:m.carbon,f.span*.5/l,2,.042,1,1,.15)
  for(const s of [-1,1]){
    box(mainRotor.hub,m.steel,s*.033,0,0,.07,.016,.021,.004)
    cylinder(mainRotor.hub,m.dark,s*.061,0,0,.007,.021)
    box(mainRotor.blades,m.accent,s*f.span*.445/l,0,.012*s,.058,.006,.033)
  }
  const tail=group(base,.021,.024,.662)
  tail.rotation.z=-Math.PI/2
  cylinder(g,m.steel,0,.024,.662,.012,.06,'x')
  ball(g,m.port,-.035,.024,.662,.01,.01,.01)
  spins.push(mainRotor,rotor(tail,m.accent,.089,2,.017,-1,4.7))
  batch(g)
}
