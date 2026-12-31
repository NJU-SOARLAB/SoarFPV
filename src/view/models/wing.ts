import * as T from 'three'
import type { Wing } from '../../sim/fleet'
import { batch, ball, box, cylinder, decal, foil, group, hull, paint, ring, rod, rotor, type Palette, type Spin, type WingPlan } from './parts'

export type Surface={pivot:T.Group;control:'x'|'y'|'z';sign:number}
export function airplane(f:Wing,main:T.Group,m:Palette,spins:Spin[],surfaces:Surface[]){
  const body=group(main)
  const l=f.length, r=f.span*.5, prop=f.engine==='prop',sport=f.id==='pattern',jet=f.engine==='jet',trainer=f.id==='trainer'
  const base=group(body)
  base.scale.setScalar(l)
  if(trainer||sport){
    hull(base,sport?m.accent:m.white,[
      [-.46,.028,.028,.005],[-.43,.055,.061,.003],[-.34,.068,.072,.01],[-.23,.074,.079,.004],[-.11,.079,.096,.006],
      [.02,.075,.101,.01],[.12,.066,.084,.015],[.32,.033,.049,.033],[.49,.014,.024,.048],[.53,.002,.003,.05],
    ],trainer?.63:.84)
    if(trainer) {
      hull(base,m.canopy,[[-.22,.052,.002,.076],[-.162,.074,.044,.098],[-.054,.076,.059,.107],[.064,.071,.055,.105],[.132,.063,.003,.086]],.45)
      for(const s of [-1,1]){
        rod(base,m.white,[s*.072,.07,-.197],[s*.07,.167,-.145],.006)
        rod(base,m.white,[s*.076,.065,-.038],[s*.076,.163,-.04],.005)
        rod(base,m.white,[s*.069,.071,.076],[s*.067,.161,.051],.007)
        rod(base,m.accent,[s*.061,.036,-.31],[s*.077,.009,-.077],.01)
        rod(base,m.accent,[s*.077,.009,-.077],[s*.043,.062,.251],.01)
        rod(base,m.dark,[s*.074,-.011,-.112],[s*.045,.045,.25],.004)
      }
      hull(base,m.accent,[[-.468,.033,.034,.006],[-.435,.057,.06,.004],[-.37,.067,.071,.006],[-.355,.068,.072,.007]],.7)
    }else{
      hull(base,m.canopy,[[-.26,.024,.003,.077],[-.164,.064,.061,.091],[-.07,.067,.084,.096],[.13,.042,.01,.098],[.23,.001,.002,.096]])
      for(const s of [-1,1]){
        rod(base,m.white,[s*.066,.03,-.326],[s*.079,-.012,-.056],.016)
        rod(base,m.white,[s*.079,-.012,-.056],[s*.04,.028,.311],.014)
      }
    }
    cylinder(base,m.steel,0,.005,-.463,.03,.027,'z')
    cylinder(base,m.dark,0,.005,-.49,.004,.05,'z',.029,32)
    const spinner=group(main,0,.005*l,-.479*l)
    spinner.rotation.x=-Math.PI/2
    spins.push(rotor(spinner,m.rubber,(sport?.153:.14)*l,2,.024*l,1))
  }else{
    // Supersonic-style pointed nose, separate engine nacelles and recessed fans.
    hull(base,m.white,[
      [-.542,.001,.001,-.012],[-.455,.027,.027,-.005],[-.355,.044,.043,0],[-.214,.056,.065,.009],
      [-.084,.084,.077,.006],[.039,.1,.074,.003],[.19,.085,.061,.008],[.376,.048,.043,.009],[.442,.036,.036,.009],
    ])
    hull(base,m.dark,[[-.547,.001,.001,-.012],[-.502,.016,.014,-.01],[-.47,.024,.024,-.005]])
    hull(base,m.canopy,[[-.385,.011,.004,.034],[-.314,.044,.049,.05],[-.216,.046,.065,.059],[-.136,.034,.044,.062],[-.068,.001,.002,.076]])
    for(const s of [-1,1]){
      const duct=group(base,s*.076,-.008,0)
      hull(duct,m.accent,[[-.148,.041,.048,0],[-.122,.047,.053,.002],[.041,.048,.046,-.003],[.284,.004,.005,.001]])
      cylinder(duct,m.dark,0,0,-.149,.038,.005,'z',.038,32)
      ring(duct,m.steel,0,0,-.151,.038,.002,'z')
      cylinder(duct,m.steel,0,0,-.155,.004,.016,'z',.013)
      for(let j=0;j<12;j++){
        const a=j*Math.PI/6
        box(duct,m.carbon,Math.cos(a)*.024,Math.sin(a)*.024,-.152,.027,.004,.002).rotation.z=a+.18
      }
      rod(base,m.accent,[s*.037,.024,-.35],[s*.056,.047,-.172],.005)
    }
    cylinder(base,m.carbon,0,.009,.43,.043,.077,'z',.035,40)
    for(let j=0;j<20;j++){
      const a=j*Math.PI/10
      box(base,m.steel,Math.cos(a)*.036,.009+Math.sin(a)*.036,.455,.002,.01,.028).rotation.z=a
    }
    cylinder(base,m.dark,0,.009,.47,.032,.003,'z')
    ring(base,jet?m.gold:m.steel,0,.009,.472,.022,.003,'z')
    cylinder(base,m.carbon,0,.009,.474,.012,.013,'z',.006)
    if(f.engine==='edf'){
      const impeller=group(main,0,.009*l,.474*l)
      impeller.rotation.x=Math.PI/2
      spins.push(rotor(impeller,m.steel,.031*l,12,.006*l,-1))
    }
  }

  const rootHeight=trainer?.152*l:sport?-.018*l:0
  const plan:WingPlan={root:(trainer?-.188:sport?-.16:jet?-.155:-.131)*l,span:r,
    chord:(trainer?.254:sport?.242:jet?.386:.362)*l,tip:f.tip,sweep:(trainer?.017:sport?.086:jet?.287:.222)*l,
    rise:trainer?.063*r:.019*r,thickness:prop?.135:.086,camber:trainer?.022:.003}
  for(const s of [-1,1]){
    const wing=group(body,0,rootHeight,0)
    foil(wing,m.white,plan,s)
    foil(wing,m.accent,plan,s,.174,.285,.0009)
    foil(wing,m.dark,plan,s,.284,.308,.001)
    foil(wing,m.dark,plan,s,.717,.784,.0011)
    foil(wing,m.accent,plan,s,.8,1,.001)
    const t=.52
    const localChord=plan.chord*(1+(plan.tip-1)*t)
    const label=decal(wing,s>0?'SOAR':f.name.split(' ')[0],'#11243c',s*t*r,plan.rise*t+localChord*(plan.thickness*.51+(plan.camber??0))+.0015,plan.root+t*plan.sweep+localChord*.38,r*.329,localChord*.32,s<0)
    label.rotation.y=-s*Math.atan2(plan.sweep+plan.chord*(plan.tip-1)*.37,r)
    label.rotation.z=Math.atan2(s*plan.rise,r)
    for(const t of [.375,.69]){
      const chord=plan.chord*(1+(plan.tip-1)*t)
      const a=group(main,s*t*r,rootHeight+plan.rise*t,plan.root+plan.sweep*t+chord*.879)
      a.rotation.y=-s*Math.atan2(plan.sweep+plan.chord*(plan.tip-1)*.88,plan.span)
      const pivot=group(a)
      box(pivot,t>.5?m.accent:m.dark,0,0,chord*.068,r*.293,.009*l,chord*.175,.003)
      surfaces.push({pivot,control:'z',sign:s})
    }
    ball(wing,s>0?m.starboard:m.port,s*r*.988,plan.rise,plan.root+plan.sweep+plan.chord*plan.tip*.32,.008*l,.008*l,.014*l)
    if(trainer){
      for(const z of [-.15,.017])rod(body,m.steel,[s*.063*l,-.049*l,-.018*l],[s*r*.67,rootHeight+plan.rise*.67-.008,z*l],.004*l)
    }
    const tail=group(base,0,prop?.059:.009,.35)
    const plan2:WingPlan={root:-.036,span:prop?.231:.178,chord:.149,tip:.47,sweep:prop?.04:.089,rise:prop?0:-.021,thickness:.089}
    foil(tail,m.white,plan2,s)
    foil(tail,m.accent,plan2,s,.66,1,.001)
    foil(tail,m.dark,plan2,s,.57,.64,.001)
    if(s>0||jet){
      const fin=group(base,jet?s*.06:0,prop?.054:.017,.308)
      fin.rotation.z=jet?s*1.26:Math.PI/2
      const vertical:WingPlan={root:-.04,span:prop?.218:.186,chord:.226,tip:.33,sweep:prop?.096:.142,rise:0,thickness:.083}
      foil(fin,m.accent,vertical,jet?s:1)
      foil(fin,m.dark,vertical,jet?s:1,.58,.7,.001)
      foil(fin,m.white,vertical,jet?s:1,.71,.78,.001)
      rod(base,m.dark,[jet?s*.114:0,.183,.403],[jet?s*.117:0,.208,.41],.002)
    }
    const x=s*r*(prop?.248:.204),z=(sport?-.178:.066)*l
    gear(x,z,(prop?.039:.03)*l)
  }
  function gear(x:number,z:number,rad:number){
    const h=rad-f.clearance
    rod(body,m.steel,[x*.21,-.038*l,z*.59],[x,h,z],.006*l)
    rod(body,m.dark,[x*.28,-.032*l,z*.64+.034*l],[x,h+.019*l,z+.003*l],.003*l)
    ring(body,m.rubber,x,h,z,rad*.76,rad*.24,'x')
    cylinder(body,m.steel,x,h,z,rad*.58,rad*.47,'x')
    cylinder(body,m.dark,x,h,z,rad*.19,rad*.55,'x')
    if(sport)ball(body,m.white,x,h+.012*l,z,rad*.4,rad*.89,rad*1.67)
  }
  if(!sport)gear(0,-l*.283,l*.029)
  else gear(0,l*.445,l*.018)
  const elevator=group(main,0,l*(prop?.059:.009),l*.461)
  box(elevator,m.accent,0,0,.012*l,.28*l,.007*l,.036*l,.003)
  surfaces.push({pivot:elevator,control:'x',sign:-1})
  batch(body)
}
