import { clamp, mix, smooth } from '../sim/math'
import { meadowCrest } from './meadow'
export type TerrainId =
  'field' | 'hangar' | 'garage' | 'sierra' | 'canyon' | 'islands' | 'docks' | 'metro' | 'meadow'
export interface Locale {
  id: TerrainId
  name: string
  sub: string
  notes: string
  indoor: boolean
  half: number
  depth: number
  ceiling: number
  sky: string
  haze: string
  sun: string
  angle: [number, number, number]
  vis: number
  water?: number
  elevation: number
  dem?: boolean
  night?: boolean
}
const open = { indoor: false, half: 2400, depth: 2400, ceiling: 1800, elevation: 0 }
export const places: Locale[] = [
  {
    ...open,
    id: 'field',
    water: -3.5,
    name: '云溪航校',
    sub: 'Green Valley',
    notes: '沿山谷跑道起飞，越过机棚、野草地与溪谷村庄。',
    sky: '#3982ce',
    haze: '#e1edf5',
    sun: '#fff2cf',
    angle: [0.47, 0.73, -0.45],
    vis: 3500,
  },
  {
    id: 'meadow',
    name: '子午线飞行营地',
    sub: 'Meridian Airpark',
    notes: '从开阔长跑道起飞，在农田上空寻找热气流，沿东侧山脊滑翔。',
    indoor: false,
    half: 4096,
    depth: 4096,
    ceiling: 2600,
    elevation: 380,
    sky: '#367ec1',
    haze: '#a5c9e2',
    sun: '#fff0ce',
    angle: [-0.71, 0.59, 0.39],
    vis: 5200,
  },
  {
    id: 'hangar',
    name: '零号机库',
    sub: 'Hangar Zero',
    notes: '穿过桁架、脚手架和集装箱之间的高低门。',
    indoor: true,
    sky: '#5fa2e2',
    haze: '#bfd1da',
    sun: '#fff3d7',
    angle: [0.91, 0.51, -0.26],
    vis: 135,
    half: 21,
    depth: 35,
    ceiling: 13,
    elevation: 0,
  },
  {
    id: 'garage',
    name: '地下三层',
    sub: 'Neon Circuit',
    notes: '低净空、连续弯道和荧光标线，考验小油门控制。',
    indoor: true,
    sky: '#131f38',
    haze: '#26354e',
    sun: '#becff3',
    angle: [0.1, 0.98, 0.25],
    vis: 102,
    half: 26,
    depth: 42,
    ceiling: 4.6,
    elevation: 0,
    night: true,
  },
  {
    ...open,
    id: 'sierra',
    name: '霜落山谷',
    sub: 'Sierra Highline',
    notes: '沿优胜美地实测山谷穿行，越过雪线，贴近花岗岩绝壁。',
    sky: '#3273bd',
    haze: '#deebfa',
    sun: '#ffebcf',
    angle: [0.55, 0.65, 0.44],
    vis: 4950,
    elevation: 1205,
    dem: true,
  },
  {
    ...open,
    id: 'canyon',
    name: '赤岩峡谷',
    sub: 'Red Mesa',
    notes: '犹他州高原实测地貌。沿着岩壁和干涸的河床低空穿行。',
    sky: '#3f83b7',
    haze: '#fbd9aa',
    sun: '#ffe2af',
    angle: [-0.77, 0.51, -0.34],
    vis: 4100,
    elevation: 1340,
    dem: true,
  },
  {
    ...open,
    id: 'islands',
    name: '离岛风场',
    sub: 'Tidal Reach',
    notes: '从海岛机场出发，飞越风机群、跨海大桥与灯塔。',
    sky: '#127bd2',
    haze: '#d4f1fa',
    sun: '#fff7db',
    angle: [-0.49, 0.7, -0.52],
    vis: 4100,
    water: -4,
  },
  {
    ...open,
    id: 'docks',
    name: '临港日落',
    sub: 'Port Meridian',
    notes: '夕阳下的吊机、油罐和货柜堆场，适合花飞和追逐。',
    sky: '#574c80',
    haze: '#ffbb8d',
    sun: '#ffc27c',
    angle: [0.59, 0.23, -0.77],
    vis: 2400,
    water: -3,
  },
  {
    ...open,
    id: 'metro',
    name: '星港夜航',
    sub: 'Night Grid',
    notes: '在高架路与灯火通明的摩天楼之间寻找穿越路线。',
    sky: '#080f25',
    haze: '#344669',
    sun: '#afceff',
    angle: [-0.5, 0.54, -0.6],
    vis: 1680,
    night: true,
  },
]
export const placeById = (id: string) => places.find((p) => p.id === id)
export const horizonSize = 1024
export const hasGround = (place: Pick<Locale, 'indoor' | 'id'>) =>
  !place.indoor && place.id !== 'docks' && place.id !== 'metro'
export const hasDEM = (id: string) => heights.has(id)
type HeightMap = (x: number, z: number) => number
const heights = new Map<string, HeightMap>()

