import type { TerrainPins } from './terrain-pins'
import * as T from 'three/webgpu'
import { texture } from 'three/tsl'
import { blade as rotorBlade, batch, ball, rod as modelRod, paint, group } from './models/parts'
import { Visibility } from './visibility'
import { bridgeDetails } from './bridge'
import { Windsock } from './windsock'
import { Signs } from './signage'
import { facades } from './facades'
import { useModel } from './library'
import type { Prop } from '../world/objects'
import type { Site } from '../world/site'
import type { Vec } from '../sim/arena'
import type { Quality, Resources } from './landscape'

type Shape = 'box' | 'cylinder' | 'shadow' | 'trunk' | 'crown'
type Instance = { transform: T.Matrix4; color: T.Color; pin: number }
const yUp = new T.Vector3(0, 1, 0)
const none = new T.Quaternion()
const unit = new T.Vector3()
const size = new T.Vector3()
const turn = new T.Quaternion()
function crown() {
  const verts: number[] = [],
    uv: number[] = [],
    idx: number[] = [],
    normals: number[] = []
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 4,
      c = Math.cos(a),
      s = Math.sin(a)
    const k = i * 4
    verts.push(-0.5 * c, -0.5, -0.5 * s, 0.5 * c, -0.5, 0.5 * s, 0.52 * c, 0.5, 0.52 * s, -0.52 * c, 0.5, -0.52 * s)
    for (let j = 0; j < 4; j++)
      normals.push(c * (j === 1 || j === 2 ? 0.41 : -0.41), 0.91, s * (j === 1 || j === 2 ? 0.41 : -0.41))
    uv.push(0, 0, 1, 0, 1, 1, 0, 1)
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

function shadow() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const ctx = c.getContext('2d')!,
    g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, '#0009')
  g.addColorStop(0.51, '#0005')
  g.addColorStop(1, '#0000')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  return new T.MeshBasicMaterial({
    map: new T.CanvasTexture(c),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  })
}

