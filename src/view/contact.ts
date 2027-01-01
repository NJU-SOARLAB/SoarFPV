// Supplement the sun map only inside its near bias and filter footprint.
// March from the MSAA receiver *toward* the light in rectilinear camera
// space. Reprojection keeps a fixed world length and a finite pixel extent.
// The same receiver or a background discontinuity must not become a blocker.
export const contactShader = (multisampled: boolean | 'r32') => `
fn traceContact(depth:${multisampled === 'r32' ? 'texture_2d<f32>' : multisampled ? 'texture_depth_multisampled_2d' : 'texture_depth_2d'},uv:vec2f,frustum:vec4f,light:vec3f,range:f32,amount:f32)->f32{
  let dims=vec2f(textureDimensions(depth));
  let px=clamp(uv*dims,vec2f(0.),dims-1.);
  let z0=textureLoad(depth,vec2i(px),0)${multisampled === 'r32' ? '.r' : ''};
  let z=1./max(1.e-6,z0*frustum.z+frustum.w);
  let ray=vec3f((uv-.5)*vec2f(2.,-2.)*frustum.xy,-1.);
  let point=ray*z;
  let n=cross(dpdy(point),dpdx(point));
  let angular=dot(n,light)*inverseSqrt(max(1.e-16,dot(n,n)));
  let facing=smoothstep(.015,.31,angular);
  let visible=1.-smoothstep(14.,37.,z);
  if(z0<=0. || facing*visible<.001){return 1.;}
  let offset=(light.xy+ray.xy*light.z)*vec2f(.5,-.5)/frustum.xy;
  let extent=min(range,32.*z/max(1.,length(offset*dims)));
  let footprint=2.*z*frustum.y/dims.y;
  let bias=.0007+footprint*.73;
  let thickness=.011+2.7*footprint+extent*.24;
  var hit=0.;
  for(var i=0u;i<8u;i++){
    let f=(f32(i)+.67)*.125;
    let travel=f*(.28+.72*f)*extent;
    let distanceZ=z-travel*light.z;
    if(distanceZ<.018){break;}
    let sampleUV=uv+offset*(travel/distanceZ);
    if(any(sampleUV<=vec2f(0.)) || any(sampleUV>=vec2f(1.))){break;}
    let sceneZ=textureLoad(depth,vec2i(sampleUV*dims),0)${multisampled === 'r32' ? '.r' : ''};
    let dz=distanceZ-1./max(1.e-6,sceneZ*frustum.z+frustum.w);
    let solid=smoothstep(bias,2.8*bias,dz)*(1.-smoothstep(.46*thickness,thickness,dz));
    hit=max(hit,solid*(1.-f*f));
  }
  return 1.-hit*visible*facing*amount;
}`
