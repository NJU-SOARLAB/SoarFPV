import { microSurface } from './pavement'
import { stayRadius } from '../world/stays'
import { meadowBays, meadowLinks } from '../world/meadow'
import * as T from 'three/webgpu'
import { cameraPosition, positionWorld, texture, float, wgslFn } from 'three/tsl'
import { streets } from './streets'
import { panelHeight } from './ground-paint'
import { runwayLights } from './runway-lights'
import { random } from '../sim/math'
import type { Scenery } from './props'

// Evaluate the virtual ceiling strip reflected by a rough patch of concrete.
// A single periodic grid models all 45 emitters without another scene render.
const lampImage = wgslFn<T.Node[]>(`
fn lightGrid(p:vec3f,eye:vec3f,tex:vec3f,car:f32)->vec3f{
  let ray=normalize(p-eye);
  let n=normalize(vec3f(.068*(tex.x-.5),1.,.068*(tex.y-.5)));
  let r=reflect(ray,n);
  let lampPos=p.xz+r.xz*mix(10.44,3.82,car)/max(.04,r.y);
  let spacing=mix(vec2f(8.,7.7),vec2f(9.,9.24),car);
  let grid=lampPos/spacing;
  let cell=round(grid);
  let local=abs(grid-cell)*spacing;
  let inside=step(abs(cell.x),2.)*step(abs(cell.y),4.);
  let blur=mix(1.55,1.18,car)+abs(tex.x-.5)*2.8;
  let distance=max(local-vec2f(.2,1.55),vec2f(0.))/blur;
  let tubes=exp(-1.28*dot(distance,distance))*inside;
  let f=.033+.967*pow(1.-clamp(-ray.y,0.,1.),4.);
  let lampTint=mix(vec3f(1.,.889,.687),vec3f(.62,.84,1.),car);
  let bright=tubes*lampTint*mix(.22,.29,car)*(.15+f)*(.32+.85*tex.y);
  let tint=mix(vec3f(.014,.19,.3),vec3f(.33,.017,.083),smoothstep(-.1,.1,r.x));
  let edges=exp(-abs(abs(lampPos.x)-26.)*.54)*step(abs(lampPos.y),42.);
  return (bright+tint*edges*f*car)*smoothstep(.025,.11,r.y);
}`)

// Only the shadow camera sees these masks. Their openings match the glazed
// wall, including the steel mullions already in the colour pass.
function skylights(s: Scenery, w: number, d: number, h: number) {
  const segments: number[][] = []
  const strip = (y: number, z: number, height: number, width: number) =>
    segments.push([w, y, z, 0.14, height, width])
  strip(3.575, 0, 7.15, d * 2)
  strip((10.45 + h) / 2, 0, h - 10.45, d * 2)
  for (let i = -3; i < 3; i++) strip(8.8, (i + 0.5) * 8.2, 3.3, 2.6)
  const outer = 3 * 8.2 + 2.8
  for (const side of [-1, 1]) strip(8.8, (side * (outer + d)) / 2, 3.3, d - outer)
  segments.push([0, h + 0.025, 0, 2 * w, 0.08, 2 * d], [0, h / 2, -d - 0.04, 2 * w, h, 0.08])
  const masks = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), segments.length)
  masks.layers.set(1)
  masks.castShadow = true
  segments.forEach(([x, y, z, width, height, depth], i) =>
    masks.setMatrixAt(i, new T.Matrix4().makeScale(width, height, depth).setPosition(x, y, z)),
  )
  s.add(masks)
}
function panel(
  s: Scenery,
  tex: string,
  color: string,
  w: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry = 0,
  repeat = 6,
) {
  const map = s.resources.texture(tex)
  const mat = new T.MeshStandardNodeMaterial({ map, color, roughness: 0.79, side: T.DoubleSide })
  if (
    s.quality !== 'low' &&
    ['metal_plate', 'hangar_concrete_floor', 'concrete_wall_004', 'corrugated_iron_02', 'asphalt_02'].includes(tex)
  ) {
    mat.normalMap = s.resources.texture(tex + '-normal')
    mat.normalScale.setScalar(tex === 'asphalt_02' ? 0.74 : tex === 'hangar_concrete_floor' ? 0.62 : 0.83)
    mat.roughnessMap = s.resources.texture(tex + '-rough')
    mat.roughness = tex === 'hangar_concrete_floor' ? 0.68 : 1
    mat.metalness = tex === 'metal_plate' || tex === 'corrugated_iron_02' ? 0.53 : 0.04
    if (Math.abs(rx + Math.PI / 2) < 0.01 && (tex === 'asphalt_02' || tex === 'hangar_concrete_floor'))
      microSurface(mat, tex === 'asphalt_02')
    if (s.site.indoor && tex === 'hangar_concrete_floor') {
      mat.emissiveNode = lampImage(
        positionWorld,
        cameraPosition,
        texture(mat.normalMap).rgb,
        float(s.site.place.id === 'garage' ? 1 : 0),
      ) as T.Node<'vec3'>
    }
  }
  // Put repeats in geometry. Cloning a map before the image arrives can
  // leave a blank panel and duplicates mip chains on some backends.
  const geometry = new T.PlaneGeometry(w, d)
  const uv = geometry.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / repeat, (uv.getY(i) * d) / repeat)
  const plane = new T.Mesh(geometry, mat)
  plane.rotation.set(rx, ry, 0)
  plane.position.set(x, y, z)
  plane.receiveShadow = true
  s.add(plane)
  return plane
}