// Group by material and geometry. Large populations use GPU-driven draws.
export class Scenery extends T.Group {
  private batches = new Map<string, Instance[]>()
  private materials = new Map<string, T.Material>()
  private geometries: Record<Shape, T.BufferGeometry> = {
    box: new T.BoxGeometry(),
    cylinder: new T.CylinderGeometry(0.5, 0.5, 1, 12),

    trunk: new T.CylinderGeometry(0.18, 0.55, 1, 5),
    crown: crown(),
    shadow: new T.PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5),
  }
  private rotating: T.Group[] = []
  private socks: Windsock[] = []
  private pin = 0
  readonly visibility: Visibility
  readonly signs = new Signs()
  constructor(
    readonly site: Site,
    readonly quality: Quality,
    readonly resources: Resources,
    pins?: TerrainPins,
  ) {
    super()
    this.visibility = new Visibility(pins?.shifts)
    if (!site.indoor && site.place.id !== 'docks') {
      for (const k of site.place.id === 'islands' ? ['island_tree_01', 'island_tree_02'] : ['fir', 'pine']) {
        const map = resources.texture(k)
        map.anisotropy = 4
        this.materials.set(
          k,
          new T.MeshBasicMaterial({ map, side: T.DoubleSide, alphaTest: 0.28, alphaToCoverage: true }),
        )
      }
    }
    if (site.place.id === 'metro' || site.place.id === 'docks') this.add(facades(site.props, !!site.place.night))
    this.materials.set('lit', new T.MeshLambertMaterial())
    this.materials.set(
      'shine',
      new T.MeshBasicMaterial({
        toneMapped: false,
        color: new T.Color().setScalar(site.place.id === 'garage' ? 6.7 : site.indoor ? 6.1 : 3.55),
      }),
    )
    this.materials.set('shadow', shadow())
    for (let i = 0; i < site.props.length; i++) {
      this.pin = pins && Number.isFinite(pins.ground[i]) ? i + 1 : 0
      this.addProp(site.props[i])
    }
    this.pin = 0
  }
  private instance(
    shape: Shape,
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    texture = 'lit',
    q = none,
  ) {
    const key = shape + ':' + texture
    let list = this.batches.get(key)
    if (!list) {
      list = []
      this.batches.set(key, list)
    }
    list.push({
      pin: this.pin,
      transform: new T.Matrix4().compose(unit.set(x, y, z), q, size.set(w, h, d)),
      color: new T.Color(c).multiplyScalar(this.resources.sunlight(x, z)),
    })
  }
  block(c: string, x: number, y: number, z: number, w: number, h: number, d: number, tex = 'lit', yaw = 0) {
    this.instance('box', c, x, y, z, w, h, d, tex, yaw ? turn.setFromAxisAngle(yUp, yaw) : none)
  }
  beam(c: string, start: Vec, end: Vec, w: number, tex = 'lit', round = false) {
    const a = new T.Vector3(...start),
      b = new T.Vector3(...end),
      length = a.distanceTo(b)
    const mid = a.clone().lerp(b, 0.5)
    this.instance(
      round ? 'cylinder' : 'box',
      c,
      mid.x,
      mid.y,
      mid.z,
      w,
      length,
      w,
      tex,
      turn.setFromUnitVectors(yUp, b.sub(a).normalize()),
    )
  }
  round(c: string, x: number, y: number, z: number, w: number, h: number, tex = 'lit') {
    this.instance('cylinder', c, x, y, z, w, h, w, tex)
  }
  finish() {
    for (const [key, items] of this.batches) {
      const [shape, tex] = key.split(':')
      const s = shape as Shape
      let material = this.materials.get(tex)
      if (!material) {
        const map = this.resources.texture(tex)
        const mat = new T.MeshLambertNodeMaterial()
        mat.colorNode = texture(map).rgb.mul(0.82).add(0.38)
        material = mat
        this.materials.set(tex, material)
      }
      const lit = tex !== 'shadow' && tex !== 'shine'
      // A standalone compute pass costs more than a small direct draw.
      // Terrain attachments also need a pass to shift their matrices.
      if (items.length >= 1536 || items.some((item) => item.pin)) {
        this.visibility.add(this, this.geometries[s], material, items, lit && this.quality !== 'low', lit)
        continue
      }
      const mesh = new T.InstancedMesh(this.geometries[s], material, items.length)
      items.forEach(({ transform, color }, i) => {
        mesh.setMatrixAt(i, transform)
        mesh.setColorAt(i, color)
      })
      mesh.receiveShadow = lit
      mesh.castShadow = mesh.receiveShadow && this.quality !== 'low'
      mesh.computeBoundingSphere()
      this.add(mesh)
    }
    this.batches.clear()
    this.signs.attach(this)
  }
  tick(dt: number, clock: number) {
    for (const r of this.rotating) r.rotation.z += dt * (0.74 + this.site.windSpeed * 0.073)
    for (const sock of this.socks) sock.pose(clock)
  }
  private addProp(o: Prop) {
    const site = this.site,
      p = site.place
    const { x, y, z, w, h, d, seed: t, kind } = o,
      base = y - h * 0.5,
      top = base + h
    const night = p.night,
      garage = p.id === 'garage'
    const id = Math.floor(t * 1000)
    const pick = (...s: string[]) => s[id % s.length]
    const block = this.block.bind(this),
      bar = this.beam.bind(this),
      round = this.round.bind(this)
    const steel = '#657684',
      black = '#243142',
      yellow = '#ffad1c',
      light = '#ecf1eb'
    const metal = 'corrugated_iron_02'
    if (kind === 'tree') {
      this.instance('trunk', '#604737', x, base + h * 0.28, z, 0.112 * w, 0.56 * h, 0.112 * w)
      const coast = site.place.id === 'islands'
      const species = coast ? (id % 2 ? 'island_tree_01' : 'island_tree_02') : id % 2 ? 'fir' : 'pine'
      const crownWidth = coast ? h * 1.053 : h * 0.5
      if (night) {
        block('#434951', x, 0.17, z, 2.45, 0.34, 2.45)
        block('#213636', x, 0.36, z, 2.1, 0.09, 2.1)
        for (const a of [-1, 1]) block('#68b7de', x, 0.21, z + 1.23 * a, 1.93, 0.048, 0.02, 'shine')
      }
      this.instance(
        'crown',
        night ? pick('#607d98', '#998c74', '#89abc5') : pick('#f3ffed', '#d9ebda', '#d5e4de', '#a6c6bd'),
        x,
        y,
        z,
        crownWidth,
        h,
        crownWidth,
        species,
        turn.setFromAxisAngle(yUp, t * 6),
      )
      if (night) this.instance('shadow', '#ffffff', x, base + 0.026, z, w * 1.51, 1, w * 1.51, 'shadow')
      return
    }
    // All rock LODs come from the same PBR scan in Library.
    if (kind === 'boulder') return
    if (kind === 'cactus') {
      const color = pick('#657743', '#878a4e', '#85914b')
      round(color, x, y, z, w * 0.25, h)
      for (const s of [-1, 1]) {
        const y1 = y + s * 0.17 * h
        block(color, x + s * 0.16 * w, y1, z, 0.34 * w, 0.18 * w, 0.18 * w)
        round(color, x + s * 0.32 * w, y1 + h * 0.12, z, w * 0.16, h * 0.29)
      }
      return
    }
    if (kind !== 'bridge' && kind !== 'beam' && kind !== 'pendant' && base >= -0.1 && h < 110 && w > 0.4)
      this.instance('shadow', '#ffffff', x, base + 0.018, z, w * 1.73, 1, d * 1.69, 'shadow')
    if (kind === 'car' && p.id === 'metro') {
      const lane = Math.sign(x - 29 - Math.round((x - 29) / 58) * 58)
      for (const s of [-1, 1]) {
        block('#f43918', x + s * 0.56, 0.58, z + lane * d * 0.481, 0.34, 0.128, 0.13, 'shine')
        block('#b0dafa', x + s * 0.56, 0.58, z - lane * d * 0.481, 0.38, 0.112, 0.13, 'shine')
      }
    }
    if (kind === 'house') {
      const xx = x + (t > 0.5 ? 1 : -1) * 7.64
      // Timber pickets, an open entrance and a garden wall. Each post
      // samples the ground beneath it on the unflattened terrain.
      for (let i = 0; i < 8; i++) {
        const px = xx + (x - xx) * i * 0.097,
          pz = z + 9.34
        const y = site.height(px, pz)
        block('#775b45', px, y + 0.51, pz, 0.087, 1.06, 0.093)
        if (i < 7) {
          const nx = xx + (x - xx) * (i + 1) * 0.097,
            ny = site.height(nx, pz)
          for (const dy of [0.34, 0.79]) bar('#aa865d', [px, y + dy, pz], [nx, ny + dy, pz], 0.073)
        }
      }
    }
    if (kind === 'hangar') {
      const side = Math.sign(x)
      const bay = 3 + Math.round(z / 35) + (side > 0 ? 3 : 0)
      const plateZ = z + side * 8.77
      this.signs.put(31 + bay, x - side * w * 0.5, 4.28, plateZ, 2.71, 0.73, (-side * Math.PI) / 2)
      block('#182532', x - side * (w * 0.5 - 0.067), 4.28, plateZ, 0.103, 0.79, 2.79)
      for (const mount of [-1, 1])
        block('#374356', x - side * (w * 0.5 - 0.089), 4.96, plateZ + mount * 1.06, 0.072, 0.78, 0.067)
      for (const sign of [-1, 1]) {
        // Parking stripes and a hatched safe lane along the tooling wall.
        block('#e4b538', x, 0.016, z + sign * 3.18, 8.1, 0.011, 0.075)
        block('#dbd8cd', x - side * 3.96, 0.016, z + sign * 2.48, 0.071, 0.011, 1.36)
        for (let j = -6; j <= 6; j++)
          block(
            j % 2 ? '#e8bb48' : '#424541',
            x + side * 3.22,
            0.015,
            z + j * 0.38 + sign * 6.72,
            0.61,
            0.011,
            0.153,
            'lit',
            0.56,
          )
      }
      for (let j = -3; j <= 3; j++) block('#dddacd', x + side * 0.96 * j, 0.016, z, 0.46, 0.012, 0.061)
    }
    if (useModel(kind)) return
    switch (kind) {
      case 'column':
        block(garage ? '#627183' : '#374353', x, y, z, w, h, d, 'concrete_wall_004')
        for (const s of [-1, 1]) block(garage ? '#688aaf' : steel, x, y, z + s * d * 0.48, w * 1.28, h, 0.085)
        block(
          garage ? (z < 0 ? '#ff4087' : '#00e4ed') : yellow,
          x,
          base + 1.32,
          z,
          w + 0.26,
          0.48,
          d + 0.13,
          garage ? 'shine' : 'lit',
        )
        for (let i = 0; i < 4; i++)
          block(i % 2 === 0 ? black : yellow, x, base + 0.13 + 0.24 * i, z, w + 0.24, 0.24, d + 0.15)
        break
      case 'beam':
        block(yellow, x, y, z, w, h, d)
        for (const s of [-1, 1]) block(black, x, y + s * h * 0.41, z, w, 0.095, d + 0.12)
        block('#fff5d8', x, base - 0.04, z, w * 0.67, 0.075, 0.18, 'shine')
        break
      case 'container': {
        const c = pick('#933c28', '#22728c', '#a84428', '#2c709b', '#689392', '#dc7d34', '#369691', '#28435e')
        block(c, x, y, z, w, h, d, metal)
        for (const s of [-1, 1]) {
          block(steel, x, base + 0.1, z + s * d * 0.49, w, 0.14, 0.12)
          block('#ccc9b9', x, y, z + s * d * 0.502, w * 0.015, h * 0.9, 0.034)
          block('#504947', x, y + s * h * 0.46, z, w + 0.01, 0.09, d + 0.06)
          for (let j = 0; j < 12; j++) block(c, x + s * w * 0.5, y, z + d * (j / 12 - 0.46), 0.045, h * 0.88, 0.066)
          for (const a of [-1, 1]) {
            block('#bcbfbd', x + s * w * 0.28, y, z + a * (d * 0.5 + 0.05), 0.047, h * 0.86, 0.057)
            // Locking bars, handles, top/bottom cam keepers and corner castings.
            for (const v of [-1, 1]) {
              block(steel, x + s * w * 0.28, y + v * h * 0.35, z + a * (d * 0.5 + 0.073), 0.131, 0.077, 0.061)
              block(
                '#373c3e',
                x + s * (w * 0.5 - 0.088),
                y + v * (h * 0.5 - 0.076),
                z + a * (d * 0.5 + 0.025),
                0.17,
                0.16,
                0.129,
              )
            }
            block('#d2c8ad', x + s * w * 0.214, y - h * 0.164, z + a * (d * 0.5 + 0.092), w * 0.166, 0.061, 0.058)
          }
          const signWidth = Math.min(4.14, d * 0.52)
          this.signs.put(
            id % 8,
            x + s * (w * 0.5 + 0.044),
            y + 0.18,
            z,
            signWidth,
            signWidth * 0.26,
            (s * Math.PI) / 2,
          )
          this.signs.put(
            8 + (id % 8),
            x - 0.039,
            y + h * 0.197,
            z + s * (d * 0.5 + 0.101),
            1.08,
            0.31,
            s < 0 ? Math.PI : 0,
          )
        }
        break
      }
      case 'windsock': {
        round(light, x, y, z, 0.088, h)
        round(steel, x, base + 0.16, z, 0.34, 0.32)
        round('#fd7628', x, top - 0.26, z, 0.107, 0.48)
        round(steel, x, top, z, 0.163, 0.087)
        const cloth = new Windsock(this.site, x, top, z)
        this.socks.push(cloth)
        this.add(cloth)
        break
      }
      case 'turbine': {
        this.instance('trunk', '#dddeda', x, y, z, 5, h, 5)
        block('#ececec', x, top, z, 3, 3, 7)
        const pivot = new T.Group()
        pivot.position.set(x, top, z - 3.7)
        pivot.rotation.z = t * 5
        const coating = paint(0xe4e8eb, 0.1, 0.51),
          tip = paint(0xdf512c)
        ball(pivot, coating, 0, 0, 0, 1.73, 1.73, 2.57)
        for (let i = 0; i < 3; i++) {
          const root = group(pivot)
          root.rotation.z = (i * Math.PI * 2) / 3
          const r = w * 0.49
          modelRod(root, coating, [0.89, 0, 0], [r * 0.17, 0, 0], 0.69)
          rotorBlade(root, coating, r, w * 0.038, 0.11, 0.918, 0.56)
          rotorBlade(root, tip, r, w * 0.033, 0.918, 1, 0.56)
        }
        batch(pivot)
        block('#ed5838', x, top + 1.61, z + 2, 0.38, 0.24, 0.41, 'shine')
        block('#47525d', x, base + 2.33, z - 1.97, 1.29, 3.19, 0.46)
        for (const s of [-1, 1]) block('#b0baba', x + 0.48 * s, y, z + 1.36, 0.092, h, 0.14)
        this.rotating.push(pivot)
        this.add(pivot)
        break
      }
      case 'pier': {
        bridgeDetails(this, o)
        block('#a6a9a7', x, y, z, w * 0.84, h, d * 0.82, 'concrete_wall_004')
        for (const side of [-1, 1]) {
          block('#b7b9b3', x + w * 0.397 * side, y, z, w * 0.18, h, d * 0.97)
          block('#bfc0bc', x, y, z + d * 0.402 * side, w * 0.78, h, 0.33)
        }
        block('#c5c8c7', x, top - 0.89, z, w * 1.1, 1.83, d * 1.1)
        block('#737672', x, base + 6, z, w * 1.21, 3, d * 1.15)
        if (h > 60) {
          block('#f85432', x, top + 0.23, z, 0.84, 0.49, 0.64, 'shine')
          for (let j = 0; j < 3; j++) block('#d4c4a6', x, top - 11 - j * 17, z, w * 0.64, 1.7, 19.2)
        }
        break
      }
      case 'bridge':
        bridgeDetails(this, o)
        block('#586271', x, y, z, w, h, d)
        for (const s of [-1, 1]) {
          const sideZ = z + s * d * 0.49
          block('#d9d6d0', x, top + 0.28, sideZ, w, 0.53, 0.3)
          block('#c7d0d4', x, top + 1.03, sideZ, w, 0.09, 0.115)
          block('#858e97', x, base - 0.44, z + s * d * 0.32, w, 0.9, 0.49)
          block('#f5ede3', x, top + 0.028, z + s * d * 0.418, w, 0.04, 0.142)
          for (let j = -5; j <= 5; j++) block('#9fa3a2', x + (j * w) / 11, top + 0.78, sideZ, 0.083, 0.58, 0.086)
          const lampX = x + s * w * 0.246
          round('#7c8486', lampX, top + 3.91, sideZ, 0.13, 7.82)
          bar('#a1aba4', [lampX, top + 7.67, sideZ], [lampX, top + 8.09, sideZ - 2.41 * s], 0.134)
          block(night ? '#ffcf72' : '#c8d3d4', lampX, top + 8.07, sideZ - 2.51 * s, 0.42, 0.17, 1.13, 'shine')
          for (let j = -3; j <= 3; j++)
            block('#e0dcba', x + (j * w) / 7, top + 0.03, z + s * d * 0.21, w * 0.078, 0.04, 0.17)
        }
        block('#f4c060', x, top + 0.045, z, w, 0.04, 0.19)
        break
      case 'office': {
        // The high-rise shell and windows share one instanced shader.
        if (night) {
          const trim = pick('#73f2ff', '#ff68ad', '#ffc981', '#68a8f6')
          if (Math.abs(x) < 490 && Math.abs(z) < 516) {
            for (const side of [-1, 1]) {
              const ax = x + side * (w * 0.5 + 0.12),
                az = z + side * d * 0.13
              block('#172436', ax, 3.91, az, 1.94, 0.45, d * 0.61)
              block(trim, ax + side * 0.98, 3.88, az, 0.07, 0.087, d * 0.58, 'shine')
              for (const sign of [-1, 1]) {
                const v = az + d * 0.274 * sign
                block('#394553', ax + side * 0.66, 1.88, v, 0.236, 3.75, 0.228)
                block(trim, ax + side * 0.78, 1.95, v, 0.065, 3.31, 0.062, 'shine')
              }
              block('#1d2634', ax, 4.71, az, 0.75, 1.35, 6.65)
              this.signs.put(
                16 + ((id + (side + 1) * 2) % 8),
                ax + side * 0.392,
                4.74,
                az,
                6.42,
                1.21,
                (side * Math.PI) / 2,
              )
              if (h > 63 && t > 0.47) {
                const height = Math.min(9.3, h * 0.093)
                const board = side * (d * 0.5 + 0.478)
                block('#14171f', x, top - height, z + board, w * 0.79, height, 0.94)
                this.signs.put(
                  16 + (id % 8),
                  x,
                  top - height,
                  z + board + side * 0.49,
                  w * 0.78,
                  height * 0.95,
                  side < 0 ? Math.PI : 0,
                )
              }
            }
          }
          if (h < 32) {
            for (const a of [-1, 1]) {
              block('#505462', x, top + 0.091, z + a * d * 0.5, w + 0.58, 0.41, 0.45)
              block(trim, x, top - 0.09, z + a * (d * 0.5 + 0.228), w, 0.11, 0.048, 'shine')
            }
            for (let k = -1; k <= 1; k++) block('#152435', x + k * w * 0.2, top + 1.89, z, w * 0.169, 0.35, d * 0.48)
          }
        }
        block('#202934', x, top + 0.79, z, w * 0.62, 1.6, d * 0.65)
        block('#596474', x, top + 1.63, z, w * 0.635, 0.15, d * 0.66)
        for (const v of [-1, 1]) {
          block('#4c5a6e', x, top + 0.28, z + v * (d * 0.5 - 0.15), w, 0.56, 0.25)
          block('#4c5a6e', x + v * (w * 0.5 - 0.15), top + 0.28, z, 0.25, 0.56, d)
          if (night && t > 0.62)
            block(pick('#36beff', '#e59029', '#ec3e7c'), x + v * w * 0.5, y, z, 0.23, h, 0.44, 'shine')
          if (h > 120) {
            round('#344459', x + v * w * 0.21, top + 4.4, z, 0.32, 7.3)
            round('#ff3426', x + v * w * 0.21, top + 8.07, z, 0.64, 0.34, 'shine')
          }
          if (t > 0.45) block('#202a35', x + v * w * 0.37, y, z, w * 0.086, h, d * 1.013)
        }
        if (t > 0.52) block(night ? '#27e8ff' : '#c29c75', x, top - 1.78, z, w + 0.1, 0.47, d + 0.1, 'shine')
        break
      }
      case 'tank':
      case 'pipe':
        round('#bac4c7', x, y, z, w, h)
        for (let j = 1; j < 5; j++)
          round(kind === 'tank' ? steel : '#b45943', x, base + (j * h) / 5, z, w + 0.24, h * 0.054)
        round('#cbd4db', x, top, z, w + 0.3, 0.6)
        if (kind === 'tank') {
          for (let i = 0; i < 28; i++) {
            const a = (i * Math.PI) / 14,
              b = ((i + 1) * Math.PI) / 14
            const u = x + w * 0.48 * Math.cos(a),
              v = z + w * 0.48 * Math.sin(a)
            round(steel, u, top + 0.79, v, 0.085, 1.3)
            bar(
              steel,
              [u, top + 1.43, v],
              [x + w * 0.48 * Math.cos(b), top + 1.43, z + w * 0.48 * Math.sin(b)],
              0.11,
            )
          }
          for (const sign of [-1, 1]) round(steel, x - w * 0.511, y, z + 0.46 * sign, 0.12, h)
          for (let j = 0; j < h / 0.55; j++) block(steel, x - w * 0.514, base + j * 0.55, z, 0.115, 0.073, 1.03)
        }
        break
      case 'factory':
        block('#aba09a', x, y, z, w, h, d, metal)
        block('#6a7177', x, top, z, w + 2, 2, d + 2)
        break
      case 'antenna':
        // A square, tapered radio mast, diagonal lattice and service decks.
        for (let j = 0; j < 17; j++) {
          const a = j / 17,
            b = (j + 1) / 17,
            r = w * (0.51 - 0.41 * a),
            q = w * (0.51 - 0.41 * b)
          const c = j % 4 < 2 ? '#e25544' : '#e7e2d9'
          const lo = base + a * h,
            hi = base + b * h
          for (const sx of [-1, 1])
            for (const sz of [-1, 1]) {
              bar(c, [x + sx * r, lo, z + sz * r], [x + sx * q, hi, z + sz * q], 0.28)
              bar(c, [x + sx * r, lo, z + sz * r], [x - sx * q, hi, z + sz * q], 0.126)
              bar(c, [x + sx * r, lo, z + sz * r], [x + sx * q, hi, z - sz * q], 0.126)
            }
          if (j % 4 === 0 || j === 16) {
            block(steel, x, hi, z, q * 2.64, 0.44, q * 2.64)
            for (const side of [-1, 1]) {
              block('#ff3423', x + side * q, hi + 0.44, z, 0.42, 0.52, 0.42, 'shine')
              block('#e5e8ec', x + side * q, hi + 1.83, z, 0.46, 2.4, 1.16)
            }
          }
        }
        round('#fb3426', x, top + 0.39, z, 1, 0.81, 'shine')
        break
    }
  }
}
