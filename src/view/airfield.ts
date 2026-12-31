import * as T from 'three'
import { random } from '../sim/math'
import type { Scenery } from './props'

function panel(s:Scenery,tex:string,color:string,w:number,d:number,x:number,y:number,z:number,rx:number,ry=0,repeat=6){
  const map=s.resources.texture(tex)
  const mat=new T.MeshStandardMaterial({map,color,roughness:.79,side:T.DoubleSide})
  if(s.quality!=='low'&&['metal_plate','hangar_concrete_floor','concrete_wall_004','corrugated_iron_02','asphalt_02'].includes(tex)){
    mat.normalMap=s.resources.texture(tex+'-normal')
    mat.normalScale.setScalar(tex==='asphalt_02'?.74:tex==='hangar_concrete_floor'?.62:.83)
    mat.roughnessMap=s.resources.texture(tex+'-rough')
    mat.roughness=tex==='hangar_concrete_floor'?.68:1
    mat.metalness=tex==='metal_plate'||tex==='corrugated_iron_02'?.53:.04
  }
  // Put repeats in geometry. Cloning a map before the image arrives can
  // leave a blank panel and duplicates mip chains on some backends.
  const geometry=new T.PlaneGeometry(w,d)
  const uv=geometry.attributes.uv
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*w/repeat,uv.getY(i)*d/repeat)
  const plane=new T.Mesh(geometry,mat)
  plane.rotation.set(rx,ry,0)
  plane.position.set(x,y,z)
  plane.receiveShadow=true
  s.add(plane)
  return plane
}

