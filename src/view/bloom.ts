import * as T from 'three/webgpu'
import { passTexture } from 'three/tsl'
import type { FlightRenderer } from './gpu'

export const spreads = [6, 10, 14, 18, 22] as const

// Pair neighbouring texels into one bilinear fetch. The five finite
// Gaussians match the original HDR levels, including their actual gain.
export function gaussian(radius: number) {
  const sigma = radius / 3
  const weight = (x: number) => (0.39894 / sigma) * Math.exp(-0.5 * (x / sigma) ** 2)
  const pairs = []
  for (let t = 1; t < radius; t += 2) {
    const a = weight(t)
    const b = t + 1 === radius ? 0 : weight(t + 1)
    pairs.push({ offset: t + b / (a + b), weight: a + b })
  }
  return { center: weight(0), pairs }
}

export function bloomDimensions(width: number, height: number, scale: number, i: number) {
  const step = scale / 2 ** i
  return [Math.max(1, Math.floor(width * step)), Math.max(1, Math.floor(height * step))]
}

const preamble = `
@group(0) @binding(0) var targetImage: texture_storage_2d<rgba16float, write>;
@group(0) @binding(1) var bilinear: sampler;
@group(0) @binding(2) var picture: texture_2d<f32>;
@group(0) @binding(3) var<uniform> optics: vec4f;
@group(0) @binding(4) var b1: texture_2d<f32>;
@group(0) @binding(5) var b2: texture_2d<f32>;
@group(0) @binding(6) var b3: texture_2d<f32>;
@group(0) @binding(7) var b4: texture_2d<f32>;
`

function kernel(name: string, body: string) {
  return `
  @compute @workgroup_size(8,8) fn ${name}(@builtin(global_invocation_id) id:vec3u){
    let dims=textureDimensions(targetImage);
    if(any(id.xy>=dims)){return;}
    let inv=vec2f(1.)/vec2f(dims);
    let uv=(vec2f(id.xy)+.5)*inv;
    ${body}
    textureStore(targetImage,id.xy,vec4f(rgb,1.));
  }`
}

function blur(radius: number, vertical: boolean) {
  const { center, pairs } = gaussian(radius)
  const direction = vertical ? '0.,inv.y' : 'inv.x,0.'
  const terms = pairs
    .map(
      ({ offset, weight }, i) => `
    let d${i}=vec2f(${direction})*${offset.toFixed(10)};
    rgb+=(textureSampleLevel(picture,bilinear,uv+d${i},0.).rgb+
          textureSampleLevel(picture,bilinear,uv-d${i},0.).rgb)*${weight};`,
    )
    .join('')
  return kernel(
    (vertical ? 'vertical' : 'horizontal') + radius,
    `
    var rgb=textureSampleLevel(picture,bilinear,uv,0.).rgb*${center};
    ${terms}`,
  )
}

const code =
  preamble +
  kernel(
    'threshold',
    `
    let value=min(textureSampleLevel(picture,bilinear,uv,0.).rgb,vec3f(65504.));
    let luma=dot(value,vec3f(.2126,.7152,.0722));
    let rgb=value*smoothstep(optics.z,optics.z+optics.w,luma);`,
  ) +
  spreads.map((radius) => blur(radius, false) + blur(radius, true)).join('') +
  kernel(
    'combine',
    `
    let k=optics.y;
    let a=textureSampleLevel(picture,bilinear,uv,0.).rgb*mix(1.,.2,k);
    let b=textureSampleLevel(b1,bilinear,uv,0.).rgb*mix(.8,.4,k);
    let c=textureSampleLevel(b2,bilinear,uv,0.).rgb*.6;
    let d=textureSampleLevel(b3,bilinear,uv,0.).rgb*mix(.4,.8,k);
    let e=textureSampleLevel(b4,bilinear,uv,0.).rgb*mix(.2,1.,k);
    let rgb=(a+b+c+d+e)*optics.x;`,
  )

// Device objects are shared when the same flight changes TAA or render scale.
const devices = new WeakMap<GPUDevice, { kernels: GPUComputePipeline[]; filter: GPUSampler }>()
function pipelines(device: GPUDevice) {
  let set = devices.get(device)
  if (!set) {
    const module = device.createShaderModule({ label: 'SoarFPV HDR bloom', code })
    const entries = ['threshold', ...spreads.flatMap((r) => ['horizontal' + r, 'vertical' + r]), 'combine']
    const kernels = entries.map((entryPoint) =>
      device.createComputePipeline({
        label: 'Bloom ' + entryPoint,
        layout: 'auto',
        compute: { module, entryPoint },
      }),
    )
    const filter = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
    set = { kernels, filter }
    devices.set(device, set)
  }
  return set
}

