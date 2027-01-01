import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { AssetError } from '../ui/errors'
import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Prop } from '../world/objects'
import type { Site } from '../world/site'
import { treeProfile, treeRoots } from '../world/tree-profile'
import type { Visibility } from './visibility'
import { random } from '../sim/math'
import type { Quality, Resources } from './landscape'
import { batchPaint } from './models/palette'
import { disposeTree } from './studio'
import { appendTreeFoliage, syncCanopy } from './canopy'
import { RegionStream } from './streaming'
import { cargoPlacement } from './cargo-water'
import type { Occlusion } from './occlusion'
import { readModelIndices, shadowPixelScale, type ModelIndices } from './model-lod'
import { ModelDraws, type ModelPart, type Placement } from './model-lod-draw'

type Batch = {
  spots: Placement[]
  budget: number
  nearby: Placement[]
  draws?: ModelDraws
}
const turn = Math.PI / 2
const byKind: Record<string, string> = {
  bench: 'bench',
  tower: 'mesh-tower',
  fire: 'mesh-fire',
  van: 'mesh-van',
  tug: 'mesh-tug',
  utility: 'mesh-utility',
  cabinet: 'mesh-cabinet',
  pendant: 'pendant',
  cart: 'cart',
  hydrant: 'hydrant',
  rack: 'racking',
  hangar: 'shed',
  forklift: 'forklift',
  radar: 'mesh-satel',
  beacon: 'mesh-lighthouse',
  house: 'mesh-villa',
  ship: 'mesh-cargo',
  crane: 'mesh-crane',
  barrier: 'barrier',
  dolly: 'dolly',
  barrel: 'barrel',
  lamp: 'street',
  extinguisher: 'extinguisher',
}

export function useModel(kind: string) {
  return kind in byKind || kind === 'crate' || kind === 'car'
}
const local = new T.Matrix4(),
  normal = new T.Matrix4(),
  quat = new T.Quaternion()
const axis = new T.Vector3(0, 1, 0),
  v = new T.Vector3(),
  size = new T.Vector3()

