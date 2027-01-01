import { flightPathRay } from '../navigation'
import { RotationHistory } from './history'
import { HalfFloatType, Matrix4, RenderTarget, Vector3, type PerspectiveCamera, type Texture } from 'three'
import { clamp } from '../../sim/math'
import { prefs } from '../../ui/common'
import type { FlightRenderer } from '../gpu'
import type { Stage } from '../scene'
import type { EyeOutput, StereoOutput } from './layer'
import { XRRig, type EyePair } from './rig'
import {
  XR_HUD_HEIGHT,
  XR_HUD_WIDTH,
  XR_MENU_HEIGHT,
  XR_MENU_WIDTH,
  drawXRHUD,
  drawXRMenu,
  hitXRMenu,
  type XRMenuAction,
  type XRInstrumentState,
} from './instruments'

// Headsets already have a calibrated projection and lens correction. Do not
// add the monitor's radial distortion, temporal history or simulated shutter.
// Both eyes are exposed identically and neither samples across the stereo seam.
const resolveShader = `
struct Eye {
  clipToPanel:mat4x4f,
  origin:vec4f,
  panel:vec4f,
  cursor:vec4f,
  camera:vec4f,
  lastFromNow:mat4x4f,
  sight:vec4f,
  velocity:vec4f,
}
@group(0) @binding(0) var scene:texture_2d<f32>;
@group(0) @binding(1) var dashboard:texture_2d<f32>;
@group(0) @binding(2) var linearSampler:sampler;
@group(0) @binding(3) var<uniform> eye:Eye;
struct V { @builtin(position) clip:vec4f, @location(0) previous:vec3f, @location(1) ray:vec3f }
@vertex fn vs(@builtin(vertex_index) i:u32) -> V {
  let p=vec2f(f32((i<<1u)&2u),f32(i&2u));
  let q=vec4f(p*2.-1.,1.,1.);
  let h=eye.clipToPanel*q;
  return V(q,(eye.lastFromNow*q).xyw,h.xyz-eye.origin.xyz*h.w);
}
fn aces(c:vec3f)->vec3f{
  // RGB -> ACES working space, fitted RRT/ODT, display primaries.
  let a=mat3x3f(.59719,.076,.0284, .35458,.90834,.13383, .04823,.01566,.83777)*max(c,vec3f(0.));
  let fit=(a*(a+.0245786)-.000090537)/(a*(.983729*a+.432951)+.238081);
  return saturate(mat3x3f(1.60475,-.10208,-.00327, -.53108,1.10813,-.07276, -.07367,-.00605,1.07602)*fit);
}
fn encode(c:vec3f) -> vec3f {
  return select(1.055 * pow(c,vec3f(1./2.4))-.055,12.92*c,c<=vec3f(.0031308));
}
fn readScene(uv:vec2f,texel:vec2f) -> vec3f{
  let eyeStart=eye.camera.x*.5;
  let xy=clamp(uv,vec2f(eyeStart,0.)+.5*texel,vec2f(eyeStart+.5,1.)-.5*texel);
  return textureSampleLevel(scene,linearSampler,xy,0.).rgb;
}
@fragment fn fs(v:V)->@location(0) vec4f {
  let texel=1./vec2f(textureDimensions(scene));
  let source=v.previous.xy/max(.00001,v.previous.z)*vec2f(.5,-.5)+.5;
  let uv=vec2f(.5*(source.x+eye.camera.x),source.y);
  var hdr=readScene(uv,texel);
  if(eye.camera.z>0.001){
    let d=texel*vec2f(2.5,1.5);
    let e=vec2f(d.y*.5,-d.x*2.);
    let halo=(readScene(uv+d,texel)+readScene(uv-d,texel)+readScene(uv+e,texel)+readScene(uv-e,texel))*.25;
    hdr+=max(halo-vec3f(1.18),vec3f(0.))*eye.camera.z;
  }
  var rgb=encode(aces(hdr*eye.camera.y));
  if(v.ray.z<-.00001 && eye.panel.w>.5) {
    let t=-eye.origin.z/v.ray.z;
    let p=eye.origin.xy+v.ray.xy*t;
    let tex=vec2f(.5)+p*vec2f(1.,-1.)/eye.panel.xy;
    if(t>0. && all(tex>=vec2f(0.)) && all(tex<vec2f(1.))){
      let ui=textureSampleLevel(dashboard,linearSampler,vec2f(tex.x,tex.y*eye.panel.z),0.);
      rgb=rgb*(1.-ui.a)+ui.rgb;
    }
    if(eye.cursor.z>.5 && t>0.){
      let r=length((tex-eye.cursor.xy)*eye.panel.xy);
      let circle=1.-smoothstep(.0015,.004,abs(r-.014));
      let dotMask=1.-smoothstep(.002,.005,r);
      rgb=mix(rgb,select(vec3f(1.),vec3f(.81,1.,.19),eye.cursor.w>.5),max(circle,dotMask));
    }
  }
  // Both marks live on the aircraft axes, never on the pilot's gaze.
  let ndc=v.clip.xy;
  let coord=vec2f((ndc.x-eye.sight.z)/eye.sight.w,ndc.y/eye.velocity.w)*2.-1.;
  let px=2./eye.velocity.w;
  let cross=abs((coord-eye.sight.xy)*vec2f(eye.sight.w/eye.velocity.w,1.));
  let hi=max(cross.x,cross.y);
  if(hi<.045){
    let ring=abs(length(cross)-.023);
    let notch=max(min(cross.x,cross.y),max(.008-hi,hi-.033));
    let dist=min(ring,notch);
    rgb=mix(rgb,vec3f(.015),1.-smoothstep(.005,.005+px,dist));
    rgb=mix(rgb,vec3f(1.),1.-smoothstep(.001,.001+px,dist));
    rgb=mix(rgb,vec3f(.82,1.,.23),1.-smoothstep(.002,.002+px,length(cross)));
  }
  let d=(coord-eye.velocity.xy)*vec2f(eye.sight.w/eye.velocity.w,1.);
  if(max(abs(d.x),abs(d.y))<.048){
    let circle=abs(length(d)-.016);
    let side=max(abs(d.y),max(.016-abs(d.x),abs(d.x)-.038));
    let tail=max(abs(d.x),max(.016+d.y,-.03-d.y));
    let dist=min(min(circle,side),tail);
    rgb=mix(rgb,vec3f(.003,.05,.09),1.-smoothstep(.004,.004+px,dist));
    rgb=mix(rgb,vec3f(.47,.95,1.),1.-smoothstep(.001,.001+px,dist));
  }
  return vec4f(rgb,1.);
}`

