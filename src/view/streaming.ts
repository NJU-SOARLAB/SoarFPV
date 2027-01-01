import {
  ArrayCamera,
  NoColorSpace,
  Sphere,
  SRGBColorSpace,
  Vector3,
  CompressedTexture,
  type Frustum,
  type MeshStandardMaterial,
  type PerspectiveCamera,
  type Texture,
} from 'three'
import type { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { RegionFetch } from './region-fetch'
import type { Site } from '../world/site'

// Library placements use the model's base as y and a squared draw distance.
type Spot = { x: number; y: number; z: number; h: number; radius: number; distance?: number }
type Maps = [Texture, Texture, Texture]
type Decoded = [CompressedTexture, CompressedTexture, CompressedTexture]
type Backoff = { until: number; failures: number }
type Model = {
  id: string
  size: number
  near: number
  trigger: number
  targets: Map<MeshStandardMaterial, Maps>
  placements: WeakSet<readonly Spot[]>
  maps?: Decoded
  wanted: number
  priority: number
  seen: number
  fullSeen: number
  retry: Backoff
  nearRetry: Backoff
}
type Instance = { bounds: Sphere; range2: number; model: Model }
type Sector = { bounds: Sphere; items: Instance[]; reach: number }
type ReadBytes = (url: string, signal: AbortSignal, size?: number) => Promise<ArrayBuffer>

const names = ['base', 'tangent', 'orm']
const cellSize = 96
const predict = 2.5
const linger = 8
const retention = 0.65
const obsolete = Symbol()

function bind(material: MeshStandardMaterial, maps: Maps) {
  material.map = maps[0]
  material.normalMap = maps[1]
  material.aoMap = material.metalnessMap = material.roughnessMap = maps[2]
  material.needsUpdate = true
}

function replace(model: Model, maps?: Decoded) {
  const old = model.maps
  if (old === maps) return
  model.maps = maps
  for (const [material, embedded] of model.targets) bind(material, maps ?? embedded)
  if (old) for (const texture of old) texture.dispose()
}

// Use the glTF sampler and UV transform at every resolution. The mip tail
// is byte-identical, so trilinear filtering preserves the distant image.
function configure(texture: Texture, embedded: Texture, base: boolean) {
  texture.colorSpace = base ? SRGBColorSpace : NoColorSpace
  texture.flipY = false
  texture.generateMipmaps = false
  texture.wrapS = embedded.wrapS
  texture.wrapT = embedded.wrapT
  texture.anisotropy = embedded.anisotropy
  texture.magFilter = embedded.magFilter
  texture.minFilter = embedded.minFilter
  texture.channel = embedded.channel
  texture.offset.copy(embedded.offset)
  texture.repeat.copy(embedded.repeat)
  texture.center.copy(embedded.center)
  texture.rotation = embedded.rotation
  texture.matrixAutoUpdate = embedded.matrixAutoUpdate
  texture.matrix.copy(embedded.matrix)
  texture.needsUpdate = true
}

// The decoder allocates individual mip payloads. Reuse the smaller ones
// on retreat, without another request or sharing the full-size GPU source.
function smaller(texture: CompressedTexture, width: number) {
  const drop = texture.mipmaps.findIndex((m) => m.width === width)
  const next = new CompressedTexture(texture.mipmaps.slice(drop), width, width, texture.format, texture.type)
  next.name = texture.name
  next.internalFormat = texture.internalFormat
  next.premultiplyAlpha = texture.premultiplyAlpha
  next.unpackAlignment = texture.unpackAlignment
  configure(next, texture, texture.colorSpace === SRGBColorSpace)
  return next
}

function shrink([base, tangent, orm]: Decoded, width: number): Decoded {
  return [smaller(base, width), smaller(tangent, width), smaller(orm, width)]
}

class Projection {
  readonly eye = new Vector3()
  readonly forward = new Vector3()
  advance = 0
  pixels = 0

  set(camera: PerspectiveCamera, path: Vector3, height: number, width = 0) {
    this.eye.setFromMatrixPosition(camera.matrixWorld)
    this.forward.setFromMatrixColumn(camera.matrixWorld, 2).negate()
    this.advance = this.forward.dot(path)
    const p = camera.projectionMatrix.elements
    this.pixels = Math.max(Math.abs(p[5]) * height, Math.abs(p[0]) * width)
  }

  slope(delta: Vector3, path: Vector3, z: number, radius: number, t: number) {
    const depth = z - this.advance * t
    const transverse2 = delta.lengthSq() - 2 * t * delta.dot(path) + t * t * path.lengthSq() - (depth + radius) ** 2
    return (Math.sqrt(Math.max(0, transverse2)) + radius) / depth
  }
}

/** The scene owns the embedded textures. Optional chains belong to this stream. */
export class RegionStream {
  private readonly fetcher = new RegionFetch()
  private readonly models = new Map<string, Model>()
  private readonly sectors = new Map<string, Sector>()
  private readonly views = [new Projection()]
  private readonly path = new Vector3()
  private readonly offset = new Vector3()
  private readonly swept = new Sphere()
  private disposed = false
  private active?: { model: Model; controller: AbortController }
  private readonly incoming = new Set<Texture>()
  private time = 0
  private idle = Promise.resolve()
  private finish?: () => void

  constructor(
    private readonly resources: { decoder: Pick<KTX2Loader, 'parse'> },
    private readonly site?: Pick<Site, 'indoor'>,
    read?: ReadBytes,
  ) {
    this.read = read ?? this.fetcher.read
  }
  private readonly read: ReadBytes

  register(id: string, material: MeshStandardMaterial, spots: readonly Spot[]) {
    const size = material.userData.soarResolution
    const { map, normalMap, roughnessMap } = material
    if (
      this.disposed ||
      !Number.isInteger(size) ||
      size <= 512 ||
      !map ||
      !normalMap ||
      !roughnessMap ||
      material.metalnessMap !== roughnessMap ||
      material.aoMap !== roughnessMap
    )
      return
    let model = this.models.get(id)
    if (!model) {
      // UV islands share the atlas. Keep a 4x texel budget: promote
      // 384 -> 768 at 96 px, then to full at 192 px (512 -> 1024 at
      // 128 px, then full at 256 px). Small atlases need only one step.
      const tail = size >> Math.ceil(Math.log2(size / 512))
      model = {
        id,
        size,
        near: size >> Math.max(0, Math.ceil(Math.log2(size / 1024))),
        trigger: tail / 4,
        targets: new Map(),
        placements: new WeakSet(),
        wanted: 0,
        priority: 0,
        seen: -Infinity,
        fullSeen: -Infinity,
        retry: { until: 0, failures: 0 },
        nearRetry: { until: 0, failures: 0 },
      }
      this.models.set(id, model)
    }
    if (model.size !== size) return
    if (!model.targets.has(material)) {
      // A clone created while a higher level is live inherits its texture
      // references. Restore the source's embedded maps when it leaves view.
      const embedded = model.maps?.[0] === map ? model.targets.values().next().value : undefined
      model.targets.set(material, embedded ?? [map, normalMap, roughnessMap])
      if (model.maps) bind(material, model.maps)
    }
    if (model.placements.has(spots)) return
    model.placements.add(spots)
    for (const spot of spots) {
      const { x, y, z, h, radius } = spot
      const key = Math.floor(x / cellSize) + ',' + Math.floor(z / cellSize)
      let sector = this.sectors.get(key)
      if (!sector) {
        sector = { bounds: new Sphere(), items: [], reach: 0 }
        this.sectors.set(key, sector)
      }
      const bounds = new Sphere(new Vector3(x, y + 0.5 * h, z), radius)
      sector.bounds.union(bounds)
      sector.reach = Math.max(sector.reach, radius / (model.trigger * retention))
      sector.items.push({ bounds, range2: spot.distance ?? Infinity, model })
    }
  }

  update(camera: PerspectiveCamera, frustum: Frustum, pixelHeight: number, velocity?: Vector3, seconds = 0) {
    if (this.disposed) return
    this.time += Math.max(0, seconds)
    if (velocity) this.path.copy(velocity).multiplyScalar(predict)
    else this.path.setScalar(0)
    const length = this.path.length()
    const main = this.views[0]
    main.set(camera, this.path, pixelHeight)
    // Preserve the existing shared-frustum estimate, and additionally
    // check each physical eye's pose and actual viewport on canted rigs.
    let views = 1
    if (camera instanceof ArrayCamera && camera.cameras.length) {
      main.pixels = 0
      for (const eye of camera.cameras) {
        const view = (this.views[views++] ??= new Projection())
        view.set(eye, this.path, eye.viewport?.w || pixelHeight, eye.viewport?.z)
        main.pixels = Math.max(main.pixels, Math.abs(eye.projectionMatrix.elements[5]) * pixelHeight)
      }
    }
    this.views.length = views
    for (const model of this.models.values()) model.wanted = model.priority = 0
    for (const sector of this.sectors.values()) {
      if (!this.site?.indoor) {
        const { center, radius } = sector.bounds
        let reachable = false
        for (const view of this.views) {
          const depth =
            this.offset.subVectors(center, view.eye).dot(view.forward) - radius - Math.max(0, view.advance)
          const limit = view.pixels * sector.reach
          // The footprint grows off axis. Bound its slant distance
          // allowing for both the axial and transverse radii.
          if (depth <= limit || depth * depth <= limit * (this.offset.length() + Math.SQRT2 * radius + length)) {
            reachable = true
            break
          }
        }
        if (!reachable) continue
        this.swept.center.copy(center).addScaledVector(this.path, -0.5)
        this.swept.radius = radius + 0.5 * length
        if (!frustum.intersectsSphere(this.swept)) continue
      }
      for (const item of sector.items) this.consider(item, frustum)
    }
    for (const model of this.models.values()) {
      if (model.wanted) model.seen = this.time
      if (model.wanted === model.size) model.fullSeen = this.time
      const maps = model.maps
      if (!model.wanted && this.time - model.seen >= linger) {
        if (this.active?.model === model) this.active.controller.abort(obsolete)
        if (model.seen !== -Infinity) this.fetcher.drop(model.id)
        model.seen = -Infinity
        replace(model)
      } else if (
        maps &&
        model.wanted === model.near &&
        model.near < model.size &&
        maps[0].image.width === model.size &&
        this.time - model.fullSeen >= linger
      ) {
        replace(model, shrink(maps, model.near))
      }
    }
    // A camera cut should not leave the newly visible atlas waiting for
    // an offscreen request to time out. Keep short head turns cheap.
    const active = this.active
    if (active && !active.model.wanted && this.time - active.model.seen >= 0.25 && (this.next()?.priority ?? 0) >= 2)
      active.controller.abort(obsolete)
    if (!this.finish) {
      const next = this.next()
      if (next) {
        this.idle = new Promise<void>((resolve) => {
          this.finish = resolve
        })
        void this.serve(next)
      }
    }
  }

  private consider({ bounds, range2, model }: Instance, frustum: Frustum) {
    const { center, radius } = bounds
    const delta = this.offset.subVectors(center, this.views[0].eye)
    const distance2 = delta.lengthSq()
    const proximity = 1 / (1 + Math.max(0, Math.sqrt(distance2) - radius))
    if (this.site?.indoor) {
      model.wanted = model.size
      model.priority = Math.max(model.priority, 2 + proximity)
      return
    }

    // Intersect the whole projected flight segment with the visibility
    // interval of the sphere. Sampling only its endpoints misses flybys.
    let enter = 0,
      exit = 1
    for (const plane of frustum.planes) {
      const margin = plane.distanceToPoint(center) + radius
      const rate = plane.normal.dot(this.path)
      if (rate > 0) exit = Math.min(exit, margin / rate)
      else if (rate < 0) enter = Math.max(enter, margin / rate)
      else if (margin < 0) return
      if (enter > exit) return
    }
    if (Number.isFinite(range2)) {
      const a = this.path.lengthSq(),
        b = delta.dot(this.path)
      if (a === 0) {
        if (distance2 > range2) return
      } else {
        const discriminant = b * b - a * (distance2 - range2)
        if (discriminant < 0) return
        const span = Math.sqrt(discriminant)
        enter = Math.max(enter, (b - span) / a)
        exit = Math.min(exit, (b + span) / a)
        if (enter > exit) return
      }
    }
    // Test the largest footprint anywhere in the clipped interval. A
    // flyby can skip the intermediate chain even before it enters view.
    const threshold = model.trigger * (model.maps ? retention : 1)
    const top = (model.near / 4) * (model.maps?.[0].image.width === model.size ? retention : 1)
    for (const view of this.views) {
      const z = delta.subVectors(center, view.eye).dot(view.forward) - radius
      const nearDepth = z - view.advance * (view.advance > 0 ? exit : enter)
      let extent = view.pixels * radius
      // Preserve single-step atlas selection. For larger atlases use
      // the same wide-angle projection bound as the geometry selector.
      // Over a segment the maximum slope is at one of the endpoints.
      if (model.near < model.size && nearDepth > extent / top) {
        const slope = Math.max(
          view.slope(delta, this.path, z, radius, enter),
          view.slope(delta, this.path, z, radius, exit),
        )
        extent *= Math.sqrt(1 + slope * slope)
      }
      if (nearDepth > extent / threshold) continue
      const arrival = view.advance > 0 ? Math.max(enter, (z - extent / threshold) / view.advance) : enter
      // Visible first, closest surface first. Otherwise prefer earliest arrival.
      model.priority = Math.max(model.priority, (arrival === 0 ? 2 : 1 - arrival) + proximity)
      model.wanted = Math.max(model.wanted, nearDepth <= extent / top ? model.size : model.near)
    }
  }

  private requestSize(model: Model) {
    const current = model.maps?.[0].image.width ?? 0
    if (current >= model.wanted) return 0
    // An unavailable intermediate range must not strand an older deployment at
    // the embedded level, and a failed full upgrade must keep usable detail.
    if (model.wanted === model.size && model.retry.until <= this.time) return model.size
    if (!current && model.near < model.size && model.nearRetry.until <= this.time) return model.near
    return model.retry.until <= this.time ? model.size : 0
  }

  private next() {
    let best: Model | undefined
    for (const model of this.models.values()) {
      if (model.priority > (best?.priority ?? 0) && this.requestSize(model)) best = model
    }
    return best
  }

  private async load(model: Model, size: number, name: string, source: Texture, signal: AbortSignal) {
    const root = size === model.size ? './regions/' : './regions/near/'
    const url = root + model.id + '-' + name + '.ktx2'
    // Cancellation also unblocks an unresponsive transport or a worker
    // terminated without a callback. Dispose late results at the boundary.
    const texture = await new Promise<CompressedTexture>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      this.read(url, signal, size)
        .then((bytes) => {
          if (signal.aborted) return
          this.resources.decoder.parse(
            bytes,
            (t) => {
              if (signal.aborted) t.dispose()
              else resolve(t)
            },
            reject,
          )
        })
        .catch(reject)
    })
    if (signal.aborted) {
      texture.dispose()
      return
    }
    this.incoming.add(texture)
    if (
      texture.image?.width !== size ||
      texture.image.height !== size ||
      texture.mipmaps?.length !== 1 + Math.floor(Math.log2(size))
    )
      throw Error('Incomplete mip chain')
    for (const [i, mip] of texture.mipmaps.entries()) {
      if (mip?.width !== size >> i || mip.height !== size >> i || !mip.data?.byteLength)
        throw Error('Invalid texture mip')
    }
    texture.name = model.id + '-' + name
    configure(texture, source, name === 'base')
    return texture
  }

  // A single atlas at once caps outstanding fetches/transcodes at three.
  // Re-evaluate priority between groups. Never install a partial material.
  private async serve(model: Model | undefined) {
    while (model && !this.disposed) {
      const current = model
      const size = this.requestSize(current)
      const direct = size === current.size && current.wanted === current.size
      const source = current.targets.values().next().value!
      const controller = new AbortController()
      this.active = { model: current, controller }
      const timer = setTimeout(() => controller.abort(), 15000)
      const results = await Promise.allSettled(
        names.map((name, i) => this.load(current, size, name, source[i], controller.signal)),
      )
      clearTimeout(timer)
      this.active = undefined
      if (this.disposed) return
      const [base, normal, orm] = results.map((r) => (r.status === 'fulfilled' ? r.value : undefined))
      const full = size === current.size
      const retry = full ? current.retry : current.nearRetry
      let accepted = false
      if (controller.signal.reason !== obsolete) {
        if (!base || !normal || !orm) {
          controller.abort()
          retry.until = this.time + Math.min(30, 2 ** ++retry.failures)
        } else {
          retry.failures = 0
          if (direct && this.time - current.fullSeen >= linger) {
            // The camera retreated during the first full decode. Reuse
            // the available tail instead of downloading it a second time.
            if (!current.maps && current.wanted === current.near)
              replace(current, shrink([base, normal, orm], current.near))
          } else {
            if (full && !direct) current.fullSeen = this.time
            replace(current, [base, normal, orm])
            accepted = true
          }
        }
      }
      if (!accepted) for (const texture of this.incoming) texture.dispose()
      this.incoming.clear()
      model = this.next()
    }
    this.finish?.()
    this.finish = undefined
  }

  ready() {
    return this.idle
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.active?.controller.abort()
    this.fetcher.dispose()
    this.finish?.()
    this.finish = undefined
    for (const texture of this.incoming) texture.dispose()
    this.incoming.clear()
    for (const model of this.models.values()) replace(model)
    this.models.clear()
    this.sectors.clear()
  }
}