function sign(
  s: Scenery,
  label: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  yaw: number,
  bg = '#182633',
  ink = '#d2ff2c',
  flat = false,
) {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 256
  const ctx = c.getContext('2d')!
  if (bg) {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, 1024, 256)
    ctx.fillStyle = ink
    for (let i = 0; i < 4; i++) {
      ctx.beginPath()
      ctx.moveTo(i * 52, 256)
      ctx.lineTo(i * 52 + 91, 0)
      ctx.lineTo(i * 52 + 116, 0)
      ctx.lineTo(i * 52 + 25, 256)
      ctx.fill()
    }
  }
  ctx.fillStyle = ink
  ctx.textAlign = 'center'
  ctx.font = 'italic 1000 190px sans-serif'
  ctx.fillText(label, bg ? 641 : 512, 198, bg ? 692 : 1010)
  const map = new T.CanvasTexture(c)
  map.anisotropy = 8
  map.colorSpace = T.SRGBColorSpace
  const p = new T.Mesh(
    new T.PlaneGeometry(w, h),
    flat
      ? new T.MeshLambertMaterial({ map, transparent: true, depthWrite: false, opacity: 0.89, alphaTest: 0.04 })
      : new T.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.15, toneMapped: false }),
  )
  p.position.set(x, y, z)
  p.rotation.y = yaw
  if (flat) {
    p.rotateX(-Math.PI / 2)
    p.receiveShadow = true
    p.renderOrder = -2
  }
  s.add(p)
}
function stripe(s: Scenery, c: string, x: number, z: number, w: number, d: number, angle = 0) {
  s.paint.put(c, x, z, w, d, angle)
}
function pad(s: Scenery, x: number, z: number, r: number, c: string) {
  const g = new T.RingGeometry(r * 0.93, r, 56)
  const mesh = new T.Mesh(
    g,
    new T.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.92, depthWrite: false }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(x, panelHeight(s, x) + 0.0008, z)
  mesh.renderOrder = -2
  s.add(mesh)
  for (const dir of [-1, 1]) s.paint.put(c, x + dir * r * 0.29, z, r * 0.14, r * 0.97, 0, 'pad')
  s.paint.put(c, x, z, r * 0.449, r * 0.12, 0, 'pad')
}
function arrow(s: Scenery, x: number, z: number, c: string, yaw = 0) {
  stripe(s, c, x, z, 0.22, 1.76, yaw)
  for (const dir of [-1, 1])
    stripe(
      s,
      c,
      x + 0.36 * dir * Math.cos(yaw) - Math.sin(yaw) * 0.66,
      z - 0.66 * Math.cos(yaw) - 0.36 * dir * Math.sin(yaw),
      0.219,
      1.2,
      dir * 0.72 + yaw,
    )
}

