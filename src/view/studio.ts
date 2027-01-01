import * as T from 'three/webgpu'
import { FlightRenderer } from './gpu'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { Frame } from '../sim/fleet'
import { clamp } from '../sim/math'
import { Aircraft } from './models'

export function disposeTree(obj: T.Object3D) {
  const materials = new Set<T.Material>(),
    textures = new Set<T.Texture>()
  obj.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Points) {
      o.geometry.dispose()
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m)
      if (o instanceof T.InstancedMesh) o.dispose()
    }
    if (o instanceof T.Light && 'shadow' in o) (o as T.DirectionalLight).shadow?.dispose()
  })
  for (const m of materials) {
    for (const v of Object.values(m)) if (v instanceof T.Texture) textures.add(v)
    m.dispose()
  }
  for (const texture of textures) texture.dispose()
}
export function environment(renderer: FlightRenderer) {
  const env = new RoomEnvironment()
  const pmrem = new T.PMREMGenerator(renderer)
  const map = pmrem.fromScene(env, 0.03)
  env.dispose()
  pmrem.dispose()
  return map
}
export class Studio {
  readonly renderer: FlightRenderer
  readonly scene = new T.Scene()
  readonly cam = new T.PerspectiveCamera(32, 1, 0.01, 100)
  private env?: T.CubeRenderTarget
  model?: Aircraft
  angle = -0.67
  tilt = 0.29
  zoom = 1
  private hold = false
  private last = 0
  private timer = 0
  constructor(
    readonly canvas: HTMLCanvasElement,
    device: GPUDevice,
  ) {
    this.renderer = new FlightRenderer(device, canvas, 'high', true)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.toneMapping = T.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.875
    this.scene.environmentIntensity = 0.74
    const key = new T.DirectionalLight('#fff2dd', 2.31)
    key.position.set(-4, 5, -2)
    const rim = new T.DirectionalLight('#cee6ff', 2.41)
    rim.position.set(2, 3, 4)
    this.scene.add(key, rim, new T.HemisphereLight(0xe3f4ff, 0x8c9fb9, 0.66))
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId)
      this.hold = true
    }
    canvas.onlostpointercapture = () => {
      this.hold = false
      this.last = performance.now()
    }
    canvas.onpointermove = (e) => {
      if (!this.hold) return
      this.angle -= e.movementX * 0.009
      this.tilt = clamp(this.tilt + e.movementY * 0.009, -1.25, 1.43)
    }
    canvas.onwheel = (e) => {
      e.preventDefault()
      this.zoom = clamp(this.zoom + e.deltaY * 0.0009, 0.64, 1.58)
    }
  }
  private disposed = false
  async prepare() {
    await this.renderer.prepare()
    if (this.disposed) return
    this.env = environment(this.renderer)
    this.scene.environment = this.env.texture
    this.renderer.setClearColor(0x000000, 0)
  }
  async select(f: Frame) {
    if (this.model) {
      this.scene.remove(this.model)
      disposeTree(this.model)
    }
    const m = (this.model = new Aircraft(f))
    await m.ready
    if (this.disposed || m !== this.model) {
      disposeTree(m)
      return
    }
    this.scene.add(m)
    this.angle = f.kind === 'quad' ? -0.47 : f.kind === 'wing' ? -0.86 : -1.14
    this.tilt = f.kind === 'quad' ? 0.5 : f.kind === 'wing' ? 0.43 : 0.26
    this.zoom = f.id === 'omninxt' ? 1.24 : f.id === 'aura3s' ? 0.95 : 1
    m.move(0.034, 0.006)
    if (f.kind === 'wing') m.move(0.14, 0.01)
    this.last = performance.now()
  }
  render(w: number, h: number) {
    if (this.model?.parent !== this.scene || !w || !h) return
    const { frame: f } = this.model
    const ratio = this.renderer.getPixelRatio()
    if (this.canvas.width !== Math.floor(w * ratio) || this.canvas.height !== Math.floor(h * ratio))
      this.renderer.setSize(w, h, false)
    this.cam.aspect = w / h
    this.cam.updateProjectionMatrix()
    const size = f.kind === 'quad' ? f.span + f.prop * 0.0254 : f.span
    const d =
      size *
      (f.kind === 'quad'
        ? f.guarded
          ? 1.56
          : 1.34
        : f.kind === 'wing'
          ? f.engine === 'prop'
            ? 1.31
            : 1.62
          : 1.22) *
      this.zoom *
      Math.max(1, 1.67 / this.cam.aspect)
    const offset = f.kind === 'heli' ? f.length * 0.158 : 0
    this.cam.position.set(
      Math.sin(this.angle) * d * Math.cos(this.tilt),
      Math.sin(this.tilt) * d,
      -Math.cos(this.angle) * d * Math.cos(this.tilt) + offset,
    )
    this.cam.lookAt(
      0,
      f.id === 'omninxt' ? -0.021 : f.kind === 'quad' ? 0.014 : f.kind === 'heli' ? 0.042 : 0,
      offset,
    )
    this.renderer.render(this.scene, this.cam)
    if (this.canvas.dataset.model !== f.id) this.canvas.dataset.model = f.id
  }
  start() {
    let last = performance.now()
    const loop = (now: number) => {
      this.timer = requestAnimationFrame(loop)
      if (now - last < 28) return
      if (!this.hold && now - this.last > 1800) this.angle -= Math.min(50, now - last) * 0.00013
      this.render(this.canvas.clientWidth, this.canvas.clientHeight)
      last = now
    }
    loop(last)
  }
  dispose() {
    cancelAnimationFrame(this.timer)
    disposeTree(this.scene)
    this.disposed = true
    this.env?.dispose()
    this.renderer.dispose()
  }
}
