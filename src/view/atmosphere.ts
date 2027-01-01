import { cameraPosition, color, float, fog, positionWorld, vec3, vec4, wgslFn, texture3D, mix } from 'three/tsl'
import type { Node } from 'three/webgpu'
import type { Locale } from '../world/terrain'
import type { SiteLight } from './irradiance'

// Scale height in metres, aerosol fraction, linear and quadratic extinction
// per nominal visibility distance. Elevation is relative to the runway.
export function layer(p: Locale): [number, number, number, number] {
  switch (p.id) {
    case 'meadow':
      return [275, 0.5, 0.345, 2.23]
    case 'sierra':
      return [370, 0.49, 0.37, 2.21]
    case 'islands':
      return [91, 0.6, 0.33, 2.12]
    case 'docks':
      return [68, 0.61, 0.39, 2.23]
    case 'canyon':
      return [238, 0.56, 0.33, 2.37]
    case 'metro':
      return [114, 0.59, 0.44, 2.12]
    case 'garage':
      return [4.6, 0.48, 0.095, 0.74]
    case 'hangar':
      return [7.7, 0.48, 0.088, 0.7]
    case 'field':
      return [160, 0.54, 0.305, 2.18]
  }
}

// Mean density along a finite eye-to-surface segment in an exponential
// layer. The Taylor branch at grazing angles avoids subtracting almost
// equal exponentials. Unlike view-Z fog, banking and changing FOV leave
// the optical path to the same object unchanged.
const integrate = wgslFn<Node[]>(`
fn aerialPerspective(eye:vec3f,point:vec3f,medium:vec4f,source:vec3f,sky:vec3f,sunlight:vec3f,invVis:f32)->vec4f{
  let segment=point-eye;
  let len=length(segment);
  let y=clamp(vec2f(eye.y,point.y)/medium.x,vec2f(-.78),vec2f(25.));
  let dy=y.y-y.x;
  var mean:f32;
  if(abs(dy)<.025){
    mean=exp(-.5*(y.x+y.y))*(1.+dy*dy/24.);
  }else{
    mean=(exp(-y.x)-exp(-y.y))/dy;
  }
  let path=len*invVis;
  let optical=path*(medium.z+medium.w*path)*mix(1.,mean,medium.y);
  let extinct=1.-exp(-optical);
  let mu=clamp(dot(segment,source)/max(.0001,len),-1.,1.);
  // Forward Mie lobe, normalised at the solar disc, and a broad sky lobe.
  let g=.72;
  let inv=inverseSqrt(1.+g*g-2.*g*mu)*(1.-g);
  let radiance=sky*(.93+.07*mu*mu)+sunlight*(inv*inv*inv);
  return vec4f(radiance,extinct);
}`)

export function atmosphere(place: Locale, light: SiteLight) {
  const { night, indoor } = place
  const sky = color(place.haze)
  const strength = indoor ? 0 : night ? 0.046 : place.id === 'docks' ? 0.64 : 0.45
  const path = integrate(
    cameraPosition,
    positionWorld,
    vec4(...layer(place)),
    vec3(...place.angle).normalize(),
    sky,
    color(place.sun).mul(strength),
    float(1 / place.vis),
  ) as Node<'vec4'>
  let source = path.rgb
  if (indoor && light.volume && light.map) {
    // Three-point Gauss-Legendre quadrature of the local illumination.
    // The same trilinear 3D probes shade surfaces and airborne dust, so
    // occluded paths dim and light from competing lamps stays coloured.
    const { min, span } = light.volume
    const at = (t: number) => {
      const xyz = mix(cameraPosition, positionWorld, t)
        .sub(vec3(...min))
        .div(vec3(...span))
      return texture3D(light.map!, xyz, 0)
    }
    const local = at(0.1127016654)
      .add(at(0.8872983346))
      .mul(5 / 18)
      .add(at(0.5).mul(4 / 9))
    source = source.mul(local.a.mul(0.64).add(0.31)).add(local.rgb.mul(night ? 0.2 : 0.25))
  }
  return fog(source, path.a)
}
