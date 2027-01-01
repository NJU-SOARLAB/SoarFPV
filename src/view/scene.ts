import { CloudLayer } from './clouds'
import { atmosphere } from './atmosphere'
import { SiteLight } from './irradiance'
import { Occlusion } from './occlusion'
import { SunGrid, outdoorShadow } from './sun'
import * as T from 'three/webgpu'
import { FlightRenderer, requestGpu } from './gpu'
import { Site } from '../world/site'
import { Resources, Terrain, grass, sea, skyDome, type Quality } from './landscape'
import { Library } from './library'
import { Scenery } from './props'
import { airfield } from './airfield'
import { addSurfaceFinish } from './site-finish'
import { disposeTree, environment } from './studio'
import { opticalPass } from './optics'
import { CourseArches } from './gates'
import { hasGround, type Locale } from '../world/terrain'
import type { Vec } from '../sim/arena'

export class Stage extends T.Scene {
  readonly assets: Resources
  readonly terrain?: Terrain
  readonly library: Library
  readonly occlusion: Occlusion
  private pixelHeight = 1080
  readonly decor: Scenery
  readonly clouds?: CloudLayer
  readonly sky?: ReturnType<typeof skyDome>
  readonly water?: ReturnType<typeof sea>
  readonly fill: SiteLight
  private sunGrid: SunGrid
  readonly sun = new T.DirectionalLight()
  private readonly origin = new T.Vector3()
  private readonly frustum = new T.Frustum()
  private readonly projection = new T.Matrix4()
  private direction = new T.Vector3()
  private rings?: CourseArches
  constructor(
    readonly site: Site,
    readonly quality: Quality,
    showGates: boolean,
    device: GPUDevice,
  ) {
    super()
    this.assets = new Resources(device)
    const p = site.place
    this.background = new T.Color(p.haze)
    this.fog = new T.FogExp2(p.haze, (p.indoor ? 0.94 : 1.69) / p.vis)
    const day = !p.night
    const fill = p.id === 'garage' ? 0.54 : p.indoor ? 0.87 : p.night ? 0.83 : p.id === 'docks' ? 0.94 : 1.23
    this.fill = new SiteLight(
      day ? '#d9eaff' : '#a2baff',
      p.id === 'canyon' ? '#ba896c' : day ? '#9e9c96' : '#50607e',
      fill,
    )
    this.add(this.fill)
    if (quality !== 'low')
      this.assets.add(
        this.fill.prepare(site).then(() => {
          this.fogNode = atmosphere(p, this.fill)
        }),
      )
    this.sun.color.set(p.sun)
    this.sun.intensity =
      p.id === 'garage'
        ? 0.45
        : p.night
          ? 0.58
          : p.indoor
            ? quality === 'low'
              ? 1.4
              : 5.1
            : p.id === 'docks'
              ? 2.78
              : 3.35
    this.direction
      .set(...p.angle)
      .normalize()
      .multiplyScalar(p.indoor ? 38 : 174)
    this.sun.castShadow = quality !== 'low'
    const shadow = this.sun.shadow
    const r = p.indoor ? 25 : quality === 'high' ? 83 : 57
    Object.assign(shadow.camera, { near: 0.5, far: p.indoor ? 105 : 410, top: r, bottom: -r, left: -r, right: r })
    shadow.camera.layers.enable(1)
    shadow.camera.updateProjectionMatrix()
    shadow.mapSize.setScalar(quality === 'high' ? 2048 : 1024)
    this.sunGrid = new SunGrid(this.direction, 2 * r, shadow.mapSize.x)
    if (!p.indoor) shadow.filterNode = outdoorShadow
    shadow.normalBias = p.indoor ? 0.019 : 0.032
    shadow.bias = -0.00013
    this.add(this.sun, this.sun.target)
    if (p.indoor) {
      for (const x of [-13, 13])
        for (const z of [-19, 13]) {
          const lamp = new T.PointLight(
            p.id === 'garage' ? (x < 0 ? '#04d9ff' : '#ff337a') : '#ffebc3',
            p.id === 'garage' ? 137 : 248,
            22,
            1.75,
          )
          lamp.position.set(x, p.ceiling * 0.72, z)
          this.add(lamp)
        }
    } else {
      this.sky = skyDome(p, this.assets)
      if (!p.night) this.clouds = new CloudLayer(site.air, this, this.assets, quality)
      this.sky.convective.value = site.air.weather.thermals ? 1 : 0
      this.add(this.sky)
      if (hasGround(p)) {
        this.terrain = new Terrain(site, quality, this.assets, this.clouds?.shade?.map)
        this.add(this.terrain)
        if (quality !== 'low' && p.id !== 'canyon') this.add(grass(site, quality))
      }
      if (p.water !== undefined) {
        this.water = sea(site, this.assets)
        this.add(this.water)
      }
    }
    this.occlusion = new Occlusion(site)
    this.decor = new Scenery(site, quality, this.assets, this.terrain?.pins, this.occlusion)
    this.library = new Library(site, quality, this.decor.visibility, this.assets)
    this.add(this.library)
    airfield(this.decor)
    addSurfaceFinish(this.decor)
    if (showGates) {
      this.rings = new CourseArches(site.gates, this.decor)
      this.add(this.rings)
    }
    this.decor.finish()
    this.add(this.decor)
  }
  probe(renderer: FlightRenderer) {
    if (!this.sky) {
      this.environmentIntensity = this.site.place.night ? 0.36 : 0.62
      return environment(renderer)
    }
    // Bake a reflection probe from the exact sky shader, preserving the sun
    // position and colour. A dark ground hemisphere stops the horizon from
    // lighting the undersides of models like a second sky.
    const probe = new T.Scene()
    const sky = this.sky.clone()
    sky.position.setScalar(0)
    const shade = this.site.place.night
      ? '#111828'
      : this.site.place.id === 'canyon'
        ? '#935439'
        : this.site.place.id === 'docks'
          ? '#48424c'
          : '#536052'
    const floor = new T.Mesh(new T.PlaneGeometry(28, 28), new T.MeshBasicMaterial({ color: shade }))
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.48
    probe.add(sky, floor)
    const pmrem = new T.PMREMGenerator(renderer)
    try {
      this.environmentIntensity = this.site.place.night ? 0.57 : 0.79
      return pmrem.fromScene(probe, 0.025)
    } finally {
      pmrem.dispose()
      floor.geometry.dispose()
      floor.material.dispose()
      probe.clear()
    }
  }
  // Batch transforms are immutable. Instance buffers, wind-deformed
  // vertices, turbine pivots and the active aircraft still update normally.
  freezeScenery() {
    for (const group of [this.decor, this.library]) {
      group.updateMatrixWorld(true)
      for (const obj of group.children) {
        if (!(obj instanceof T.Mesh)) continue
        obj.matrixAutoUpdate = false
        obj.matrixWorldAutoUpdate = false
      }
    }
  }
  update(
    camera: T.PerspectiveCamera,
    dt: number,
    goal = 0,
    clock = 0,
    pixelHeight = this.pixelHeight,
    velocity?: T.Vector3,
  ) {
    this.pixelHeight = pixelHeight
    const p = camera.position
    this.origin.copy(p)
    camera.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
    this.terrain?.focus(p, this.frustum)
    if (this.sky) {
      this.sky.position.copy(p)
      this.sky.convective.value = this.site.air.weather.thermals ? 1 : 0
    }
    this.clouds?.update(p, this.frustum, clock)
    if (this.water) this.water.clock.value += dt
    const center = this.sunGrid.center(p, this.sun.target.position)
    this.sun.position.copy(center).add(this.direction)
    if (this.sun.castShadow) {
      this.sun.updateMatrixWorld()
      this.sun.target.updateMatrixWorld()
      this.sun.shadow.updateMatrices(this.sun)
    }
    this.occlusion.update(camera)
    this.library.focus(
      p,
      this.frustum,
      this.sun.castShadow ? this.sun.shadow.getFrustum() : undefined,
      camera,
      pixelHeight,
      velocity,
      dt,
      this.occlusion,
    )
    this.decor.tick(dt, clock)
    this.rings?.focus(goal)
  }
  cull(renderer: T.Renderer) {
    this.decor.visibility.run(
      renderer,
      this.frustum,
      this.origin,
      this.sun.castShadow ? this.sun.shadow.getFrustum() : undefined,
    )
  }
  dispose() {
    this.decor.visibility.dispose()
    this.terrain?.pins.shifts.dispose()
    this.fill.release()
    this.library.release()
    this.clouds?.dispose()
    this.assets.dispose()
    disposeTree(this)
    this.clear()
  }
}