// Models come in different units, origins and orientations. Compose their
// original node transforms with the world-space obstruction, preserving the
// glTF vertex quantization transform. One instanced draw per rigid material.
export class Library extends T.Group {
  readonly stream: RegionStream
  private loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  private batches = new Map<string, Batch>()
  private last = new T.Vector3(Infinity, Infinity, Infinity)
  private expired = false
  // Fixed vertex/index buffers and GPU-written draw counts are safe to
  // record. Other materials and the foliage shadow pass stay unbundled.
  readonly rocks = new T.BundleGroup()
  private readonly stereoRocks = new T.Group()
  private readonly rockIds = new Set<string>()
  private indexData?: Promise<Record<string, [number[], number[]]>>
  constructor(
    readonly site: Site,
    readonly quality: Quality,
    private visibility: Visibility,
    private assets: Pick<Resources, 'decoder' | 'add' | 'sunlight'>,
  ) {
    super()
    this.stream = new RegionStream(assets, site)
    this.loader.setKTX2Loader(assets.decoder)
    site.props.forEach((prop, i) => this.collect(prop, this.visibility.shifts ? i + 1 : 0))
    this.extras()
    if (this.rockIds.size) this.add(this.rocks)
    for (const [name, batch] of this.batches) assets.add(this.load(name, batch))
  }
  private addModel(
    id: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
    distance = 230,
    variation = 1,
    budget = 256,
    pin = 0,
  ) {
    let batch = this.batches.get(id)
    if (!batch) {
      batch = { spots: [], budget, nearby: [] }
      this.batches.set(id, batch)
    }
    let tilt: T.Quaternion | undefined
    if (['slab', 'granite', 'mesa', 'fin', 'twigs', 'gravel', 'log', 'sorrel', 'stump'].includes(id)) {
      const height = this.site.height,
        r = Math.max(0.3, w * 0.29)
      v.set(height(x - r, z) - height(x + r, z), 2 * r, height(x, z - r) - height(x, z + r)).normalize()
      tilt = new T.Quaternion().setFromUnitVectors(axis, v)
    }
    const shade = variation * this.assets.sunlight(x, z)
    batch.spots.push({
      pin,
      x,
      y,
      z,
      w,
      h,
      d,
      yaw,
      shade,
      tilt,
      distance: distance * distance,
      radius: (tilt ? 0.89 : 0.501) * Math.hypot(w, h, d),
      range: 0,
      span: 0,
      eyeLevel: 0,
      sunLevel: 0,
    })
  }
  private collect(o: Prop, pin: number) {
    const { kind, x, z, w, h, d, seed: t } = o,
      y = o.y - o.h * 0.5
    const id = Math.floor(t * 1000)
    const quarter = id % 2 ? turn : -turn
    const level = this.quality === 'high' ? 1.26 : this.quality === 'medium' ? 1 : 0.63
    if (kind === 'crate') {
      const model = ['case', 'crate', 'tank', 'case', 'crate', 'barrel'][id % 6]
      const tiers = h > 1.72 ? 2 : 1
      for (let floor = 0; floor < tiers; floor++) {
        this.addModel(model, x, y + (floor * h) / tiers, z, w, h / tiers, d, t * 0.07, 87, 0.73 + t * 0.48)
      }
    } else if (kind === 'car') {
      const city = this.site.place.id === 'metro'
      const sign = Math.sign(x - 29 - Math.round((x - 29) / 58) * 58)
      this.addModel(
        id % 3 ? 'mesh-coupe' : 'mesh-hatch',
        x,
        y,
        z,
        d,
        h,
        w,
        city ? sign * turn : quarter,
        city ? 210 : 126,
        0.72 + 0.46 * t,
        48,
      )
    } else if (kind === 'tree' && this.quality !== 'low') {
      const near = this.quality === 'high' ? 47 : 33
      const { model, yaw } = treeProfile(o, this.site.place)
      this.addModel(model, x, y, z, w, h, w, yaw, near, 0.85 + t * 0.28, model === 'sapling' ? 11 : 8, pin)
    } else if (kind === 'boulder') {
      const pool =
        this.site.place.id === 'canyon'
          ? ['sandstone', 'duplex', 'talus', 'mesh-rock', 'talus', 'duplex']
          : this.site.place.id === 'islands'
            ? ['reef', 'escarpment']
            : ['stone', 'lichen']
      const model = pool[id % pool.length]
      this.rockIds.add(model)
      this.addModel(model, x, y, z, w, h, d, t * 6.28, 106 * level, 0.77 + t * 0.37, 256, pin)
    } else if (kind === 'factory') {
      for (let j = -2; j <= 2; j++)
        for (let i = 1; i < h / 5; i++)
          this.addModel(
            'factory-window',
            x - w / 2 - 0.07,
            y + 5 * i - 2,
            z + j * d * 0.173,
            5.2,
            3.1,
            0.35,
            -turn,
            420,
            0.98,
            140,
          )
    } else if (kind === 'tank') {
      this.addModel('valve', x - w / 2 - 0.48, y + 0.45, z - 1.1, 0.83, 1.34, 0.72, turn, 355)
    } else if (kind === 'office') {
      for (let j = -1; j <= 1; j++) {
        this.addModel('cooler', x + j * 2.21, y + h + 1.67, z, 2.01, 1.94, 1.06, 0, 218, 1, 42)
      }
    } else if (kind === 'column' && this.site.place.id === 'garage') {
      this.addModel('sconce', x, y + 2.8, z + d * 0.5 + 0.051, 0.46, 0.36, 0.29, 0, 54, 1, 20)
    } else if (kind === 'hangar') {
      this.addModel('shed', x, y, z, d, h, w, Math.sign(x) * turn, 1800, 0.9 + 0.17 * t)
      for (const q of [-1, 1])
        this.addModel(
          'cooler',
          x + Math.sign(x) * 3.26,
          1.86,
          z + q * (d / 2 + 0.13),
          1.22,
          1.13,
          0.48,
          q < 0 ? Math.PI : 0,
          145,
        )
    } else if (kind === 'rack') {
      this.addModel('racking', x, y, z, d, h, w, Math.sign(x) * turn, 120, 0.84 + 0.28 * t)
    } else if (kind === 'forklift' && x > 0) {
      this.addModel('lift', x, y, z, w, h, d, Math.PI, 250)
    } else if (kind === 'ship') {
      const hull = cargoPlacement(o, this.site.water ?? y + 0.2 * h)
      this.addModel(byKind.ship, x, hull.y, z, d, hull.h, w, -hull.stern * turn, 2200)
    } else if (kind === 'fire' || kind === 'tug' || kind === 'van' || kind === 'forklift' || kind === 'utility') {
      this.addModel(byKind[kind], x, y, z, d, h, w, quarter, 312)
    } else if (kind === 'crane') {
      this.addModel('mesh-crane', x - 14, y, z, w, h, Math.min(19, d), 0, 1540)
    } else if (kind === 'house') {
      const model = t < 0.37 ? 'mesh-villa' : t < 0.58 ? 'barn' : 'lodge'
      this.addModel(
        model,
        x,
        y - 0.34,
        z,
        w,
        h * (model === 'mesh-villa' ? 1.23 : 1.1),
        d,
        id % 2 ? 0 : Math.PI,
        810,
        0.79 + 0.31 * Math.sin(id),
        62,
      )
    } else if (kind === 'bench') {
      if (this.site.indoor) this.addModel('bench', x, y, z, w, h, d, 0, 80)
      else this.addModel('bench', x, y, z, d, h, w, Math.sign(x) * turn, 92)
    } else if (kind === 'cabinet' && !this.site.indoor) {
      this.addModel('mesh-cabinet', x, y, z, w, h, d, 0, 138)
    } else if (kind === 'barrel') {
      this.addModel('barrel', x, y, z, w, h, d, t * 6.28, 112)
    } else if (byKind[kind]) {
      this.addModel(byKind[kind], x, y, z, w, h, d, kind === 'cabinet' ? Math.PI : 0, h > 7 ? 1490 : 146)
    }
  }
  private extras() {
    const { place: p, height } = this.site
    const rng = random(37676)
    if (p.id === 'hangar') {
      for (const side of [-1, 1]) {
        for (let j = -3; j <= 3; j++)
          this.addModel('lamp', side * (p.half - 0.35), 6.82, j * 9.46, 0.56, 0.7, 0.6, side * turn, 95)
      }
    }
    // The glider field keeps its cross strips, taxiways and entire western
    // outlanding area mown. Its breaks of trees are placed with the terrain.
    if (p.indoor || p.id === 'metro' || p.id === 'docks' || p.id === 'meadow') return
    for (let i = 0; i < 3200; i++) {
      const phi = rng() * 6.28,
        distance = 38 + rng() ** 1.7 * 525
      const x = distance * Math.cos(phi),
        z = distance * Math.sin(phi) * 1.6
      if (Math.abs(x) < 28 && Math.abs(z) < 176) continue
      const y = height(x, z)
      if (y < (p.water ?? -Infinity) + 0.48) continue
      const slope =
        Math.hypot(height(x + 0.8, z) - height(x - 0.8, z), height(x, z + 0.8) - height(x, z - 0.8)) / 1.6
      if (slope > 0.72) continue
      if (y > 81 || slope > 0.49) {
        const w = rng() * 10 + 4
        const id =
          p.id === 'canyon'
            ? rng() < 0.66
              ? 'fin'
              : 'mesa'
            : p.id === 'islands'
              ? 'reef'
              : rng() < 0.5
                ? 'slab'
                : 'granite'
        this.addModel(
          id,
          x,
          y - w * 0.46,
          z,
          w,
          w * (0.54 + rng() * 0.14),
          w * 0.74,
          rng() * 6,
          156,
          0.44 + rng() * 0.21,
          18,
        )
      } else {
        const w = 0.46 + rng() * 1.8
        if (p.id === 'canyon') {
          const id = rng() < 0.16 ? 'twigs' : 'scrub'
          this.addModel(
            id,
            x,
            y - 0.14,
            z,
            w,
            w * (id === 'twigs' ? 0.31 : 0.68),
            w * 0.9,
            phi,
            87,
            0.71 + rng() * 0.42,
            95,
          )
        } else if (rng() < 0.15) {
          const stump = rng() < 0.51
          this.addModel(
            stump ? 'stump' : 'log',
            x,
            y - 0.16,
            z,
            w * (stump ? 0.71 : 2.7),
            w * 0.51,
            w * 0.62,
            phi,
            75,
            0.85,
            13,
          )
        } else this.addModel('bush', x, y - 0.16, z, w, w * 0.83, w, rng() * 6, 85, 0.61 + rng() * 0.69, 63)
      }
    }
    if (this.quality !== 'low')
      for (let i = 0; i < 3500; i++) {
        const x = (rng() > 0.5 ? 1 : -1) * (8.95 + rng() ** 2 * 156),
          z = (rng() - 0.5) * 495
        if (Math.abs(x) < 26 && z > -106 && z < 38) continue
        const w = 0.17 + rng() * 0.73
        const y = height(x, z)
        if (y < (p.water ?? -Infinity) || Math.abs(height(x + 0.5, z) - y) > 0.26) continue
        if (p.id === 'canyon' || rng() < 0.094)
          this.addModel(
            'gravel',
            x,
            y - 0.036,
            z,
            w * 2.16,
            w * 0.32,
            w * 1.32,
            rng() * 6.28,
            39,
            0.69 + rng() * 0.31,
            73,
          )
        else
          this.addModel(
            rng() < 0.16 ? 'sorrel' : 'grass',
            x,
            y - 0.048,
            z,
            w,
            w * 0.74,
            w,
            rng() * 6,
            38,
            0.69 + rng() * 0.39,
            164,
          )
      }
  }
  private async rockIndices() {
    if (!this.indexData) {
      this.indexData = fetch('./models/rock-indices.json').then(async (r) => {
        if (!r.ok) throw new AssetError()
        return r.json()
      })
    }
    return this.indexData
  }
  private mountRocks(id: string, b: Batch, mesh: T.Mesh, transform: T.Matrix4, indices: [number[], number[]]) {
    const desert = this.site.place.id === 'canyon'
    const tones =
      id === 'mesh-rock'
        ? [0.61, 0.52, 0.43]
        : desert
          ? id === 'duplex'
            ? [0.39, 0.21, 0.11]
            : [0.56, 0.35, 0.19]
          : [0.62, 0.67, 0.69]
    const items = b.spots.map(({ x, y, z, w, h, d, yaw, shade, pin }) => {
      const transformWorld = new T.Matrix4().compose(
        v.set(x, y, z),
        quat.setFromAxisAngle(axis, yaw),
        size.set(w, h, d),
      )
      return {
        pin,
        transform: transformWorld.multiply(transform),
        color: new T.Color(tones[0] * shade, tones[1] * shade, tones[2] * shade),
      }
    })
    const distances =
      this.quality === 'high'
        ? [0, 113, 398, 7900]
        : this.quality === 'medium'
          ? [0, 77, 313, 5900]
          : [0, 58, 168, 4950]
    const source = mesh.geometry
    source.computeBoundingSphere()
    for (let i = 0; i < 3; i++) {
      const geo = i === 0 ? source : source.clone().setIndex(indices[i - 1])
      // All tiers deliberately use the same bounds and transforms. Their
      // distance tests are mutually exclusive in both the sun and main view.
      this.visibility.add(
        this.rocks,
        geo,
        mesh.material as T.Material,
        items,
        this.quality !== 'low' && i < 2,
        true,
        { min: distances[i], max: distances[i + 1] },
      )
      if (i) geo.dispose()
    }
    source.dispose()
  }
  private async load(id: string, b: Batch) {
    const rock = this.rockIds.has(id)
    const result = await this.loader.loadAsync('./models/' + id + '.glb').catch((cause) => {
      throw new AssetError(cause)
    })
    const src = result.scene
    if (this.expired) {
      disposeTree(src)
      return
    }
    let indices: ModelIndices = new Map()
    let rocks: [number[], number[]] | undefined
    try {
      if (rock) {
        rocks = (await this.rockIndices())[id]
        if (!rocks) throw Error('Missing rock indices')
      } else {
        indices = await readModelIndices(src, result.parser)
      }
    } catch (cause) {
      disposeTree(src)
      throw new AssetError(cause)
    }
    if (this.expired) {
      disposeTree(src)
      return
    }
    if (['lift', 'racking', 'shed', 'bench', 'barn', 'lodge'].includes(id)) batchPaint(src, indices)
    src.updateMatrixWorld(true)
    const box = new T.Box3().setFromObject(src)
    const extent = box.getSize(new T.Vector3())
    const center = box.getCenter(new T.Vector3())
    normal
      .makeScale(1 / extent.x, 1 / extent.y, 1 / extent.z)
      .multiply(local.makeTranslation(-center.x, -box.min.y, -center.z))
    const root = treeRoots[id]
    if (root) {
      // y is normalized from foot to tip. Keep the tip fixed, seat the root
      // on the terrain pin. All index levels use the same affine instance
      // matrix, so Three also applies its inverse transpose to the normals.
      const [x, z] = root
      normal.premultiply(local.set(1, x, 0, -x, 0, 1, 0, 0, 0, z, 1, -z, 0, 0, 0, 1))
    }
    const parts: ModelPart[] = []
    src.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      if (rocks) {
        if (o.material.map) o.material.map.anisotropy = 4
        o.material.envMapIntensity = 0.41
        this.mountRocks(id, b, o, normal.clone().multiply(o.matrixWorld), rocks)
        return
      }
      if (o.material instanceof T.MeshStandardMaterial) {
        if (o.material.map && !o.geometry.hasAttribute('uv')) {
          // The scan's lowest trunk segment ships without UVs. Project the
          // bark over the cylinder in local object space.
          const g = o.geometry,
            position = g.attributes.position
          g.computeBoundingBox()
          const bounds = g.boundingBox!,
            mid = bounds.getCenter(new T.Vector3())
          const uv = new T.BufferAttribute(new Float32Array(position.count * 2), 2)
          for (let k = 0; k < position.count; k++) {
            uv.setXY(
              k,
              Math.atan2(position.getZ(k) - mid.z, position.getX(k) - mid.x) / (2 * Math.PI) + 0.5,
              (position.getY(k) - bounds.min.y) / Math.max(0.001, bounds.max.y - bounds.min.y),
            )
          }
          g.setAttribute('uv', uv)
          for (const tex of [
            o.material.map,
            o.material.normalMap,
            o.material.roughnessMap,
            o.material.metalnessMap,
            o.material.aoMap,
          ]) {
            if (tex) {
              tex.repeat.set(1, 6)
              tex.offset.set(0, 0)
            }
          }
        }
        o.material.envMapIntensity = 0.68
        if (id === 'scrub') {
          o.material.emissive.setHex(0x4d3a22)
          o.material.emissiveIntensity = 0.71
        }
        if (o.material.map) o.material.map.anisotropy = 4
        if (o.material.transparent) {
          o.material.alphaTest = 0.29
          o.material.alphaToCoverage = this.quality !== 'low'
          o.material.transparent = false
        }
        o.material.side = T.DoubleSide
        if (o.material.userData.soarResolution) this.stream.register(id, o.material, b.spots)
      }
      parts.push({ source: o, normalize: normal.clone().multiply(o.matrixWorld) })
    })
    if (!parts.length) return
    appendTreeFoliage(id, parts, this.visibility)
    // The offline errors are relative to the source's largest dimension.
    // Anisotropic placement can stretch a narrow axis more than that one.
    const span = Math.max(extent.x, extent.y, extent.z)
    for (const spot of b.spots) spot.span = span * Math.max(spot.w / extent.x, spot.h / extent.y, spot.d / extent.z)
    const capacity = Math.min(b.budget, b.spots.length)
    b.draws = new ModelDraws(this, parts, indices, capacity, this.quality !== 'low' && id !== 'grass')
    this.last.setScalar(Infinity)
  }
  setStereo(stereo: boolean) {
    if (this.expired) return
    // ArrayCamera sets a viewport for each eye. GPURenderBundleEncoder
    // cannot record setViewport. Reparent the existing indirect draws on
    // entry/exit, keeping their storage, culling and shadow lists intact.
    if (this.rockIds.size) {
      const group = stereo ? this.stereoRocks : this.rocks
      if (group.parent !== this) {
        const old = group === this.rocks ? this.stereoRocks : this.rocks
        this.remove(old)
        if (old.children.length) group.add(...old.children)
        this.add(group)
        this.rocks.needsUpdate = true
      }
    }
  }
  focus(
    pos: T.Vector3,
    view: T.Frustum,
    sun?: T.Frustum,
    camera?: T.PerspectiveCamera,
    pixelHeight = 0,
    velocity?: T.Vector3,
    dt = 0,
    occlusion?: Occlusion,
  ) {
    if (this.expired) return
    this.setStereo(camera instanceof T.ArrayCamera)
    // Legacy callers without a presentation size keep full-resolution geometry.
    const projected = camera && pixelHeight > 0
    if (projected) this.stream.update(camera, view, pixelHeight, velocity, dt)
    const shadowScale = projected && sun ? shadowPixelScale(sun, this.quality === 'high' ? 2048 : 1024) : Infinity
    const shifts = this.visibility.shifts
    // Range membership uses the static placements. Terrain shifts are
    // applied and checked per visible row in ModelDraws every frame.
    const moved = this.last.distanceToSquared(pos) >= 5
    if (moved) this.last.copy(pos)
    for (const b of this.batches.values()) {
      if (!b.draws) continue
      if (moved) {
        const list = b.nearby
        list.length = 0
        for (const spot of b.spots) {
          const dx = pos.x - spot.x,
            dy = pos.y - spot.y - spot.h * 0.5,
            dz = pos.z - spot.z
          spot.range = dx * dx + dy * dy + dz * dz
          if (spot.range < spot.distance) list.push(spot)
        }
        if (list.length > b.budget) {
          list.sort((a, b) => a.range - b.range)
          list.length = b.budget
        }
      }
      b.draws.submit(
        b.nearby,
        view,
        sun,
        camera,
        pixelHeight,
        shadowScale,
        shifts,
        occlusion?.active ? occlusion : undefined,
      )
    }
    if (moved) syncCanopy(this.visibility, this.batches)
  }
  release() {
    if (this.expired) return
    this.expired = true
    this.stream.dispose()
    // Scene disposal traverses the attached meshes and frees all vertex,
    // index and instance buffers together after the stream is stopped.
    this.batches.clear()
    this.indexData = undefined
  }
}
