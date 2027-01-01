"""Rebuild AURA and OmniNxt GLBs using the companion Blender workshop.
All dimensions are millimetres. +Y is forward. The propellers are animated
in Three.js. OmniNxt is based on the open HKUST platform BOM, reference
photography and system drawings. See docs/assets.md for sources.
"""
from pathlib import Path
import sys
import json
from math import cos, sin, pi, sqrt, tau, atan2, copysign
from workshop import Model, material, surfaces, solid, axis, orient, BOTH, RX, RY, ZERO
import bpy
from mathutils import Vector, Euler, Quaternion

surfaces.update({
    'Pearl':('bbc2c9',.21,.34), 'Lid':('dce0e5',.13,.31),
    'Insulator':('ece2cb',.06,.54), 'Basalt':('545963',.26,.44),
    'Sensor glass':('111d32',.48,.09), 'Ring light':('3af9f1',.21,.24),
    'Ruby':('cd2640',.35,.16), 'Board':('182f2e',.24,.46),
    'Ribbon':('c78b38',.47,.39), 'Jetson':('202526',.39,.46)
})

def shell(d,mat,stations,n=36,p=.68):
    # (longitudinal station, width, height, centre z)
    def ease(a):
        return copysign(abs(a)**p,a)
    vs=tuple((w*ease(cos(tau*i/n))*.5,y,z+h*ease(sin(tau*i/n))*.5)
             for y,w,h,z in stations for i in range(n))
    faces=[]
    for k in range(len(stations)-1):
        for i in range(n):
            j=(i+1)%n
            faces.append((k*n+i,k*n+j,k*n+j+n,k*n+i+n))
    faces += [tuple(range(n)),tuple(reversed(range(len(vs)-n,len(vs))))]
    d.add(mat,solid(vs,tuple(faces)))

def lens(d,point,direction,r,bubble=False):
    p=Vector(point)
    v=Vector(direction).normalized()
    a=axis(ZERO,direction)
    def at(z):return p+z*r*v
    d.lathe('Graphite',p,[(1.04*r,-r*.78),(1.12*r,-r*.63),(1.12*r,-r*.18),(r,-r*.04),(.87*r,.04*r)],32,a)
    for i in range(4):
        d.torus('Black',at(-.55+.077*i),r*1.117,r*.021,32,a)
    d.torus('Titanium',at(-.01),r*.933,r*.037,32,a)
    d.cyl('Black',at(.013),r*.916,r*.083,32,a)
    d.torus('Lens AR',at(.06),r*.737,r*.027,32,a)
    d.lathe('Sensor glass',at(.046),[(r*.71,0),(r*.67,.09*r),(r*.56,.18*r),(.26*r,.22*r),(.07*r,.225*r)],32,a)
    if bubble:
        d.lathe('Lens',at(.047),[(r*.73*cos(i*pi/18),r*.67*sin(i*pi/18)) for i in range(10)],32,a)
        d.torus('Lens AR',at(.294),r*.68,r*.017,32,a)
    else:
        d.torus('Lens',at(.165),.45*r,.12*r,32,a)
        d.cyl('Black',at(.231),r*.28,.023*r,32,a)
    d.cyl('Lens AR',at(.32 if not bubble else .6)+orient(a)@Vector((-.27*r,.25*r,0)),r*.079,.012*r,12,a)

def motor(d,x,y,z,r,reverse=False):
    up=-1 if reverse else 1
    def pos(h):return (x,y,z+h*up)
    q=(pi,0,0) if reverse else ZERO
    d.lathe('Graphite',pos(0),[(r*.75,-19),(r,-17),(r,-13),(r*.89,-12),(r*.888,-8),(r,-7),(r,-3),(r*.84,-1),(r*.4,-.67)],28,q)
    d.torus('Titanium',pos(-6.6),r,.35,28)
    d.torus('Copper',pos(-10),r*.89,1.14,28)
    for j in range(12):
        a=j*tau/12
        q0=Euler((0,0,a))
        d.box('Graphite',(x+r*.94*cos(a),y+r*.94*sin(a),z-up*9.9),(1,1.4,6),.26,q0)
        d.box('Black',(x+r*.63*cos(a),y+r*.63*sin(a),z-up*1.3),(r*.37,1.43,1.14),.4,q0)
    d.cyl('Black',pos(0),5.2,3.3,24,bevel=.35)
    d.cyl('Titanium',pos(3),2.1,3,12,bevel=.39)
    d.screw(pos(5),1.81,q)