function sign(s:Scenery,label:string,x:number,y:number,z:number,w:number,h:number,yaw:number,bg='#182633',ink='#d2ff2c',flat=false){
  const c=document.createElement('canvas')
  c.width=1024;c.height=256
  const ctx=c.getContext('2d')!
  if(bg){
    ctx.fillStyle=bg;ctx.fillRect(0,0,1024,256)
    ctx.fillStyle=ink
    for(let i=0;i<4;i++){
      ctx.beginPath()
      ctx.moveTo(i*52,256);ctx.lineTo(i*52+91,0);ctx.lineTo(i*52+116,0);ctx.lineTo(i*52+25,256)
      ctx.fill()
    }
  }
  ctx.fillStyle=ink;ctx.textAlign='center';ctx.font='italic 1000 190px sans-serif'
  ctx.fillText(label,bg?641:512,198,bg?692:1010)
  const map=new T.CanvasTexture(c)
  map.anisotropy=8;map.colorSpace=T.SRGBColorSpace
  const p=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map,transparent:true,alphaTest:.15,toneMapped:false}))
  p.position.set(x,y,z)
  p.rotation.y=yaw
  if(flat)p.rotateX(-Math.PI/2)
  s.add(p)
}
function stripe(s:Scenery,c:string,x:number,z:number,w:number,d:number,angle=0){
  s.block(c,x,.009,z,w,.009,d,'lit',angle)
}
function pad(s:Scenery,x:number,z:number,r:number,c:string){
  const g=new T.RingGeometry(r*.93,r,56)
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial({color:c}))
  mesh.rotation.x=-Math.PI/2;mesh.position.set(x,.021,z);s.add(mesh)
  for(const dir of [-1,1]) stripe(s,c,x+dir*r*.29,z,r*.14,r*.97)
  stripe(s,c,x,z,r*.59,r*.12)
}
function arrow(s:Scenery,x:number,z:number,c:string,yaw=0){
  stripe(s,c,x,z,.22,1.76,yaw)
  for(const dir of [-1,1])stripe(s,c,x+.36*dir*Math.cos(yaw)-Math.sin(yaw)*.66,
    z-.66*Math.cos(yaw)-.36*dir*Math.sin(yaw),.219,1.2,dir*.72+yaw)
}
export function airfield(s:Scenery){
  const p=s.site.place,rng=random(14281)
  const yellow='#ffc542',white='#ebebdf',steel='#536378'
  const b=s.block.bind(s),beam=s.beam.bind(s)
  if(p.indoor){
    const car=p.id==='garage',w=p.half,d=p.depth,h=p.ceiling
    const cool=car?'#27d4ee':'#d3fa34',warm=car?'#ff4f8d':yellow
    panel(s,'hangar_concrete_floor',car?'#8994aa':'#dbdee4',2*w,d*2,0,0,0,-Math.PI/2,0,9)
    panel(s,car?'concrete_wall_004':'corrugated_iron_02',car?'#455b75':'#9eafbc',w*2,2*d,0,h,0,Math.PI/2,0,12)
    for(const side of [-1,1]){
      const x=side*w,z=side*d
      panel(s,'concrete_wall_004',car?'#999baa':'#d7dfdc',2*w,h,0,h*.5,z,0,side<0?0:Math.PI,8)
      panel(s,car?'concrete_wall_004':'corrugated_iron_02',car?'#8495a5':'#b9c6c9',d*2,h,x,h*.5,0,0,-side*Math.PI/2,7)
      for(const y of [.34,1.37]){
        b(side>0?cool:warm,x-side*.04,y,0,.12,.15,d*2,'shine')
        b(side<0?cool:warm,0,y,z-side*.04,w*2,.15,.12,'shine')
      }
      if(!car){
        panel(s,'metal_plate','#728090',14,6.5,0,3.25,z-side*.12,0,side<0?0:Math.PI,4)
        for(let i=-5;i<=5;i++)b(steel,i*1.31,3.2,z-side*.16,.055,6.5,.1)
        sign(s,side<0?'SOAR FPV':'HANGAR 00',0,7.85,z-side*.22,14,2.42,side<0?0:Math.PI)
        for(let i=-3;i<=3;i++){
          const a=8.2*i
          b('#ccedff',x-side*.185,8.8,a,.12,3.3,5.6,'shine')
          for(let j=-1;j<=1;j++)b('#324254',x-side*.27,8.8,a+j*2.7,.14,3.6,.14)
          b('#344658',x-side*.25,8.8,a,.15,.125,5.7)
        }
        for(let i=-2;i<=2;i++)b('#fffcda',i*7.8,10.85,z-side*.15,6,1.62,.12,'shine')
        for(let i=-1;i<=1;i++)sign(s,'BAY 0'+(i+2),x-side*.29,5.5,i*22,5.2,1.38,-side*Math.PI/2,'#273443','#efbc3f')
      }else{
        sign(s,side<0?'B3 / NORTH':'B3 / SOUTH',0,2.65,z-side*.15,8.65,1.61,side<0?0:Math.PI,'#142134',side<0?cool:warm)
        for(let i=-2;i<=2;i++){
          sign(s,'P 0'+(i+3),x-side*.14,2.6,i*16,4.7,1.22,-side*Math.PI/2,'#162234',side<0?cool:warm)
          b(side<0?cool:warm,x-side*.2,3.84,i*16,.12,.13,13.6,'shine')
        }
      }
      stripe(s,car?white:yellow,side*3.1,0,.14,d*2)
      for(let j=-4;j<=4;j++){
        const z=j*7.3
        for(let row=0;row<3;row++)stripe(s,'#f6e7c6',side*(7.2+row*6.3),z,5.45,.092)
        for(let i=0;i<9;i++)stripe(s,side<0?cool:warm,side*3.65,z+i*.35-1.35,.125,.77,side*.71)
      }
      for(let i=0;i<6;i++){
        const x=side*(2+i*1.25)
        beam(i%2?'#a3352f':'#687d91',[x,h-.45,-d],[x,h-.45,d],i%2?.135:.23,'lit',true)
      }
      for(let j=-3;j<=3;j++){
        const x=side*(car?12:15)
        arrow(s,x,j*8,white,side<0?Math.PI:0)
      }
    }
    for(let j=-4;j<=4;j++){
      const z=j*d*.22
      b(steel,0,h-.44,z,w*2,.55,.42)
      if(!car){
        b(steel,0,h-2.19,z,w*2,.2,.18)
        for(let i=0;i<14;i++)beam(steel,[-w+i*3,h-(i%2?.45:2.18),z],[-w+3+i*3,h-(i%2?2.18:.45),z],.16)
      }
      for(let i=-2;i<=2;i++){
        const x=i*(car?9:8)
        b('#263141',x,h-(car?.68:2.46),z,.67,.16,3.84)
        b(car?(j%2?'#9de3ff':'#e3d5fc'):'#fff9dc',x,h-(car?.78:2.56),z,.46,.097,3.64,'shine')
      }
    }
    if(car)for(let i=-3;i<=3;i++){
      const x=i*6.4
      for(let j=-13;j<=13;j++)stripe(s,'#afb6c8',x,j*2.91,.11,2.52)
    }
    for(let i=-2;i<=2;i++)arrow(s,0,i*9-1,white)
    pad(s,0,d-5,1.62,yellow)
    return
  }

  if(p.id==='docks'||p.id==='metro'){
    const dock=p.id==='docks'
    const w=dock?459:5400,d=dock?732:5400,x=dock?165.5:0
    panel(s,dock?'concrete_wall_004':'asphalt_02',dock?'#a8a29e':'#556579',w,d,x,0,0,-Math.PI/2,0,26)
    if(dock){
      b('#6a6971',x,-3.02,0,w,6,d)
      for(let j=-27;j<=27;j++){
        b('#dce3df',-60,.028,j*13,1.18,.048,9)
        b(j%2?'#485660':'#e8b433',-63.68,.29,j*13,.51,.63,13)
        for(const x of [-52,-48])b('#313b46',x,.037,j*13,.29,.074,13)
        for(const x of [-21,25,134])b('#ece5c2',x,.026,j*13,.2,.042,6)
      }
    }
    else{
      for(let k=-13;k<=13;k++){
        const avenue=k*58+29
        b('#293544',avenue,.004,0,14,.009,1720)
        for(let j=-13;j<=13;j++){
          const z=61*j
          if(k===0){
            if(Math.abs(z+30.5)<160){
              for(const side of [-1,1])b('#293544',side*411,.009,z+30.5,768,.01,11.4)
            }else b('#293544',0,.009,z+30.5,1590,.01,11.4)
          }
          const length=44.1
          for(const sign of [-1,1]){
            b('#778391',avenue+sign*6.94,.17,z,.29,.33,length+3)
            b('#69675c',avenue+sign*6.06,.02,z,.13,.01,length)
            b('#d69646',avenue+sign*.145,.022,z,.078,.012,length,'shine')
            const x=avenue+sign*5.94,offset=z+sign*15
            if((j+k)%2===0){
              s.round('#586573',x,3.57,offset,.088,7.14)
              b('#ffc779',x-sign*.61,7.14,offset,1.41,.18,.35,'shine')
            }
          }
          for(let m=-6;m<=6;m++){
            b('#adb1a7',avenue+m*.92,.022,z+22,.51,.01,2.36)
          }
        }
      }
    }
  }
  if(p.id==='islands'||p.id==='docks'){
    const z=p.id==='islands'?-338:458
    for(const sign of [-1,1]){
      for(const k of [-1,1]){
        for(let i=1;i<=8;i++){
          const x=168*sign
          beam('#d6cbb2',[x,89-i*.65,z+k*8],[x+sign*i*18.5,33,z+k*8],.32,'lit',true)
          beam('#c8c5b4',[x,89-i*.65,z+k*8],[x-sign*i*18.5,33,z+k*8],.32,'lit',true)
        }
      }
    }
  }
  // Asphalt layers, piano keys, alternating edge lights and threshold numbers.
  panel(s,'asphalt_02','#999899',17.5,310,0,.006,0,-Math.PI/2,0,9)
  for(const side of [-1,1])panel(s,'hangar_concrete_floor','#a59e92',17.5,144,side*17.5,.004,-34,-Math.PI/2,0,8)
  for(const side of [-1,1]){
    stripe(s,white,side*7.91,0,.17,303)
    stripe(s,yellow,side*8.38,0,.066,305)
    for(let j=-15;j<=15;j++){
      const z=j*9.75
      b('#bebaab',9*side,.085,z,.17,.17,.17)
      b(Math.abs(z)>139?'#fe7455':'#a9e2ff',9*side,.2,z,.14,.085,.14,'shine')
    }
    for(let i=-5;i<=5;i++)if(i)stripe(s,white,i*1.29,side*145,.79,9)
    sign(s,side>0?'36':'18',0,.023,side*132,5.7,5.86,side>0?0:Math.PI,'',white,true)
    for(const x of [-5,5])stripe(s,white,x,side*104,1.38,9)
    for(let i=0;i<14;i++)stripe(s,yellow,-12.3,side*8*i,5.5,.085)
    for(const z of [-98,-44,54,95])sign(s,'A'+(Math.abs(z)%4+1),side*11,.52,z,2.4,.88,side<0?.44:-.44,'#101514','#ffdd47')
  }
  for(let j=-11;j<=11;j++) stripe(s,white,0,j*11,.23,5.36)
  for(let j=-4;j<=4;j++){
    const z=15+j*31
    for(const side of [-1,1])stripe(s,'#3e4144',side*(1.25+rng()*.53),z,.078+rng()*.16,4+rng()*16)
  }
  pad(s,0,32,1.33,yellow)
}
