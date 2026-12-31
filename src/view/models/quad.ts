import * as T from 'three'
import { ball, batch, box, cable, cylinder, decal, group, paint, ring, rod, rotor, type Palette, type Spin } from './parts'
import type { Quad } from '../../sim/fleet'
import { DEG } from '../../sim/math'

export function quad(frame:Quad,main:T.Group,m:Palette,spinners:Spin[]) {
  // Work in real metres. The electronics stack stays the same size on 5" and 7".
  const long=frame.prop===7, mini=!!frame.guarded
  const r=frame.prop*.0127,f=group(main),h=mini?.024:.033
  const wid=frame.span*(long?.325:.354),depth=Math.sqrt((frame.span/2)**2-wid**2)
  const body=long?.177:mini?.094:.145
  const deck=mini?.038:.046
  const green=paint(0x145943,.33,.39),copper=paint(0xd27038,.62,.34)
  const prop=paint(frame.paint,.19,.24)
  prop.transparent=true;prop.opacity=mini?.83:.75
  const motor=mini?.011:long?.017:.014
  for(const sign of [-1,1])for(const dir of [-1,1]){
    const x=wid*sign,z=depth*dir
    const len=Math.hypot(x,z)
    const arm=group(f,x*.5,-.006,z*.5)
    arm.rotation.y=Math.atan2(x,z)
    box(arm,m.carbon,0,0,0,motor*1.55,.006,len+.009,.002)
    box(arm,m.dark,0,.0035,len*.13,.014,.002,len*.18,.001)
    for(let i=-1;i<=1;i++)rod(arm,i===1?m.red:m.rubber,[i*.003,.004,-.39*len],[i*.003,.005,.39*len],.00125)
    for(const at of [.18,.34])box(arm,m.rubber,0,.001,len*(at-.04),motor*1.61,.012,.004,.0013)
    if(mini){
      ring(f,m.accent,x,.019,z,r+.004,.003)
      ring(f,m.dark,x,.004,z,r+.004,.0025)
      const duct=paint(frame.paint)
      const rim=new T.Mesh(new T.CylinderGeometry(r+.004,r+.004,.015,40,1,true),duct)
      rim.position.set(x,.011,z);f.add(rim)
      for(let j=0;j<4;j++){
        const a=j*Math.PI/2
        rod(f,m.dark,[x,-.004,z],[x+Math.sin(a)*(r+.003),.004,z+Math.cos(a)*(r+.003)],.0018)
      }
    }
    cylinder(f,m.accent,x,-.009,z,motor*1.17,.011)
    cylinder(f,m.rubber,x,-frame.clearance*.64,z,motor*.5,frame.clearance*.72)
    cylinder(f,m.dark,x,.001,z,motor,.013)
    cylinder(f,copper,x,.006,z,motor*1.016,.005)
    for(let j=0;j<10;j++){
      const a=j*Math.PI/5
      box(f,m.dark,x+motor*Math.sin(a),.006,z+motor*Math.cos(a),.001,.006,.003).rotation.y=a
    }
    cylinder(f,m.dark,x,.011,z,motor*1.06,.006,'y',motor*.68)
    ring(f,m.gold,x,.012,z,motor*.8,.00065)
    const head=group(main,x,.016,z)
    const spin=rotor(head,prop,r,3,r*.23,sign*dir)
    spinners.push(spin)
    cylinder(f,m.dark,x,.018,z,.005,.008,'y',.005,6)
    cylinder(f,m.steel,x,.022,z,.0027,.0017)
    if(!mini){
      box(f,m.accent,x,-frame.clearance*.62,z,.018,frame.clearance*.53,.017,.005)
      box(f,m.rubber,x,-frame.clearance+.005,z,.018,.011,.017,.003)
    }
  }
  for(const y of [-.003,h]){
    box(f,m.carbon,0,y,0,deck,.004,body,.003)
    for(const x of [-1,1])for(let i=0;i<4;i++){
      const z=body*(i/3-.5)*.84
      cylinder(f,m.steel,x*(deck/2-.004),y+.0021,z,.0027,.002,'y',.0026,8)
      cylinder(f,m.dark,x*(deck/2-.004),y+.0032,z,.0011,.00034,'y',.0011,6)
      if(y<0)cylinder(f,i===0?m.accent:m.gold,x*(deck/2-.004),h*.5,z,.0027,h)
    }
  }
  for(let i=0;i<3;i++){
    box(f,i===1?green:m.dark,0,.004+i*.007,.001,deck*.91,.0032,deck*.94)
    for(let j=-3;j<=3;j++){
      for(const sign of [-1,1])box(f,m.gold,sign*deck*.465,.004+i*.007,j*.0041,.003,.002,.002)
    }
  }
  box(f,m.dark,0,.011,body*.31,deck*.82,.018,body*.28,.004)
  for(let i=0;i<7;i++)box(f,m.steel,0,.022,body*.23+i*.003,.033,.002,.0016)
  const cam=group(f,0,h*.56,-body*.46)
  cam.rotation.x=frame.tilt*DEG
  box(cam,m.dark,0,0,0,.024,.024,.02,.004)
  for(const sign of [-1,1]){
    box(cam,m.accent,.0145*sign,0,0,.005,h+.008,.027,.003)
    cylinder(cam,m.steel,sign*.0175,0,0,.003,.002,'x')
  }
  cylinder(cam,m.rubber,0,0,-.012,.0115,.012,'z')
  ring(cam,m.steel,0,0,-.018,.009,.0007,'z')
  ball(cam,m.glass,0,0,-.018,.0085,.0085,.004)
  ball(cam,m.led,-.0025,.003,-.0217,.0009,.0007,.00032)
  const zbat=body*.075,bl=long?.132:mini?.061:.081,bw=long?.059:mini?.031:.041,bh=long?.058:mini?.027:.039
  const bat=group(f,0,h+bh*.5+.004,zbat)
  box(bat,m.rubber,0,0,0,bw,bh,bl,.005)
  for(const sign of [-1,1]){
    box(bat,m.dark,0,0,sign*(bl*.5-.002),bw+.0005,bh+.001,.007,.002)
    box(bat,m.accent,0,bh*.5+.0005,sign*bl*.301,bw*.87,.001,bl*.063)
    const z=sign*bl*.203
    box(bat,m.carbon,0,-.003,z,bw+.003,bh+.011,.009,.002)
  }
  decal(bat,long?'ATLAS':mini?'MICA':'VOLT','#f4f6f7',0,bh*.5+.0011,0,bw*.93,bl*.23)
  for(const sign of [-1,1]){
    cable(f,sign<0?m.red:m.rubber,.0022,[sign*.006,h+bh*.45,zbat+bl*.49],[sign*.006,h+bh*.39,body*.54+.007],[sign*.006,h+.002,body*.59],[sign*.006,.012,body*.43])
    rod(f,m.dark,[sign*.013,h*.69,body*.43],[sign*.031,h+.041,body*.65],.00195)
    rod(f,m.accent,[sign*.029,h+.034,body*.625],[sign*.035,h+.054,body*.684],.0046)
  }
  box(f,m.gold,0,h+.009,body*.57,.015,.011,.009,.002)
  box(f,m.led,0,.008,body*.502,.024,.004,.002)
  batch(f)
}