def aura(d):
    d.group='Flight deck'
    # Sculpted two-piece folded shell, battery pod, side sensors and cooling fins.
    shell(d,'Pearl',[(-112,60,20,-3),(-104,77,37,1),(-65,86,46,0),(4,91,53,0),(51,95,56,0),(84,94,46,6),(100,89,32,12),(110,76,22,16),(116,48,13,19)])
    shell(d,'Basalt',[(-102,66,6,-12),(-76,72,17,-16),(-20,80,24,-19),(51,81,24,-19),(83,62,9,-13)])
    shell(d,'Lid',[(-110,64,19,12),(-98,75,31,14),(-43,80,37,16),(8,79,36,17),(39,72,28,15),(45,59,15,12)])
    d.box('Basalt',(0,-111,6),(54,6,27),2)
    d.box('Black',(0,-115,9),(38,4,13),1.8)
    d.box('Graphite',(0,-117,9),(21,3,6),1.2)
    d.box('Steel',(0,-118,9),(13,1.4,3),.5)
    d.cyl('Pearl',(0,-40,34),9.8,2.5,36,bevel=.9)
    d.torus('Basalt',(0,-40,35),8,.52,40)
    for i in range(4):d.box('Signal',((i-1.5)*4.1,-22,34.77),(2.6,2.5,1),.42)
    d.label('Basalt','A U R A',(0,12,35.05),8)
    d.box('Graphite',(0,99,27),(46,19,7),3)
    d.box('Sensor glass',(0,106,27),(43,9,5),2)
    for sx in BOTH:
        d.box('Black',(sx*41,-40,7),(5,53,11),2.2)
        for i in range(9):
            d.box('Pearl',(sx*44.2,-60+5*i,7),(3,3,9),.73,(.19,0,0))
        for sy in BOTH:
            d.group=f'Arm {sx:+} {sy:+}'
            mx=365*.36*sx
            my=sqrt(182.5**2-(365*.36)**2)*sy
            root=(sx*38,sy*59,7 if sy>0 else -8)
            end=(mx,my,19)
            d.cyl('Basalt',root,14.8,26,24,bevel=2)
            d.cyl('Pearl',root,14.4,21,28,bevel=2)
            d.bar('Pearl',root,end,21,16,4.7)
            d.bar('Lid',(root[0],root[1],root[2]+6),(mx,my,24),19.7,8.3,3)
            d.cyl('Pearl',end,16.2,25,32,bevel=4.6)
            d.cyl('Lime',(mx,my,14),16.35,2,36,bevel=.5)
            d.cyl('Rubber',(mx,my,29),14.3,5.5,32,bevel=1)
            motor(d,mx,my,36,13.5)
            lamp=(mx+sx*10,my+sy*4,8)
            d.box('Signal' if sy>0 else 'Ruby',lamp,(9,13,6),2)
            d.bar('Pearl',(mx,my,11),(mx+sx*7,my+sy*6,-52),11,12,3)
            d.box('Rubber',(mx+sx*7,my+sy*6,-54),(13,18,6),2.4)
            if sy>0:
                d.bar('Lime',(mx*.75,my*.75,25),(mx*.78,my*.78,25.4),23,9,1.4)
            for i in BOTH:
                d.screw((mx+sx*i*10,my,18),1.8)
        d.group='Surround sensors'
        for y,ny in ((102,1),(-92,-1)):
            pos=(34*sx,y,15)
            d.box('Graphite',pos,(22,18,22),5)
            lens(d,(39*sx,y+ny*7,16),(.46*sx,ny,.15),8.1)
        d.box('Graphite',(sx*46.3,43,13),(4,21,14),1.7)
        lens(d,(sx*50,44,14),(sx,0,.1),5.6)
        lens(d,(sx*21,23,-31),(0,0,-1),7.4)
        d.screw((sx*29,56,24),1.74)
        d.screw((sx*25,-77,-21),1.7,(pi,0,0))
        d.box('Rubber',(sx*28,-79,-27),(10,18,6),2.1)
    # Recessed gimbal grommets, roll cage, stacked wide and telephoto objectives.
    d.group='Gimbal'
    d.cyl('Rubber',(0,84,-14),16,16,32,bevel=1)
    d.cyl('Graphite',(0,89,-20),16,14,32,bevel=1.7)
    for side in BOTH:
        d.bar('Basalt',(side*12,85,-19),(side*24,105,-31),8.3,7,1.8)
        d.cyl('Titanium',(side*24,109,-31),11,6,30,RY,bevel=.75)
        d.cyl('Graphite',(side*27,109,-31),8,3,30,RY)
    d.box('Graphite',(0,112,-27),(43,33,49),7,segments=5)
    d.box('Black',(0,126.5,-27),(39,10,46),4)
    lens(d,(0,135,-35),(0,1,0),12)
    lens(d,(0,135,-14),(0,1,0),6.7)
    d.box('Lime',(14,131,-13),(2,2,7),.35)