function meridian(s: Scenery) {
  const white = '#efeee3',
    yellow = '#f7ba3c'
  // Flat white cloth markers delineate the 30 × 450 m grass lane.
  // No freestanding boards, cones or lamps on this side of the field.
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      stripe(s, white, -42 + side * 12, end * 225, 6.8, 1.2)
      stripe(s, white, -42 + side * 14.8, end * 220, 1.2, 8.9)
    }
    for (let j = -2; j <= 2; j++) stripe(s, white, -42 + side * 14.8, j * 75, 1.05, 4.8)
  }
  panel(s, 'asphalt_02', '#989a9b', 22, 480, 0, 0.006, 0, -Math.PI / 2, 0, 9)
  panel(s, 'hangar_concrete_floor', '#f4e6ce', 38, 260, 67, 0.004, 0, -Math.PI / 2, 0, 8)
  runwayLights(s)
  for (const z of meadowLinks) {
    panel(s, 'hangar_concrete_floor', '#f4e6ce', 37, 12, 29.5, 0.004, z, -Math.PI / 2, 0, 8)
    stripe(s, yellow, 33, z, 42, 0.17)
    for (const side of [-1, 1]) stripe(s, yellow, 29.5, z + side * 5.57, 37, 0.13)
    // Stop bars at the eastern limit of the protected runway strip.
    for (const x of [33.2, 33.53]) {
      stripe(s, yellow, x, z, 0.16, 10.8)
      for (let i = -4; i <= 4; i++) stripe(s, yellow, x - 0.65, z + i * 1.2, 0.16, 0.64)
    }
  }
  stripe(s, yellow, 54, 0, 0.17, 232)
  for (const z of meadowBays) {
    stripe(s, yellow, 61.75, z, 15.5, 0.14)
    stripe(s, yellow, 67.3, z, 0.14, 3.6)
    for (const side of [-1, 1]) {
      stripe(s, white, 64.5, z + side * 9.95, 11, 0.14)
      stripe(s, white, 59, z + side * 8.66, 0.14, 2.72)
    }
  }
  for (const side of [-1, 1]) {
    // Interrupt the eastern edge line at the two runway exits.
    if (side < 0) stripe(s, white, -10.15, 0, 0.26, 476)
    else {
      stripe(s, white, 10.15, 0, 0.26, 170)
      for (const end of [-1, 1]) stripe(s, white, 10.15, end * 167.5, 0.26, 141)
    }
    stripe(s, white, 0, 238 * side, 20.5, 0.54)
    for (let i = 1; i <= 4; i++)
      for (const wing of [-1, 1]) stripe(s, white, wing * (2.07 * i - 0.25), side * 229, 1.07, 12.5)
    for (const x of [-6, 6]) {
      stripe(s, white, x, side * 159, 2.33, 15)
      for (const bar of [-1, 1]) stripe(s, white, x + 0.64 * bar, side * 190, 0.7, 9)
    }
    // Runway identifiers use the same abraded paint as the piano keys.
    const digit = (x: number, segments: string) => {
      for (const [i, k] of ['a', 'g', 'd'].entries())
        if (segments.includes(k)) stripe(s, white, side * x, side * (211 + 4 * (i - 1)), 3.62, 0.75)
      for (const [i, k] of ['f', 'b', 'e', 'c'].entries())
        if (segments.includes(k))
          stripe(s, white, side * (x + (i % 2 ? 1.44 : -1.44)), side * (211 + (i < 2 ? -2 : 2)), 0.74, 3.37)
    }
    if (side > 0) {
      digit(-2.42, 'abgcd')
      digit(2.42, 'afgecd')
    } else {
      stripe(s, white, 1.78, -211, 0.75, 8.75)
      stripe(s, white, 2.58, -207.55, 0.75, 2.01, 0.81)
      digit(2.42, 'abgcdfe')
    }
  }
  for (let j = -12; j <= 12; j++) if (j !== 2) stripe(s, white, 0, j * 16, 0.3, 8)
  pad(s, 0, 32, 1.52, yellow)
  // Eight-point compass on the stand beside the tower, north up. The
  // survey ring and needle share the same paint batch as the runway.
  for (let i = 0; i < 32; i++) {
    const a = (Math.PI * i) / 16
    const offset = (distance: number) => [64 + distance * Math.sin(a), 106 - distance * Math.cos(a)]
    const [x, z] = offset(5.4)
    stripe(s, white, x, z, 0.83, 0.14, -a)
    if (i % 4) continue
    const length = i % 8 ? 2.75 : 4.9
    for (const side of [-1, 1]) {
      const [u, v] = offset(length * 0.5)
      stripe(
        s,
        !i ? yellow : white,
        u + side * 0.29 * Math.cos(a),
        v + side * 0.29 * Math.sin(a),
        0.21,
        length,
        -a + side * Math.atan(0.58 / length),
      )
    }
  }
  sign(s, 'MERIDIAN', 64, 0.005, 116, 14.5, 4.65, 0, '', white, true)
}

