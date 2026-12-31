import * as T from 'three'
import type { Wing } from '../../sim/fleet'
import {bodyWrap,wings} from './livery'
import { cable,skin,part,batch, ball, box, cylinder, foilUV, foil, group, hull, paint, ring, rod, rotor, type Palette, type Spin, type WingPlan } from './parts'

export type Wheel={moving:T.Group;tyre:T.Group;stowed:T.Quaternion;radius:number;speed:number}
export type Surface={pivot:T.Group;control:'x'|'y'|'z'|'flap';sign:number}
// Each trailing panel rotates about the actual swept and dihedral hinge
// axis. The fixed section terminates at the hinge so there is no duplicate
// static aileron inside the deflected one.
function panel(parent:T.Group,p:WingPlan,s:number,height:number,from:number,to:number,mat:T.Material){
  const chord=(u:number)=>p.chord*(1+(p.tip-1)*u)
  const t=p.hinge!
  const line=(u:number)=>new T.Vector3(s*p.span*u,height+p.rise*u+4*(p.camber??0)*t*(1-t)*chord(u),p.root+p.sweep*u+t*chord(u))
  const origin=line(from)
  const dir=line(to).sub(origin).multiplyScalar(s).normalize()
  const joint=group(parent)
  joint.position.copy(origin)
  joint.quaternion.setFromUnitVectors(new T.Vector3(1,0,0),dir)
  const pivot=group(joint)
  const inverse=joint.quaternion.clone().invert()
  const skinGeo=skin(12,18,(u,v)=>{
    const loc=from+u*(to-from)
    const x=(1-Math.cos(Math.PI*2*v))*.5
    const taper=.04+.96*Math.sqrt(Math.min(1,u*38,(1-u)*38))
    const up=Math.sign(.5-v)*.19*p.thickness*chord(loc)*(1-x)**.7*taper
    const camber=4*(p.camber??0)*t*(1-t)*chord(loc)
    const point=line(loc).sub(origin)
    point.y+=up-camber*x
    point.z+=chord(loc)*(1-t)*(.012+.988*x)
    return point.applyQuaternion(inverse).toArray()
  },p.wrap?foilUV(s,from,to,t,1):undefined)
  part(pivot,skinGeo,mat)
  return pivot
}
export function airplane(f:Wing,main:T.Group,m:Palette,spins:Spin[],surfaces:Surface[],wheels:Wheel[]){
  const body=group(main)
  const accent=m.accent.color.getStyle()
  const skinPaint=bodyWrap(f,accent),wingPaint=wings(f,accent)
  const l=f.length, r=f.span*.5, prop=f.engine==='prop',sport=f.id==='pattern',jet=f.engine==='jet',trainer=f.id==='trainer'
  const base=group(body)
  base.scale.setScalar(l)
  if(trainer||sport){
    hull(base,skinPaint,[
      [-.46,.028,.028,.005],[-.43,.055,.061,.003],[-.34,.068,.072,.01],[-.23,.074,.079,.004],[-.11,.079,.096,.006],
      [.02,.075,.101,.01],[.12,.066,.084,.015],[.32,.033,.049,.033],[.49,.014,.024,.048],[.53,.002,.003,.05],
    ],trainer?.63:.84)
    if(trainer) {
      hull(base,m.canopy,[[-.22,.052,.002,.076],[-.162,.074,.044,.098],[-.054,.076,.059,.107],[.064,.071,.055,.105],[.132,.063,.003,.086]],.45)
      for(const s of [-1,1]){
        rod(base,m.white,[s*.072,.07,-.197],[s*.07,.167,-.145],.006)
        rod(base,m.white,[s*.076,.065,-.038],[s*.076,.163,-.04],.005)
        rod(base,m.white,[s*.069,.071,.076],[s*.067,.161,.051],.007)
      }
      hull(base,m.accent,[[-.468,.033,.034,.006],[-.435,.057,.06,.004],[-.37,.067,.071,.006],[-.355,.068,.072,.007]],.7)
    }else{
      hull(base,m.canopy,[[-.26,.024,.003,.077],[-.164,.064,.061,.091],[-.07,.067,.084,.096],[.13,.042,.01,.098],[.23,.001,.002,.096]])

    }
    // Anti-glare panel follows the cowl. Fasteners and vent louvres are
    // visible on the onboard camera as well as in the hangar.
    const top=[[-.448,.055,.024],[-.414,.071,.033],[-.368,.079,.039],[-.302,.083,.042],[-.231,.085,.047]]
    const shade=paint(0x283342,.17,.66)
    const panelMat=sport?m.carbon:shade
    const spline=new T.CatmullRomCurve3(top.map(([z,y,w])=>new T.Vector3(w,y,z)))
    const station=(t:number,r:number)=>{
      const p=spline.getPoint(t)
      return new T.Vector3(r*p.x,p.y-r*r*.0057,p.z)
    }
    part(base,skin(28,12,(u,v)=>station(u,2*v-1).toArray()),panelMat)
    for(const sign of [-1,1]){
      cable(base,m.accent,.00142,...top.map(([z,y,w])=>[sign*w,y-.0054,z] as [number,number,number]))
      for(const at of [.12,.42,.72,.938]){
        const p=station(at,sign*.842)
        cylinder(base,m.steel,p.x,p.y,p.z,.00194,.0013,'y',.00159,8)
        cylinder(base,m.dark,p.x,p.y+.0007,p.z,.00091,.0003,'y',.00091,6)
      }
      for(let i=0;i<5;i++){
        const p=station(.31+i*.065,sign*.355)
        box(base,m.dark,p.x,p.y,p.z,.016,.0033,.0042,.001).rotation.z=-sign*.091
        box(base,m.steel,p.x,p.y+.0016,p.z+.001,.016,.00044,.001).rotation.z=-sign*.091
      }
      for(let i=0;i<3;i++){
        const z=-.406+i*.013
        box(base,m.dark,sign*.063,.016,z,.0027,.033,.0068,.001).rotation.x=-.3
      }
    }
    for(const sign of [-1,1]){
      ball(base,m.dark,.031*sign,.004,-.454,.017,.015,.009)
      ring(base,m.steel,.031*sign,.004,-.459,.013,.0011,'z')
    }
    ring(base,m.dark,0,.005,-.463,.032,.0023,'z')
    cylinder(base,m.steel,0,.005,-.463,.03,.027,'z')
    cylinder(base,m.dark,0,.005,-.49,.004,.05,'z',.029,32)
    const spinner=group(main,0,.005*l,-.479*l)
    spinner.rotation.x=-Math.PI/2
    spins.push(rotor(spinner,m.rubber,(sport?.153:.14)*l,2,.024*l,1))
  }else{
    // Supersonic-style pointed nose, separate engine nacelles and recessed fans.
    hull(base,skinPaint,[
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
    const frame=paint(0x2d3640,.27,.41)
    for(const side of [-1,1]){
      // Intake lips and louvres, flush access panels and canopy bow.
      cable(base,frame,.0029,[side*.043,.047,-.329],[side*.047,.069,-.247],[side*.041,.074,-.166],[side*.006,.079,-.078])
      cable(base,m.accent,.0031,[side*.029,.033,-.412],[side*.045,.057,-.306],[side*.054,.03,-.181])
      for(let i=0;i<7;i++){
        const z=.017+i*.018
        box(base,frame,side*.094,.037,z,.022,.004,.009,.0014).rotation.z=-side*.46
      }
      for(let i=0;i<3;i++){
        box(base,m.dark,side*.059,.057,.204+i*.012,.017,.003,.003,.001).rotation.z=-side*.71
      }
      rod(base,frame,[side*.029,.015,-.457],[side*.042,.02,-.402],.0018)
    }
    cable(base,frame,.0023,[-.044,.061,-.228],[-.028,.106,-.228],[0,.124,-.228],[.028,.106,-.228],[.044,.061,-.228])
    cylinder(base,m.steel,0,-.011,-.539,.002,.055,'z',.0016,10)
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
  const plan:WingPlan={wrap:true,hinge:.761,root:(trainer?-.188:sport?-.16:jet?-.155:-.131)*l,span:r,
    chord:(trainer?.254:sport?.242:jet?.386:.362)*l,tip:f.tip,sweep:(trainer?.017:sport?.086:jet?.287:.222)*l,
    rise:trainer?.063*r:.019*r,thickness:prop?.135:.086,camber:trainer?.022:.003}
  for(const s of [-1,1]){
    const wing=group(body,0,rootHeight,0)
    foil(wing,wingPaint,plan,s)
    panel(body,plan,s,rootHeight,0,.166,wingPaint)
    const flap=panel(main,plan,s,rootHeight,.168,.479,wingPaint)
    const roll=panel(main,plan,s,rootHeight,.482,.936,wingPaint)
    panel(body,plan,s,rootHeight,.937,1,wingPaint)
    surfaces.push({pivot:flap,control:'flap',sign:1},{pivot:roll,control:'z',sign:-s})
    for(const pos of [.245,.39,.553,.77,.869]){
      const cc=plan.chord*(1+(plan.tip-1)*pos)
      const chordAt=plan.root+plan.sweep*pos+cc*.76
      const x=s*r*pos,y=rootHeight+plan.rise*pos
      box(body,m.steel,x,y,chordAt,r*.018,.009*l,.021*l,.002)
      if(pos===.245||pos===.553){
        box(body,m.dark,x,y-.037*cc,chordAt-.18*cc,.032*r,.026*cc,.112*cc,.002)
        rod(body,m.steel,[x,y-.049*cc,chordAt-.13*cc],[x,y-.064*cc,chordAt+.04*cc],.0016*l)
        box(body,m.dark,x,y-.034*cc,chordAt+.04*cc,.003*l,.072*cc,.013*l,.001)
      }
    }
    ball(wing,s>0?m.starboard:m.port,s*r*.988,plan.rise,plan.root+plan.sweep+plan.chord*plan.tip*.32,.008*l,.008*l,.014*l)
    if(trainer){
      for(const z of [-.15,.017])rod(body,m.steel,[s*.063*l,-.049*l,-.018*l],[s*r*.67,rootHeight+plan.rise*.67-.008,z*l],.004*l)
    }
    const tail=group(base,0,prop?.059:.009,.35)
    const plan2:WingPlan={hinge:.688,root:-.036,span:prop?.231:.178,chord:.149,tip:.47,sweep:prop?.04:.089,rise:prop?0:-.021,thickness:.089}
    foil(tail,m.white,plan2,s)
    foil(tail,m.accent,plan2,s,.66,1,.001)
    foil(tail,m.dark,plan2,s,.57,.64,.001)
    const elevatorMount=group(main,0,(prop?.059:.009)*l,.35*l)
    elevatorMount.scale.setScalar(l)
    const elevator=panel(elevatorMount,plan2,s,0,0,1,m.accent)
    surfaces.push({pivot:elevator,control:'x',sign:-1})
    if(s>0||jet){
      const fin=group(base,jet?s*.06:0,prop?.054:.017,.308)
      fin.rotation.z=jet?s*1.26:Math.PI/2
      const vertical:WingPlan={hinge:.714,root:-.04,span:prop?.218:.186,chord:.226,tip:.33,sweep:prop?.096:.142,rise:0,thickness:.083}
      foil(fin,m.accent,vertical,jet?s:1)
      foil(fin,m.dark,vertical,jet?s:1,.58,.7,.001)
      foil(fin,m.white,vertical,jet?s:1,.71,.78,.001)
      const hinge=group(main,jet?s*.06*l:0,(prop?.054:.017)*l,.308*l)
      hinge.rotation.z=fin.rotation.z
      hinge.scale.setScalar(l)
      const rudder=panel(hinge,vertical,jet?s:1,0,.015,1,m.accent)
      surfaces.push({pivot:rudder,control:'y',sign:jet?s:1})
      rod(base,m.dark,[jet?s*.114:0,.183,.403],[jet?s*.117:0,.208,.41],.002)
    }
    const x=s*r*(prop?.248:.204),z=(sport?-.178:.066)*l
    gear(x,z,(prop?.039:.03)*l)
  }
  function gear(x:number,z:number,rad:number){
    const h=rad-f.clearance
    const pivot=new T.Vector3(x*.21,-.038*l,z*.59)
    const mount=group(main)
    mount.position.copy(pivot)
    const moving=group(mount)
    const offset=group(moving,-pivot.x,-pivot.y,-pivot.z)
    const tyre=group(offset,x,h,z)
    const strut=group(offset)
    const stowed=new T.Quaternion().setFromUnitVectors(
      new T.Vector3(x,h,z).sub(pivot).normalize(),
      new T.Vector3(-Math.sign(x)*.16,-.016,x===0?-1:1).normalize()
    )
    wheels.push({moving,tyre,stowed,radius:rad,speed:0})
    rod(strut,m.steel,[x*.21,-.038*l,z*.59],[x,h,z],.006*l)
    rod(strut,m.dark,[x*.28,-.032*l,z*.64+.034*l],[x,h+.019*l,z+.003*l],.003*l)
    if(!prop){
      rod(strut,m.white,[x*.21,-.038*l,z*.59],[x*.76,-.029*l+h*.54,z*.81],.0089*l)
      const side=x<0?-1:1
      box(strut,m.accent,x*.68+side*.009*l,h*.68,z*.88,.006*l,.059*l,.033*l,.002*l).rotation.z=-side*.37
      cable(strut,m.dark,.0013*l,[x*.26,-.041*l,z*.61],[x*.75,h*.72,z*.84],[x+side*rad*.3,h,z])
    }
    ring(tyre,m.rubber,0,0,0,rad*.76,rad*.24,'x')
    cylinder(tyre,m.steel,0,0,0,rad*.58,rad*.47,'x')
    cylinder(tyre,m.dark,0,0,0,rad*.19,rad*.55,'x')
    for(const dir of [-1,1]){
      const dx=dir*rad*.242
      ring(tyre,m.dark,dx,0,0,rad*.421,rad*.033,'x')
      for(let j=0;j<6;j++){
        const a=j*Math.PI/3
        cylinder(tyre,m.steel,dx+dir*rad*.014,Math.sin(a)*rad*.335,Math.cos(a)*rad*.335,rad*.049,rad*.055,'x',rad*.049,6)
      }
    }
    batch(tyre);batch(strut)
    if(sport)ball(body,m.white,x,h+.012*l,z,rad*.4,rad*.89,rad*1.67)
  }
  if(!sport)gear(0,-l*.283,l*.029)
  else gear(0,l*.445,l*.018)
  batch(body)
}