// Rows contain unsigned centimetre-scale heights with modulo-65536 deltas.
export function registerDEM(id: string, bytes: Uint8Array) {
  const outer = 2049,
    center = 1025
  if (bytes.length !== 2 * (outer * outer + center * center)) throw new Error('地形数据不完整')
  const data = new Uint16Array(bytes.length / 2)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let k = 0
  for (const n of [outer, center])
    for (let z = 0; z < n; z++) {
      let v = 0
      for (let x = 0; x < n; x++, k++) {
        v = (v + view.getUint16(2 * k, true)) & 65535
        data[k] = v
      }
    }
  function grid(x: number, z: number, n: number, scale: number, offset: number) {
    x = clamp(x / scale + (n - 1) * 0.5, 0, n - 1.000001)
    z = clamp(z / scale + (n - 1) * 0.5, 0, n - 1.000001)
    const i = x | 0,
      j = z | 0,
      base = offset + i + j * n
    return 0.05 * mix(mix(data[base], data[base + 1], x - i), mix(data[base + n], data[base + n + 1], x - i), z - j)
  }
  const base = grid(0, 0, center, 1, outer * outer)
  heights.set(id, (x, z) => {
    const extent = Math.max(Math.abs(x), Math.abs(z))
    if (extent < 480) return grid(x, z, center, 1, outer * outer) - base
    const far = grid(x, z, outer, 2.5, 0)
    return (extent > 510 ? far : mix(grid(x, z, center, 1, outer * outer), far, smooth(480, 510, extent))) - base
  })
}

function hash(x: number, z: number) {
  let a = Math.imul(x, 374761393) + Math.imul(z, 668265263)
  a = Math.imul(a ^ (a >>> 13), 1274126177)
  return ((a ^ (a >>> 16)) >>> 0) / 4294967295
}
function noise(x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z)
  const tx = smooth(0, 1, x - i),
    tz = smooth(0, 1, z - j)
  return mix(mix(hash(i, j), hash(i + 1, j), tx), mix(hash(i, j + 1), hash(i + 1, j + 1), tx), tz)
}
export function relief(x: number, z: number, iterations = 6) {
  let sum = 0,
    weight = 0.53
  for (let i = 0; i < iterations; i++) {
    sum += weight * noise(x, z)
    const u = x * 1.688 - z * 1.173 + 9.72
    z = z * 1.688 + x * 1.173 + 11.28
    x = u
    weight *= 0.5
  }
  return sum
}

// One height function drives contact, planners, obstacle placement and every LOD.
// Keep the runway and apron smooth. The surrounding real terrain keeps its relief.
export function creek(z: number) {
  return -357 + 42 * Math.sin(z / 152) + 32 * Math.sin(z / 81 + 0.31)
}

function meadowHeight(x: number, z: number) {
  const a = Math.abs(x),
    b = Math.abs(z)
  // Flat glider strip and a widening approach fan. A low pass through the
  // far hills keeps the extended centreline clear right to the airspace edge.
  const clear = Math.max(114, 80 + 0.09 * b)
  if (a <= clear && b <= 1800) return 0
  const floor = smooth(clear, clear + 297, a)
  const swale = relief(x / 332, z / 412, 3)
  let ground = (swale - 0.39) * 8 * floor + smooth(1800, 4250, b) * (29 + swale * 38)
  if (x > 300 && x < 2260 && b < 3310) {
    const crest = meadowCrest(z)
    const spur = relief(x / 510, z / 405, 5)
    const offset = x - crest + (spur - 0.5) * 95
    const face = smooth(-570, 35, offset) * (1 - smooth(0, 900, offset))
    const end = 1 - smooth(2140, 3310, b)
    const summit = 387 + 45 * Math.sin(z / 240 - 0.5) + 31 * Math.sin(z / 117) + 185 * (spur - 0.39)
    ground += end * face * summit
  }
  const range = Math.max(-x - 975, x - 1590, b - 1500)
  if (range > 0) {
    const edge = a - clear
    const foothill = smooth(0, 1240, range) * smooth(0, 970, edge)
    const flank = smooth(500, 2260, range) * smooth(160, 1670, edge)
    const fold = 1 - Math.abs(2 * relief(x / 1470 - 3.5, z / 1190 + 29, 5) - 1)
    ground += foothill * (48 + swale * 129) + flank * (115 + fold * fold * 346)
  }
  return ground
}
export function terrain(place: Locale): HeightMap {
  if (place.indoor || place.id === 'metro') return () => 0
  if (place.id === 'docks') return (x, z) => (x < -64 || x > 395 || Math.abs(z) > 366 ? -12 : 0)
  if (place.id === 'meadow') return meadowHeight
  const dem = heights.get(place.id)
  if (place.dem && !dem) throw new Error('请先加载山谷地形')
  return (x, z) => {
    const edge = Math.max(Math.abs(x) - 26, Math.abs(z) - 169)
    if (edge <= 0) return 0
    let h: number
    if (dem) h = dem(x, z)
    else if (place.id === 'islands') {
      const r = Math.hypot(x * 0.95, z * 0.43)
      const main = 1 - smooth(34, 110, r)
      const islands = relief((x - 72) / 340, (z + 113) / 340, 6)
      h = mix((islands - 0.56) * 198 - 4, 10 * relief(x / 47, z / 47, 4), main)
    } else {
      const r = Math.hypot(x, z * 0.49)
      const hills = relief(x / 420, z / 420)
      const range = 1 - Math.abs(2 * relief(x / 761 + 42, z / 760 - 21, 7) - 1)
      h = Math.max(
        -2.6,
        (hills - 0.45) * (13 + smooth(260, 750, r) * 114) + smooth(315, 1400, r) * (range * range * 520 + 70),
      )
      // A riverbed runs down the valley. At its banks blend the noise out
      // gradually so the water plane and collision height agree at the edge.
      const distance = Math.abs(x - creek(z))
      const reach = 1 - smooth(480, 780, Math.abs(z))
      const width = 13 + 5 * Math.sin(0.026 * z) + 4 * Math.sin(0.009 * z)
      h = mix(
        h,
        -8 + smooth(width * 0.52, width + 10, distance) * 9.5,
        reach * (1 - smooth(width + 10, width + 67, distance)),
      )
    }
    return h * smooth(0, dem ? 58 : 49, edge)
  }
}
