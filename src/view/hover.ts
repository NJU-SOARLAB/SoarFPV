import * as T from 'three/webgpu'
import { cameraPosition, normalWorldGeometry, positionGeometry, positionWorld, smoothstep, wgslFn } from 'three/tsl'
import type { Task } from '../sim/mission'

// The lesson sphere has the exact capture radius. Its equator and meridians
// are contours in screen pixels. A solid torus in metres can cover most of
// the view as a pilot passes through it, especially through a wide FPV lens.
const volume = wgslFn<T.Node[]>(`
fn trainingVolume(unit:vec3f, eye:vec3f, outward:vec3f)->vec4f{
  let distance=length(eye);
  let pixels=abs(unit)/max(fwidth(unit),vec3f(.00001));
  let horizon=1.-smoothstep(.55,1.95,pixels.y);
  let arc=1.-smoothstep(.28,1.31,min(pixels.x,pixels.z));
  let normal=normalize(outward);
  let rim=pow(1.-clamp(abs(dot(eye,normal))/max(.00001,distance),0.,1.),3.);
  let dye=vec3f(.01,.56,1.2);
  let stroke=max(.74*horizon,.48*arc);
  let fade=smoothstep(.12,.62,distance);
  let opacity=(.012+.125*rim+stroke)*fade;
  return vec4f(mix(dye,vec3f(.07,1.03,1.38),horizon),opacity);
}`)

// Two circles and four short registration marks locate the centre on the
// ground. Dashes on the vertical axis have a 25 cm nominal pitch.
const pad = wgslFn<T.Node[]>(`
fn trainingFootprint(point:vec3f, eye:vec3f)->vec4f{
  let p=point.xy;
  let r=length(p);
  let size=max(.00001,fwidth(r));
  let edge=1.-smoothstep(.65,2.35,min(abs(r-1.),abs(r-.32))/size);
  let cross=min(abs(p.x)/max(.00001,fwidth(p.x)),abs(p.y)/max(.00001,fwidth(p.y)));
  let index=(1.-smoothstep(.8,2.5,cross))*(1.-smoothstep(.06,.14,abs(r-.93)));
  let center=1.-smoothstep(.016,.016+size,r);
  let value=max(edge,max(index,center));
  let intensity=.063*(1.-smoothstep(.8,1.,r))+.84*value;
  return vec4f(.027,.84,1.38,intensity*smoothstep(.04,.25,length(eye)));
}`)

// A shaded blue core is recognisable against both a white sky and a dark
// apron. Fade it on a direct pass through the camera to keep the view clear.
const bead = wgslFn<T.Node[]>(`
fn trainingCentre(eye:vec3f,outward:vec3f)->vec4f{
  let n=normalize(outward);
  let v=normalize(eye);
  let sun=normalize(vec3f(-.48,.78,.44));
  let light=clamp(.44+.56*dot(n,sun),0.,1.);
  let rim=pow(1.-clamp(dot(n,v),0.,1.),2.6);
  let shine=pow(clamp(dot(reflect(-v,n),sun),0.,1.),24.);
  let blue=mix(vec3f(.004,.035,.36),vec3f(.02,.56,1.5),light);
  return vec4f(blue+rim*vec3f(.22,.96,1.41)+vec3f(1.86*shine),smoothstep(.06,.23,length(eye)));
}`)

export const beadRadius = 0.05

function overlay(node: T.Node<'vec4'>, both = false) {
  const material = new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: both ? T.DoubleSide : T.FrontSide,
    fog: false,
  })
  material.colorNode = node
  return material
}

export function hoverBeacon(task: Task, floor: number) {
  const group = new T.Group()
  group.name = 'hoverTarget'
  group.position.copy(task.goal)
  const eye = cameraPosition.sub(positionWorld)
  const shell = new T.Mesh(
    new T.SphereGeometry(1, 64, 40),
    overlay(volume(positionGeometry, eye, normalWorldGeometry) as T.Node<'vec4'>, true),
  )
  shell.scale.setScalar(task.radius)
  const center = new T.Mesh(
    new T.SphereGeometry(beadRadius, 32, 20),
    overlay(bead(eye, normalWorldGeometry) as T.Node<'vec4'>),
  )
  group.add(shell, center)
  const height = task.goal.y - floor
  if (height <= beadRadius) return group
  const ground = new T.Mesh(new T.PlaneGeometry(2.18, 2.18), overlay(pad(positionGeometry, eye) as T.Node<'vec4'>))
  ground.scale.setScalar(task.radius)
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -height
  const length = height - beadRadius
  const count = Math.ceil(length / 0.25)
  const pitch = length / count
  const radius = Math.min(0.007, 0.0038 * task.radius)
  const material = new T.MeshBasicNodeMaterial({ color: 0x48deff, transparent: true, depthWrite: false })
  material.opacityNode = smoothstep(0.08, 0.38, eye.length()).mul(0.76)
  const dashes = new T.InstancedMesh(new T.CylinderGeometry(1, 1, 1, 8), material, count)
  const transform = new T.Matrix4().makeScale(radius, pitch * 0.56, radius)
  for (let i = 0; i < count; i++) dashes.setMatrixAt(i, transform.setPosition(0, -height + (i + 0.5) * pitch, 0))
  group.add(ground, dashes)
  return group
}