const locations: Record<Locale['id'], [Vec, Vec]> = {
  meadow: [
    [-66, 45, 288],
    [18, 21, 69],
  ],
  field: [
    [44, 29, 129],
    [-29, 4, -38],
  ],
  hangar: [
    [-4, 5.4, 27],
    [3.3, 2.9, -4],
  ],
  garage: [
    [1, 2.3, 28],
    [-5, 1.85, -9],
  ],
  canyon: [
    [124, 126, 288],
    [-126, 94, -360],
  ],
  sierra: [
    [-11, 208, 460],
    [24, 133, -318],
  ],
  islands: [
    [28, 103, -152],
    [-284, 44, -303],
  ],
  docks: [
    [-94, 37, 144],
    [0, 24, -59],
  ],
  metro: [
    [-11, 96, 142],
    [47, 25, -287],
  ],
}
export async function preview(canvas: HTMLCanvasElement, site: Site) {
  const renderer = new FlightRenderer(await requestGpu(), canvas, 'high')
  await renderer.prepare()
  renderer.setSize(960, 540, false)
  const scene = new Stage(site, 'high', site.indoor, renderer.device)
  await scene.assets.skyReady()
  const probe = scene.probe(renderer)
  scene.environment = probe.texture
  const camera = new T.PerspectiveCamera(site.indoor ? 67 : 61, 960 / 540, 0.12, 8200)
  const [origin, look] = locations[site.place.id]
  camera.position.set(...origin)
  camera.lookAt(...look)
  scene.update(camera, 0, 0, 0, 540)
  await scene.assets.ready()
  scene.freezeScenery()
  scene.update(camera, 0, 0, 0, 540)
  await scene.library.stream.ready()
  scene.cull(renderer)
  const lens = opticalPass(renderer, scene, camera, 'native', true)
  await lens.compile()
  // The offline site cards see the live optics after two complete jitter
  // cycles. Capture on the last submission, before the browser presents it.
  renderer.frameAutoUpdate = false
  for (let i = 0; i <= 16; i++) {
    renderer.updateFrame(1 / 60)
    lens.render(undefined, i ? 1 / 60 : 0)
    if (i < 16) await renderer.device.queue.onSubmittedWorkDone()
  }
  const url = canvas.toDataURL('image/webp', 0.93)
  lens.dispose()
  probe.dispose()
  scene.dispose()
  await renderer.dispose()

  return url
}
