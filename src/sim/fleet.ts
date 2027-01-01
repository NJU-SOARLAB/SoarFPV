import omni from './omninxt.json' with { type: 'json' }
export const omniRig = omni
// Dimensions in metres, mass in kg, force in newtons, inertia in kg·m².
// These are original simulated airframes. See docs/flight-model.md for assumptions.
type Base = {
  id: string
  name: string
  title: string
  role: string
  notes: string
  paint: string
  mass: number
  span: number
  length: number
  clearance: number
  thrust: number
  inertia: [number, number, number]
  maxRPM: number
  power: number
  /** Nominal battery Wh or usable fuel mL for a turbine. */
  capacity: number
  cells: number
  spool: number
  startTime: number
  tilt: number
  drag: [number, number, number]
  rates: [number, number, number]
  cruise: number
}
export type Quad = Base & {
  kind: 'quad'
  prop: number
  guarded?: boolean
  cameraRig?: 'gimbal' | 'array'
  hubY?: number
  propCount?: number
  idleRPM?: number
  yawArm: number
}
export function idleRotor(f: Quad) {
  return f.idleRPM ? f.idleRPM / f.maxRPM : 0.076
}
// Half the distance between the left and right, and the front and rear motors.
// The diagonal wheelbase is independent of the arm angle on long-range frames.
export function motorArms(f: Quad) {
  if (f.cameraRig === 'array') return { x: omni.motorX * 0.001, z: omni.motorZ * 0.001 }
  const x = f.span * (f.cameraRig === 'gimbal' ? 0.36 : f.prop === 7 ? 0.325 : 0.354)
  return { x, z: Math.sqrt((f.span / 2) ** 2 - x * x) }
}
export type Heli = Base & {
  kind: 'heli'
  blade: number
  cyclic: number
  aerobatic?: boolean
}
export type StabilityKey = 'Cmq' | 'Clp' | 'Cnr' | 'Clbeta' | 'Cnbeta' | 'Cnda'
export type Wing = Base & {
  derivatives?: Partial<Record<StabilityKey, number>>
  kind: 'wing'
  engine: 'prop' | 'edf' | 'jet'
  area: number
  cl0: number
  slope: number
  stall: number
  cd0: number
  efficiency: number
  dihedral: number
  stability: number
  tip: number
  sailplane?: boolean
  tiltrotor?: boolean
  induced?: number
}
export type Frame = Quad | Heli | Wing