def omni(d):
    # Joint centres and lens extrinsics are measured relative to the CG.
    # The game and Blender share this data. The housings are made here.
    rig=json.loads((Path(__file__).resolve().parents[1]/'src/sim/omninxt.json').read_text())
    x,y,z=rig['motorX'],rig['motorZ'],rig['hubY']
    guard=rig['width']*.5-x
    d.group='Cage'
    for i in (-30,-25,35):
        d.box('Carbon',(0,0,i),(85,93,2.65),1.1)
    for sx in BOTH:
        for sy in BOTH:
            mx,my=sx*x,sy*y
            d.group=f'Duct {sx:+} {sy:+}'
            d.bar('Carbon',(sx*19,sy*18,-24),(mx,my,-23),13,4.45,.9)
            d.cyl('Carbon',(mx,my,-22.4),12.4,4,30,bevel=1)
            motor(d,mx,my,z,10.9,True)
            d.tube('Graphite',(mx,my,-43.5),guard-.6,1.55,11,88)
            d.tube('Lime',(mx,my,-44.3),guard-.3,.7,6,88)
            d.torus('Signal',(mx,my,-46.3),guard-.7,.7,88)
            for t in (sx*1.15,sx*2.37):
                v=(mx+sx*(guard-1)*cos(t),my+sy*(guard-1)*sin(t),-39)
                d.bar('Black',(mx,my,-25.8),v,3.8,3.1,.45)
            d.cyl('Rubber',(mx,my,rig['ground']+1.7),6.3,3.4,20,bevel=.6)
            for th in (0,.75,1.5,2.25,3.14,4.71):
                px,py=mx+(guard-1.1)*cos(th),my+(guard-1.1)*sin(th)
                d.box('Black',(px,py,-43.5),(3.05,5.3,11.4),.7,(0,0,th))
            # Wide foam landing segments, moulded vents and stacked rims.
            for t in (.27,.54,.81,1.08,1.35):
                th=atan2(sy*sin(t),sx*cos(t))
                pad=Vector((mx+cos(th)*(guard-.9),my+sin(th)*(guard-.9),-47.5))
                d.box('Rubber',pad,(2.7,8.7,5.7),1.,(0,0,th))
                d.box('White',pad+Vector((cos(th)*.6,sin(th)*.6,3.5)),(1.45,6.6,.57),.22,(0,0,th))
            for i in range(3):
                d.wire('Nylon',[(mx+s*2,my+i,-28) for s in [1,2]]+[(sx*37,sy*(36+i),-25),(sx*10,sy*(10+i),-22)],.85)
            for i,j in ((sx,0),(0,sy)):
                d.bar('Graphite',(mx-51*i,my-51*j,-44), (mx*(0 if i else 1),my*(0 if j else 1),-43),5,8,1)
            d.group='Deck hardware'
            for k in (-29,35):
                d.screw((sx*35,sy*39,k+2),1.85)
            d.cyl('Graphite',(sx*35,sy*39,4),2.75,60,12)
            d.tube('Titanium',(sx*35,sy*39,31),3.3,1,4.2)
            d.group='Synchronized cameras'
            mount=next(c for c in rig['mounts'] if c['right']*sx>0 and c['back']*sy<0)
            n=Vector((sx,sy,0)).normalized()
            q=axis(ZERO,n)
            pupil=Vector((mount['right'],-mount['back'],mount['up']))
            center=pupil-n*10
            # Braced carbon stays route the camera leads above the motors.
            for side in BOTH:
                foot=center+Vector((side*sx*6,-side*sy*6,0))-n*4
                d.bar('Carbon',(sx*(35+side*5),sy*(35-side*5),31),foot+Vector((0,0,9)),5.1,3.4,.65)
                d.bar('Carbon',(sx*34,sy*35,-9),foot-Vector((0,0,9)),4.7,3.4,.65)
                d.cyl('Titanium',foot,1.64,21,16)
                d.screw(foot+Vector((0,0,11)),1.37)
            d.box('Black',center-4*n,(28,27,5),1.6,q)
            d.box('PCB',center,(25,25,1.9),.67,q)
            d.box('Graphite',center+2*n,(16,16,5),1,q)
            lens(d,pupil,n,7.8,True)
            for u in BOTH:
                for v in BOTH:
                    d.screw(center+n+q@Vector((10*u,10*v,0)),1.15,q)
            d.wire('Black',[center-n*5,center+Vector((0,0,16))-n*7,center+Vector((0,0,19))-n*13,(sx*27,sy*26,24)],1.62)
            d.wire('White',[center-n*4,(sx*41,sy*43,6),(sx*29,sy*29,3)],.64)
    for z,w,h,mat in [(-18,45,46,'Board'),(-10,33,27,'PCB'),(-2,68,68,'Jetson'),(6,63,66,'PCB'),(19,69,72,'Jetson')]:
        d.group='Nxt-FC' if z<0 else 'Orin NX and OAK-FFC-4P'
        d.box(mat,(0,0,z),(w,h,1.9),.7)
        for i in BOTH:
            for j in BOTH:
                d.cyl('Gold',(i*(w*.5-3),j*(h*.5-3),z),1.48,5.5,10)
            d.box('Insulator',(i*(w*.5-3),0,z+2.3),(5,h*.46,4),.8)
            for k in range(7):
                d.box('Steel',(i*w*.5,8-k*2.4,z+2.1),(3,1,1.45),.18)
        d.box('Graphite',(2,4,z+2.44),(15,14,2.84),.7)
        for i in range(7):
            d.box('Gold',(-8+i*2.9,-9,z+1.55),(1.86,2.68,1),.2)
        d.box('Signal',(w*.4,-h*.42,z+1.6),(2.3,2,1.1),.22)
    for i in range(21):
        d.box('Titanium',(-27+i*2.68,4,13),(1.15,49,9),.29)
    for i in range(3):
        d.box('Titanium',(-19+19*i,34,4),(15,9,7),.89)
        d.box('Black',(-19+19*i,38.75,4),(12,3,4),.6)
    d.label('White','N X T  -  F C',(0,-12,-8.97),3.8)
    # Separate ribbon cables from the motor feeds and side connectors.
    d.group='Harness'
    for side in BOTH:
        for k in range(5):
            d.box('Graphite',(side*38,-16+5*k,8),(7,3.7,6.1),.7)
            d.box('Gold',(side*42,-16+5*k,8.5),(1.2,2,3.4),.28)
        d.wire('Ribbon',[(side*39,6,7),(side*46,20,10),(side*53,39,14),(side*59,58,18)],2.2)
    d.group='Battery and loom'
    d.box('Rubber',(0,-12,53),(76,43,32),4.8,segments=4)
    d.box('Black',(0,-12,67),(72,42,6),2.6)
    d.label('White','6S   750',(18,-10,70.08),6,italic=.12)
    for i in BOTH:
        d.box('Nylon',(i*7,-12,70),(9,44,2),.9)
        for j in BOTH:d.box('Nylon',(i*7,-12+j*21,53),(9,2.46,34),.6)
        d.box('Graphite',(i*40,28,36),(7,28,3),.7)
        for j in range(8):d.cyl('Black',(i*27,8+4*j,36.35),1.25,.4)
    for i,mat in enumerate(['Black','Red']):
        d.wire(mat,[(-33,-29,59-5*i),(-44,-37,52-5*i),(-43,-45,12-5*i),(-32,-46,-11-5*i),(0,-29,-16)],2.2)
    d.box('Gold',(-43,-43,24),(10,8,14),1)
    d.label('White','OmniNxt',(0,23,36.43),6.4)
    d.cyl('Titanium',(0,36,37),3,2.5)
    d.torus('Lime',(0,36,38),3,.6)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:]
    out=Path(args[0] if args else 'build/camera-drones').resolve()
    out.mkdir(exist_ok=True,parents=True)
    for name,make in [('aura',aura),('omninxt',omni)]:
        if len(args)>1 and name not in args[1:]:continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        material.cache_clear()
        model=Model()
        make(model)
        model.save(out,name)