export function airfield(s: Scenery) {
  const p = s.site.place,
    rng = random(14281)
  const yellow = '#ffc542',
    white = '#ebebdf',
    steel = '#536378'
  const b = s.block.bind(s),
    beam = s.beam.bind(s)
  if (p.id === 'meadow') return meridian(s)
  if (p.indoor) {
    const car = p.id === 'garage',
      w = p.half,
      d = p.depth,
      h = p.ceiling
    const cool = car ? '#27d4ee' : '#d3fa34',
      warm = car ? '#ff4f8d' : yellow
    if (!car && s.quality !== 'low') skylights(s, w, d, h)
    panel(s, 'hangar_concrete_floor', car ? '#8994aa' : '#dbdee4', 2 * w, d * 2, 0, 0, 0, -Math.PI / 2, 0, 9)
    panel(
      s,
      car ? 'concrete_wall_004' : 'corrugated_iron_02',
      car ? '#455b75' : '#9eafbc',
      w * 2,
      2 * d,
      0,
      h,
      0,
      Math.PI / 2,
      0,
      12,
    )
    for (const side of [-1, 1]) {
      const x = side * w,
        z = side * d
      panel(
        s,
        'concrete_wall_004',
        car ? '#999baa' : '#d7dfdc',
        2 * w,
        h,
        0,
        h * 0.5,
        z,
        0,
        side < 0 ? 0 : Math.PI,
        8,
      )
      panel(
        s,
        car ? 'concrete_wall_004' : 'corrugated_iron_02',
        car ? '#8495a5' : '#b9c6c9',
        d * 2,
        h,
        x,
        h * 0.5,
        0,
        0,
        (-side * Math.PI) / 2,
        7,
      )
      for (const y of [0.34, 1.37]) {
        b(side > 0 ? cool : warm, x - side * 0.04, y, 0, 0.12, 0.15, d * 2, 'shine')
        b(side < 0 ? cool : warm, 0, y, z - side * 0.04, w * 2, 0.15, 0.12, 'shine')
      }
      if (!car) {
        panel(s, 'metal_plate', '#728090', 14, 6.5, 0, 3.25, z - side * 0.12, 0, side < 0 ? 0 : Math.PI, 4)
        for (let i = -5; i <= 5; i++) b(steel, i * 1.31, 3.2, z - side * 0.16, 0.055, 6.5, 0.1)
        sign(s, side < 0 ? 'SOAR FPV' : 'HANGAR 00', 0, 7.85, z - side * 0.22, 14, 2.42, side < 0 ? 0 : Math.PI)
        for (let i = -3; i <= 3; i++) {
          const a = 8.2 * i
          b('#ccedff', x - side * 0.185, 8.8, a, 0.12, 3.3, 5.6, 'shine')
          for (let j = -1; j <= 1; j++) b('#324254', x - side * 0.27, 8.8, a + j * 2.7, 0.14, 3.6, 0.14)
          b('#344658', x - side * 0.25, 8.8, a, 0.15, 0.125, 5.7)
        }
        for (let i = -2; i <= 2; i++) b('#fffcda', i * 7.8, 10.85, z - side * 0.15, 6, 1.62, 0.12, 'shine')
        for (let i = -1; i <= 1; i++)
          sign(
            s,
            'BAY 0' + (i + 2),
            x - side * 0.29,
            5.5,
            i * 22,
            5.2,
            1.38,
            (-side * Math.PI) / 2,
            '#273443',
            '#efbc3f',
          )
      } else {
        sign(
          s,
          side < 0 ? 'B3 / NORTH' : 'B3 / SOUTH',
          0,
          2.65,
          z - side * 0.15,
          8.65,
          1.61,
          side < 0 ? 0 : Math.PI,
          '#142134',
          side < 0 ? cool : warm,
        )
        for (let i = -2; i <= 2; i++) {
          sign(
            s,
            'P 0' + (i + 3),
            x - side * 0.14,
            2.6,
            i * 16,
            4.7,
            1.22,
            (-side * Math.PI) / 2,
            '#162234',
            side < 0 ? cool : warm,
          )
          b(side < 0 ? cool : warm, x - side * 0.2, 3.84, i * 16, 0.12, 0.13, 13.6, 'shine')
        }
      }
      stripe(s, car ? white : yellow, side * 3.1, 0, 0.14, d * 2)
      for (let j = -4; j <= 4; j++) {
        const z = j * 7.3
        for (let row = 0; row < 3; row++) stripe(s, '#f6e7c6', side * (7.2 + row * 6.3), z, 5.45, 0.092)
        for (let i = 0; i < 9; i++)
          stripe(s, side < 0 ? cool : warm, side * 3.65, z + i * 0.35 - 1.35, 0.125, 0.77, side * 0.71)
      }
      for (let i = 0; i < 6; i++) {
        const x = side * (2 + i * 1.25)
        beam(i % 2 ? '#a3352f' : '#687d91', [x, h - 0.45, -d], [x, h - 0.45, d], i % 2 ? 0.135 : 0.23, 'lit', true)
      }
      for (let j = -3; j <= 3; j++) {
        const x = side * (car ? 12 : 15)
        arrow(s, x, j * 8, white, side < 0 ? Math.PI : 0)
      }
    }
    for (let j = -4; j <= 4; j++) {
      const z = j * d * 0.22
      b(steel, 0, h - 0.44, z, w * 2, 0.55, 0.42)
      if (!car) {
        b(steel, 0, h - 2.19, z, w * 2, 0.2, 0.18)
        for (let i = 0; i < 14; i++)
          beam(
            steel,
            [-w + i * 3, h - (i % 2 ? 0.45 : 2.18), z],
            [-w + 3 + i * 3, h - (i % 2 ? 2.18 : 0.45), z],
            0.16,
          )
      }
      for (let i = -2; i <= 2; i++) {
        const x = i * (car ? 9 : 8)
        b('#263141', x, h - (car ? 0.68 : 2.46), z, 0.67, 0.16, 3.84)
        b(
          car ? (j % 2 ? '#9de3ff' : '#e3d5fc') : '#fff9dc',
          x,
          h - (car ? 0.78 : 2.56),
          z,
          0.46,
          0.097,
          3.64,
          'shine',
        )
      }
    }
    if (car)
      for (let i = -3; i <= 3; i++) {
        const x = i * 6.4
        for (let j = -13; j <= 13; j++) stripe(s, '#afb6c8', x, j * 2.91, 0.11, 2.52)
      }
    for (let i = -2; i <= 2; i++) arrow(s, 0, i * 9 - 1, white)
    pad(s, 0, d - 5, 1.62, yellow)
    return
  }

  if (p.id === 'docks' || p.id === 'metro') {
    if (p.id === 'docks') {
      const x = 165.5,
        w = 459,
        d = 732
      panel(s, 'concrete_wall_004', '#a8a29e', w, d, x, 0, 0, -Math.PI / 2, 0, 26)
      b('#6a6971', x, -3.02, 0, w, 6, d)
      for (let j = -27; j <= 27; j++) {
        b('#dce3df', -60, 0.028, j * 13, 1.18, 0.048, 9)
        b(j % 2 ? '#485660' : '#e8b433', -63.68, 0.29, j * 13, 0.51, 0.63, 13)
        for (const x of [-52, -48]) b('#313b46', x, 0.037, j * 13, 0.29, 0.074, 13)
        for (const x of [-21, 25, 134]) b('#ece5c2', x, 0.026, j * 13, 0.2, 0.042, 6)
      }
    } else streets(s)
  }
  for (const wire of s.site.stays.wires) beam(wire.colour, wire.start, wire.end, 2 * stayRadius, 'lit', true)
  // Asphalt layers, piano keys, alternating edge lights and threshold numbers.
  panel(s, 'asphalt_02', '#999899', 17.5, 310, 0, 0.006, 0, -Math.PI / 2, 0, 9)
  for (const side of [-1, 1])
    panel(s, 'hangar_concrete_floor', '#a59e92', 17.5, 144, side * 17.5, 0.004, -34, -Math.PI / 2, 0, 8)
  runwayLights(s)
  for (const side of [-1, 1]) {
    stripe(s, white, side * 7.91, 0, 0.17, 303)
    stripe(s, yellow, side * 8.38, 0, 0.066, 305)
    for (let i = -5; i <= 5; i++) if (i) stripe(s, white, i * 1.29, side * 145, 0.79, 9)
    sign(
      s,
      side > 0 ? '36' : '18',
      0,
      panelHeight(s, 0) + 0.0008,
      side * 132,
      5.7,
      5.86,
      side > 0 ? 0 : Math.PI,
      '',
      white,
      true,
    )
    for (const x of [-5, 5]) stripe(s, white, x, side * 104, 1.38, 9)
    // Apron lead-ins, marked safety lanes and maintenance bays. The walk
    // line and tie-down marks end at the concrete edge on both sides.
    for (let i = 0; i < 3; i++) {
      const bay = -70 + i * 35
      stripe(s, yellow, side * 16.9, bay, 15.6, 0.102)
      stripe(s, yellow, side * 21.6, bay, 0.1, 4.9)
      for (const sign of [-1, 1]) {
        stripe(s, white, side * 19.35, bay + sign * 9.03, 10.3, 0.1)
        stripe(s, white, side * 14.21, bay + sign * 8.1, 0.1, 1.91)
        for (let j = 0; j < 7; j++)
          stripe(s, '#dbac4a', side * (15.78 + j * 1.25), bay + sign * 9.82, 0.098, 1.53, sign * 0.59)
      }
    }
    for (const x of [9.87, 10.22]) stripe(s, yellow, x * side, -34, 0.098, 142)
    for (let j = 0; j < 35; j++) stripe(s, white, 13.41 * side, -103 + j * 4, 0.11, 2.5)
    for (let i = 0; i < 5; i++) stripe(s, white, side * 19.65, 12.6 + i * 5.61, 11.68, 0.103)
    for (const [i, z] of [-98, -44, 54, 95].entries())
      sign(
        s,
        (side < 0 ? 'A' : 'B') + (i + 1),
        side * 11,
        0.52,
        z,
        2.4,
        0.88,
        side < 0 ? 0.44 : -0.44,
        '#101514',
        '#ffdd47',
      )
  }
  // Leave the quad landing disc clear of the runway centre line.
  for (let j = -11; j <= 11; j++) {
    if (j === 3) stripe(s, white, 0, 34.75, 0.23, 1.86)
    else stripe(s, white, 0, j * 11, 0.23, 5.36)
  }
  for (let j = -4; j <= 4; j++) {
    const z = 15 + j * 31
    for (const side of [-1, 1])
      s.paint.put('#101216', side * (1.25 + rng() * 0.53), z, 0.078 + rng() * 0.16, 4 + rng() * 16, 0, 'rubber')
  }
  pad(s, 0, 32, 1.33, yellow)
}