export const fleet: Frame[] = [
  {
    id: 'spark5',
    name: 'VOLT 5',
    title: '疾电',
    role: '5″ 花飞',
    kind: 'quad',
    paint: '#d5ff26',
    notes: '真 X 碳板、三叶桨与高推重比，适合穿门、俯冲和翻滚。',
    mass: 0.732,
    span: 0.236,
    length: 0.238,
    clearance: 0.021,
    thrust: 48,
    inertia: [0.0036, 0.0062, 0.0031],
    maxRPM: 29200,
    power: 2210,
    capacity: 32.2,
    cells: 6,
    spool: 0.027,
    startTime: 1.45,
    tilt: 18,
    drag: [0.019, 0.039, 0.014],
    rates: [710, 520, 730],
    cruise: 22,
    prop: 5,
    yawArm: 0.016,
  },
  {
    id: 'whoop3',
    name: 'MICA 3',
    title: '云雀',
    role: '3″ 室内',
    kind: 'quad',
    paint: '#ff712c',
    notes: '全包围桨保、低机位与柔和的响应，适合练习窄门和定点悬停。',
    mass: 0.321,
    span: 0.148,
    length: 0.204,
    clearance: 0.017,
    thrust: 12.4,
    inertia: [0.00078, 0.00131, 0.00072],
    maxRPM: 34300,
    power: 552,
    capacity: 12.6,
    cells: 4,
    spool: 0.033,
    startTime: 1.6,
    tilt: 9,
    drag: [0.014, 0.031, 0.012],
    rates: [425, 320, 445],
    cruise: 9,
    prop: 3,
    guarded: true,
    yawArm: 0.011,
  },
  {
    id: 'atlas7',
    name: 'ATLAS 7',
    title: '逐风',
    role: '7″ 长航时',
    kind: 'quad',
    paint: '#55dacd',
    notes: '拉长轴距、双天线与大容量电池，惯性明显，适合贴山巡航。',
    mass: 1.48,
    span: 0.335,
    length: 0.368,
    clearance: 0.024,
    thrust: 58.7,
    inertia: [0.019, 0.03, 0.014],
    maxRPM: 17800,
    power: 2090,
    capacity: 148,
    cells: 6,
    spool: 0.052,
    startTime: 2,
    tilt: 14,
    drag: [0.026, 0.071, 0.02],
    rates: [445, 295, 470],
    cruise: 24,
    prop: 7,
    yawArm: 0.024,
  },
  {
    id: 'trainer',
    name: 'SCOUT 1200',
    title: '领航员',
    role: '上单翼练习机',
    kind: 'wing',
    engine: 'prop',
    paint: '#ffc123',
    notes: '1.2 米上单翼、翼撑和前三点起落架。低翼载，适合第一条起落航线。',
    mass: 1.12,
    span: 1.2,
    length: 0.94,
    clearance: 0.151,
    thrust: 12,
    inertia: [0.081, 0.129, 0.097],
    maxRPM: 10100,
    power: 315,
    capacity: 21,
    cells: 3,
    spool: 0.18,
    startTime: 2.4,
    tilt: 0,
    drag: [0.06, 0.08, 0.023],
    rates: [90, 76, 173],
    cruise: 14,
    area: 0.292,
    cl0: 0.32,
    slope: 4.5,
    stall: 16.5,
    cd0: 0.049,
    efficiency: 0.78,
    dihedral: 0.087,
    stability: 0.92,
    tip: 0.71,
  },
  {
    id: 'vector',
    name: 'VECTOR 80',
    title: '长空',
    role: '80 mm 电涵道',
    kind: 'wing',
    engine: 'edf',
    paint: '#ff5546',
    notes: '后掠翼、双侧进气口与 80 毫米电涵道。需要更长的滑跑和进近。',
    mass: 2.66,
    span: 1.03,
    length: 1.317,
    clearance: 0.175,
    thrust: 30,
    inertia: [0.295, 0.357, 0.154],
    maxRPM: 40200,
    power: 2520,
    capacity: 104,
    cells: 6,
    spool: 0.38,
    startTime: 3.2,
    tilt: 0,
    drag: [0.09, 0.13, 0.04],
    rates: [143, 80, 252],
    cruise: 33,
    area: 0.255,
    cl0: 0.13,
    slope: 3.86,
    stall: 20,
    cd0: 0.034,
    efficiency: 0.72,
    dihedral: 0.034,
    stability: 0.68,
    tip: 0.38,
  },
  {
    id: 'turbine',
    name: 'STRIX T85',
    title: '隼',
    role: '85 N 涡喷',
    kind: 'wing',
    engine: 'jet',
    paint: '#42caff',
    notes: '双垂尾涡喷运动机，模拟点火、怠速和涡轮迟滞。提前规划推力变化。',
    mass: 7.36,
    span: 1.65,
    length: 1.92,
    clearance: 0.245,
    thrust: 85,
    inertia: [1.44, 1.93, 0.84],
    maxRPM: 153000,
    power: 14800,
    capacity: 1480,
    cells: 0,
    spool: 1.48,
    startTime: 11,
    tilt: 0,
    drag: [0.2, 0.22, 0.078],
    rates: [120, 65, 215],
    cruise: 48,
    area: 0.54,
    cl0: 0.092,
    slope: 3.96,
    stall: 19,
    cd0: 0.025,
    efficiency: 0.78,
    dihedral: 0.03,
    stability: 0.72,
    tip: 0.32,
  },
  {
    id: 'pattern',
    name: 'PRISM F3A',
    title: '棱镜',
    role: 'F3A 特技机',
    kind: 'wing',
    engine: 'prop',
    paint: '#ff3973',
    notes: '近对称翼型与大舵面，适合练习筋斗、倒飞、滚转和航线修正。',
    mass: 4.79,
    span: 1.94,
    length: 1.99,
    clearance: 0.303,
    thrust: 72,
    inertia: [0.841, 1.34, 0.77],
    maxRPM: 7460,
    power: 2790,
    capacity: 187,
    cells: 10,
    spool: 0.16,
    startTime: 2.65,
    tilt: 0,
    drag: [0.19, 0.23, 0.07],
    rates: [199, 155, 325],
    cruise: 25,
    area: 0.69,
    cl0: 0.03,
    slope: 4.54,
    stall: 16,
    cd0: 0.044,
    efficiency: 0.84,
    dihedral: 0.006,
    stability: 0.42,
    tip: 0.47,
  },
  {
    id: 'zen550',
    name: 'ZEN 550',
    title: '青羽',
    role: 'F3C 550 级',
    kind: 'heli',
    paint: '#22c4ff',
    notes: '轻量无副翼直升机，循迹灵敏。练习四面悬停、侧移和慢速自旋。',
    mass: 3.16,
    span: 1.242,
    length: 1.151,
    clearance: 0.19,
    thrust: 77,
    inertia: [0.259, 0.22, 0.074],
    maxRPM: 2150,
    power: 2460,
    capacity: 117,
    cells: 6,
    spool: 0.61,
    startTime: 5.4,
    tilt: 0,
    drag: [0.15, 0.2, 0.044],
    rates: [225, 330, 252],
    cruise: 18,
    blade: 0.55,
    cyclic: 0.046,
  },
  {
    id: 'zen700',
    name: 'ZEN 700',
    title: '白鹭',
    role: 'F3C 700 级',
    kind: 'heli',
    paint: '#f9c642',
    notes: '长尾管、流线机罩与 700 毫米主桨。转动惯量更高，擅长精确悬停。',
    mass: 5.27,
    span: 1.568,
    length: 1.42,
    clearance: 0.237,
    thrust: 116,
    inertia: [0.528, 0.588, 0.123],
    maxRPM: 1850,
    power: 3880,
    capacity: 222,
    cells: 12,
    spool: 0.94,
    startTime: 7,
    tilt: 0,
    drag: [0.19, 0.26, 0.06],
    rates: [179, 280, 210],
    cruise: 21,
    blade: 0.7,
    cyclic: 0.073,
  },
  {
    id: 'aura3s',
    name: 'AURA 3S',
    title: '云镜',
    role: '双摄航拍',
    kind: 'quad',
    cameraRig: 'gimbal',
    notes: '三轴增稳云台与双焦段镜头。自稳下松杆平刹，适合环绕、跟拍和俯视构图。',
    paint: '#f99044',
    mass: 0.724,
    span: 0.365,
    length: 0.267,
    clearance: 0.057,
    thrust: 21.6,
    inertia: [0.0068, 0.011, 0.0063],
    maxRPM: 8900,
    power: 534,
    capacity: 62.5,
    cells: 4,
    spool: 0.067,
    startTime: 2.55,
    tilt: -6,
    drag: [0.046, 0.065, 0.023],
    rates: [118, 105, 126],
    cruise: 14,
    prop: 9.4,
    propCount: 2,
    hubY: 0.036,
    yawArm: 0.024,
  },
  {
    id: 'omninxt',
    name: 'OmniNxt',
    title: '全景感知',
    role: '四鱼眼科研平台',
    kind: 'quad',
    cameraRig: 'array',
    notes: 'OmniNxt 开源平台。机载计算单元、四角鱼眼与下置桨保护圈。可切换虚拟前视和四个传感器视角。',
    paint: '#3df5fd',
    mass: 0.66,
    span: 0.002 * Math.hypot(omni.motorX, omni.motorZ),
    length: omni.length * 0.001,
    clearance: -omni.ground * 0.001,
    thrust: 21.8,
    inertia: [0.00225, 0.00355, 0.00216],
    maxRPM: omni.maxRPM,
    idleRPM: omni.idleRPM,
    power: 1060,
    capacity: 27.75,
    cells: 6,
    spool: 0.032,
    startTime: 2.35,
    tilt: 0,
    drag: [0.032, 0.042, 0.027],
    rates: [360, 245, 380],
    cruise: 11,
    prop: 3.5,
    guarded: true,
    hubY: omni.hubY * 0.001,
    yawArm: 0.014,
  },
  {
    id: 'rift580',
    name: 'RIFT 580',
    title: '赤隼',
    role: '580 级 3D 特技',
    kind: 'heli',
    aerobatic: true,
    notes: '580 毫米主桨、定速电调与对称正负螺距。切到手动可练倒飞、钟摆和快滚。',
    paint: '#ff4031',
    mass: 3.38,
    span: 1.29,
    length: 1.165,
    clearance: 0.182,
    thrust: 97,
    inertia: [0.211, 0.24, 0.062],
    maxRPM: 2420,
    power: 3930,
    capacity: 155,
    cells: 12,
    spool: 0.53,
    startTime: 5.8,
    tilt: 0,
    drag: [0.121, 0.17, 0.035],
    rates: [382, 545, 460],
    cruise: 27,
    blade: 0.58,
    cyclic: 0.026,
  },
  {
    id: 'zmo',
    name: 'ZMO VTOL',
    title: '倾转垂起',
    role: '1.2 m 倾转固定翼',
    kind: 'wing',
    engine: 'prop',
    tiltrotor: true,
    notes: '双前倾转电机、尾部升力桨与 V 尾。垂直起降，升空后可转换为固定翼巡航。',
    paint: '#ff8b37',
    mass: 1.65,
    span: 1.2,
    length: 0.788,
    clearance: 0.061,
    thrust: 36.5,
    inertia: [0.031, 0.07, 0.04],
    maxRPM: 13700,
    power: 1075,
    capacity: 44.4,
    cells: 4,
    spool: 0.078,
    startTime: 2.35,
    tilt: 0,
    drag: [0.077, 0.1896, 0.044],
    rates: [125, 98, 158],
    cruise: 16.5,
    area: 0.1896,
    cl0: 0.27,
    slope: 4.5,
    stall: 13.8,
    cd0: 0.057,
    induced: 0.072,
    efficiency: 0.582,
    dihedral: 0.054,
    stability: 0,
    tip: 0.534,
  },
  {
    id: 'cirrus',
    name: 'CIRRUS 26',
    title: '卷云',
    role: '电动热气流滑翔机',
    kind: 'wing',
    engine: 'prop',
    sailplane: true,
    paint: '#ff5633',
    notes: '2.6 米上反翼、折叠桨与 T 形尾翼。收油后用升降表找热气流，沿迎风坡滑翔。',
    mass: 1.46,
    span: 2.6,
    length: 1.28,
    clearance: 0.086,
    thrust: 13.2,
    inertia: [0.108, 0.512, 0.427],
    maxRPM: 8450,
    power: 328,
    capacity: 24.4,
    cells: 3,
    spool: 0.19,
    startTime: 2.1,
    tilt: 0,
    drag: [0.037, 0.077, 0.014],
    rates: [66, 52, 104],
    cruise: 12,
    area: 0.505,
    cl0: 0.31,
    slope: 5.05,
    stall: 14,
    cd0: 0.019,
    efficiency: 0.845,
    dihedral: 0.085,
    stability: 0.93,
    tip: 0.46,
  },
]
export const types = { quad: '多旋翼', wing: '固定翼', heli: '直升机' }
export function isTiltrotor(f: Frame) {
  return f.kind === 'wing' && !!f.tiltrotor
}
export function isCameraDrone(f: Frame) {
  return f.kind === 'quad' && f.cameraRig === 'gimbal'
}
export function retractable(f: Frame) {
  return f.kind === 'wing' && f.engine !== 'prop'
}
export const frameById = (id: string) => fleet.find((f) => f.id === id)
export const wingspeed = (f: Wing) =>
  Math.sqrt((2 * f.mass * 9.81) / (1.225 * f.area * (f.cl0 + (f.slope * f.stall * Math.PI) / 180)))
export const spanLabel = (f: Frame) =>
  (f.kind === 'quad' ? '轴距 ' : f.kind === 'wing' ? '翼展 ' : '旋翼直径 ') + Math.round(f.span * 1000) + ' mm'
export const supported = (f: Frame, indoor: boolean) => !indoor || (f.kind === 'quad' && f.prop <= 5)