const planeDistance = 2.15,
  menuWidth = 1.88,
  hudWidth = 1.84
const hudHeight = (hudWidth * XR_HUD_HEIGHT) / XR_HUD_WIDTH,
  menuHeight = (menuWidth * XR_MENU_HEIGHT) / XR_MENU_WIDTH
const clear = { r: 0.005, g: 0.012, b: 0.018, a: 1 }

function sceneSurface(renderer: FlightRenderer) {
  const target = new RenderTarget(2, 1, {
    type: HalfFloatType,
    samples: renderer.sceneSamples,
    depthBuffer: true,
    resolveDepthBuffer: false,
    generateMipmaps: false,
  })
  target.texture.name = 'XR stereo HDR'
  return target
}

export type StereoPlan = { rig: XRRig; format: GPUTextureFormat; pipeline: GPURenderPipeline }
function resolveDescriptor(device: GPUDevice, format: GPUTextureFormat): GPURenderPipelineDescriptor {
  const module = device.createShaderModule({ label: 'SoarFPV stereo resolve', code: resolveShader })
  return {
    label: 'SoarFPV headset output',
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  }
}

// A desktop lens uses a single camera. Compile the ArrayCamera materials
// against a tiny private HDR surface before the first tracked callback.
// No headset pose, XR session or simulation step is needed for this draw.
export async function prepareStereo(
  renderer: FlightRenderer,
  scene: Stage,
  base: PerspectiveCamera,
  loading?: () => boolean,
) {
  const rig = new XRRig()
  const target = sceneSurface(renderer)
  const edge = 32
  target.setSize(edge * 2, edge)
  const previous = renderer.getRenderTarget()
  const format = navigator.gpu.getPreferredCanvasFormat()
  try {
    for (const camera of [rig.camera, rig.left, rig.right]) camera.copy(base, false)
    rig.left.viewport.set(0, 0, edge, edge)
    rig.right.viewport.set(edge, 0, edge, edge)
    scene.library.setStereo(true)
    renderer.setRenderTarget(target)
    // An initial launch can yield between material compilations. An open
    // pause menu can close at any moment. Restore the desktop target in the
    // same task for that path and wait only on the already submitted work.
    if (loading) {
      await renderer.compileAsync(scene, rig.camera)
      if (!loading()) return
    }
    renderer.render(scene, rig.camera)
  } finally {
    renderer.setRenderTarget(previous)
    scene.library.setStereo(false)
    target.dispose()
  }
  const [pipeline] = await Promise.all([
    renderer.device.createRenderPipelineAsync(resolveDescriptor(renderer.device, format)),
    renderer.device.queue.onSubmittedWorkDone(),
  ])
  return { rig, format, pipeline }
}