function channel(label: string) {
  const target = new T.StorageTexture()
  target.type = T.HalfFloatType
  target.name = 'Sensor bloom / ' + label
  target.generateMipmaps = false
  return target
}
type Group = { gridX: number; gridY: number; pipeline: GPUComputePipeline; group: GPUBindGroup }
type Backend = {
  get(t: T.Texture): { texture: GPUTexture }
  initTimestampQuery(tag: object, descriptor: GPUComputePassDescriptor): void
}

// Twelve ordered dispatches share one command buffer and timestamp pair.
// A dispatch is a WebGPU usage scope, so a blur target can be sampled by
// the next dispatch without CPU fences or intermediate scene traversal.
export class SensorBloom extends T.Node<'vec4'> {
  #size = new T.Vector2()
  #sheets = [channel('threshold'), ...spreads.flatMap((s) => [channel('X' + s), channel('Y' + s)])]
  #output = passTexture(this as unknown as T.PassNode, this.#sheets[1])
  #plan: Group[] = []
  #inputs = new WeakMap<GPUTexture, GPUBindGroup>()
  #params: GPUBuffer | undefined
  #settings: Float32Array<ArrayBuffer>
  #w = 0
  #h = 0
  #tag = { name: 'Bloom pyramid' }
  readonly strength = { value: 0 }

  constructor(
    readonly image: T.TextureNode,
    private readonly scale: number,
    threshold: number,
    width: number,
    radius: number,
  ) {
    super('vec4')
    this.updateBeforeType = T.NodeUpdateType.FRAME
    this.#settings = new Float32Array([NaN, radius, threshold, width])
  }
  getTextureNode() {
    return this.#output
  }
  override setup() {
    return this.#output
  }

  private arrange(renderer: FlightRenderer, backend: Backend, source: GPUTexture) {
    const { device } = renderer
    const { kernels, filter } = pipelines(device)
    const { width, height } = renderer.getDrawingBufferSize(this.#size)
    const resize = width !== this.#w || height !== this.#h
    if (!resize) {
      const cached = this.#inputs.get(source)
      if (cached) {
        this.#plan[0].group = cached
        return
      }
    } else {
      this.#w = width
      this.#h = height
      this.#inputs = new WeakMap()
      this.#plan = []
      for (const [i, sheet] of this.#sheets.entries()) {
        const [w, h] = bloomDimensions(width, height, this.scale, Math.max(0, (i - 1) >> 1))
        sheet.setSize(w, h, 1)
        renderer.initTexture(sheet)
      }
    }
    const get = (i: number) => backend.get(this.#sheets[i]).texture
    for (let i = 0; i < (resize ? kernels.length : 1); i++) {
      const mix = i === kernels.length - 1
      const target = get(mix ? 1 : i)
      const input = i === 0 ? source : get(mix ? 2 : i - 1)
      const entries: GPUBindGroupEntry[] = [
        { binding: 0, resource: target.createView() },
        { binding: 1, resource: filter },
        { binding: 2, resource: input.createView() },
      ]
      if (!i || mix) entries.push({ binding: 3, resource: { buffer: this.#params! } })
      if (mix) for (let j = 0; j < 4; j++) entries.push({ binding: 4 + j, resource: get(4 + j * 2).createView() })
      const pipeline = kernels[i]
      const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries })
      if (!i) this.#inputs.set(source, group)
      this.#plan[i] = { gridX: Math.ceil(target.width / 8), gridY: Math.ceil(target.height / 8), pipeline, group }
    }
  }
  override updateBefore(frame: T.NodeFrame): undefined {
    const renderer = frame.renderer as FlightRenderer
    const { device } = renderer
    const backend = renderer.backend as unknown as Backend
    this.#params ??= device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      label: 'Bloom parameters',
    })
    const v = this.#settings
    const strength = Math.fround(this.strength.value)
    if (v[0] !== strength) {
      v[0] = strength
      device.queue.writeBuffer(this.#params, 0, v)
    }
    this.arrange(renderer, backend, backend.get(this.image.value).texture)
    const desc: GPUComputePassDescriptor = { label: 'Bloom pyramid' }
    backend.initTimestampQuery(this.#tag, desc)
    const encoder = device.createCommandEncoder({ label: 'HDR optical scatter' })
    const pass = encoder.beginComputePass(desc)
    for (const job of this.#plan) {
      pass.setPipeline(job.pipeline)
      pass.setBindGroup(0, job.group)
      pass.dispatchWorkgroups(job.gridX, job.gridY)
    }
    pass.end()
    device.queue.submit([encoder.finish()])
  }
  override dispose() {
    for (const t of this.#sheets) t.dispose()
    this.#params?.destroy()
    this.#inputs = new WeakMap()
    this.#plan = []
    super.dispose()
  }
}