/** One visibility solution, one shadow update and one HDR target per stereo frame. */
export class Stereo {
  readonly rig: XRRig
  readonly surface: RenderTarget
  get height() {
    return this.h
  }
  private readonly pipeline: GPURenderPipeline
  private readonly sampler: GPUSampler
  private readonly eyes: GPUBuffer[]
  private readonly uniformData = new Float32Array(56)
  private readonly flightPath = new Vector3()
  private readonly sight = new Vector3()
  private readonly history = [new RotationHistory(), new RotationHistory()]
  get hasScene() {
    return !!this.buffer
  }
  private readonly hud: GPUTexture
  private readonly hudView: GPUTextureView
  private readonly hud2d: CanvasRenderingContext2D
  private readonly menu2d: CanvasRenderingContext2D
  private readonly inverse = new Matrix4()
  private readonly space = new Matrix4()
  private readonly cursor = new Vector3()
  private readonly direction = new Vector3()
  private readonly panel = new Matrix4()
  private readonly local = new Matrix4()
  private groups: GPUBindGroup[] = []
  private buffer?: GPUTexture
  private outputs?: { pair: EyePair; left: EyeOutput; right: EyeOutput }
  private lastPaint = -Infinity
  private menu = false
  private previousAction?: XRMenuAction
  private exposed = false
  hover?: XRMenuAction
  width = 0
  private h = 0
  constructor(
    private renderer: FlightRenderer,
    private output: StereoOutput,
    prepared?: StereoPlan,
  ) {
    const device = renderer.device
    const canvas = (width: number, height: number) => {
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      return c.getContext('2d')!
    }
    this.hud2d = canvas(XR_HUD_WIDTH, XR_HUD_HEIGHT)
    this.menu2d = canvas(XR_MENU_WIDTH, XR_MENU_HEIGHT)
    this.surface = sceneSurface(renderer)
    this.rig = prepared?.rig ?? new XRRig()
    this.rig.recenter()
    this.pipeline =
      prepared?.format === output.format
        ? prepared.pipeline
        : device.createRenderPipeline(resolveDescriptor(device, output.format))
    this.sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' })
    this.eyes = [0, 1].map((i) =>
      device.createBuffer({
        label: 'XR eye ' + i,
        size: this.uniformData.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
    )
    this.hud = device.createTexture({
      label: 'XR flight computer',
      size: [XR_MENU_WIDTH, XR_MENU_HEIGHT],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    })
    this.hudView = this.hud.createView()
  }
  /** Acquire and verify both eyes before the flight simulation advances. */
  acquire(pose: XRViewerPose) {
    this.outputs = undefined
    const pair = this.rig.inspect(pose)
    if (!pair) return false
    const outputs = this.output.acquire(pair.left, pair.right)
    if (!outputs) return false
    const [left, right] = outputs
    const width = Math.max(left.w, right.w),
      height = Math.max(left.h, right.h)
    const limit = this.renderer.device.limits.maxTextureDimension2D
    if (width * 2 > limit || height > limit) return false
    if (width !== this.width || height !== this.h) {
      this.width = width
      this.h = height
      this.surface.setSize(width * 2, height)
      this.buffer = undefined
    }
    this.outputs = { pair, left, right }
    return true
  }
  discardFrame() {
    this.outputs = undefined
  }
  track(base: PerspectiveCamera, pose: XRViewerPose, menu: boolean, translation: number) {
    const { width, height, outputs } = this
    if (!outputs || outputs.pair.pose !== pose) return false
    if (!this.rig.place(base, outputs.pair, [0, 0, width, height], [width, 0, width, height], translation))
      return false
    this.setPanel(menu)
    return true
  }
  private setPanel(menu: boolean) {
    // Keep the menu still in the tracking space while the pilot looks at a
    // target. The compact HUD follows the head. IPD always belongs to the rig.
    if (!menu || !this.menu) {
      this.panel.copy(this.rig.head.matrixWorld)
      this.panel.multiply(this.local.makeTranslation(0, menu ? 0 : -0.73, -planeDistance))
      this.inverse.copy(this.panel).invert()
    }
    if (menu !== this.menu) this.lastPaint = -Infinity
    this.menu = menu
    this.hover = undefined
    if (menu) {
      const head = this.rig.head
      this.cursor.copy(head.position).applyMatrix4(this.inverse)
      this.direction.set(0, 0, -1).applyQuaternion(head.quaternion).transformDirection(this.inverse)
      if (this.direction.z < -0.01 && this.cursor.z > 0) {
        this.cursor.addScaledVector(this.direction, -this.cursor.z / this.direction.z)
        this.cursor.set(0.5 + this.cursor.x / menuWidth, 0.5 - this.cursor.y / menuHeight, 1)
        this.hover = hitXRMenu(this.cursor.x, this.cursor.y)
      } else this.cursor.set(-1, -1, 0)
    }
  }
  invalidate() {
    this.lastPaint = -Infinity
    this.menu = false
    this.hover = undefined
  }
  private bind(texture: GPUTexture) {
    if (this.buffer === texture) return
    this.buffer = texture
    const view = texture.createView()
    this.groups = this.eyes.map((buffer) =>
      this.renderer.device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: view },
          { binding: 1, resource: this.hudView },
          { binding: 2, resource: this.sampler },
          { binding: 3, resource: { buffer } },
        ],
      }),
    )
  }
  private eye(
    encoder: GPUCommandEncoder,
    out: EyeOutput,
    cam: PerspectiveCamera,
    i: number,
    shared: boolean,
    scene: Stage,
    redraw: boolean,
    state: XRInstrumentState,
  ) {
    const u = this.uniformData,
      menu = this.menu
    this.space.multiplyMatrices(this.inverse, cam.matrixWorld)
    u[16] = this.space.elements[12]
    u[17] = this.space.elements[13]
    u[18] = this.space.elements[14]
    this.space.multiply(cam.projectionMatrixInverse).toArray(u, 0)
    u[20] = menu ? menuWidth : hudWidth
    u[21] = menu ? menuHeight : hudHeight
    u[22] = menu ? 1 : XR_HUD_HEIGHT / XR_MENU_HEIGHT
    u[23] = +this.exposed
    u[24] = this.cursor.x
    u[25] = this.cursor.y
    u[26] = +(menu && this.cursor.z > 0)
    u[27] = +!!this.hover
    u[28] = i
    const p = scene.site.place
    u[29] = ((p.night ? 1.04 : p.indoor ? 0.97 : 0.94) * 2 ** clamp(prefs.exposure, -1.5, 1.5)) / 0.6
    u[30] = scene.quality === 'low' ? 0 : clamp(prefs.glow / 65, 0, 1.55) * (p.night ? 0.21 : 0.1)
    this.history[i].update(cam, redraw).toArray(u, 32)
    u[48] = u[49] = u[52] = u[53] = -10
    u[50] = out.x
    u[51] = out.w
    u[54] = out.y
    u[55] = out.h
    const a = state.ship
    if (!menu && (state.mission?.mode === 'target' || state.net?.state?.mode === 'battle')) {
      this.sight.set(0, 0, -100).applyQuaternion(a.q).add(a.pos).applyMatrix4(cam.matrixWorldInverse)
      if (this.sight.z < -0.01) {
        this.sight.applyMatrix4(cam.projectionMatrix)
        u[48] = this.sight.x
        u[49] = -this.sight.y
      }
    } else if (!menu && !state.hidden && prefs.vector !== 'off') {
      const status = flightPathRay(a.vel, cam, this.flightPath, prefs.vector === 'air' ? a.wind : undefined)
      if (status === 'visible') {
        u[52] = this.flightPath.x
        u[53] = -this.flightPath.y
      }
    }
    this.renderer.device.queue.writeBuffer(this.eyes[i], 0, u)
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: out.target, loadOp: shared ? 'load' : 'clear', storeOp: 'store', clearValue: clear },
      ],
    })
    pass.setViewport(out.x, out.y, out.w, out.h, 0, 1)
    pass.setPipeline(this.pipeline)
    pass.setBindGroup(0, this.groups[i])
    pass.draw(3)
    pass.end()
  }
  render(now: number, scene: Stage, state: XRInstrumentState, redraw = true) {
    if (!this.outputs) return
    const { renderer, rig, surface, menu } = this
    const device = renderer.device
    const { left, right } = this.outputs
    this.outputs = undefined
    if (now - this.lastPaint > 90 || this.previousAction !== this.hover) {
      const g = menu ? this.menu2d : this.hud2d
      if (menu) drawXRMenu(g, state, this.hover)
      else drawXRHUD(g, state)
      device.queue.copyExternalImageToTexture(
        { source: g.canvas },
        { texture: this.hud, premultipliedAlpha: true },
        [g.canvas.width, g.canvas.height],
      )
      this.previousAction = this.hover
      this.exposed = true
      this.lastPaint = now
    }
    if (redraw) {
      const previous = renderer.getRenderTarget()
      renderer.setRenderTarget(surface)
      try {
        renderer.render(scene, rig.camera)
      } finally {
        renderer.setRenderTarget(previous)
      }
      // The renderer and headset share a device and queue. Submitting this
      // pass after the scene guarantees resolved samples without a CPU fence.
      const backend = renderer.backend as unknown as { get(t: Texture): { texture: GPUTexture } }
      this.bind(backend.get(surface.texture).texture)
    }
    const encoder = device.createCommandEncoder({ label: 'SoarFPV XR resolve' })
    this.eye(encoder, left, rig.left, 0, false, scene, redraw, state)
    this.eye(encoder, right, rig.right, 1, left.target === right.target, scene, redraw, state)
    device.queue.submit([encoder.finish({ label: redraw ? 'SoarFPV XR resolve' : 'SoarFPV XR reproject' })])
    this.output.present()
  }
  dispose() {
    this.surface.dispose()
    this.hud.destroy()
    this.eyes.forEach((b) => b.destroy())
    this.groups = []
    this.outputs = undefined
    this.output.release()
  }
}
