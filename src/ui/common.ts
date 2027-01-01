import { conditions, still, type Weather } from '../world/weather'
import type { TrackMode } from '../view/navigation'
import type { Cue } from '../view/music'
import { reconstruction, type Sensor, type Upscale } from '../view/lens'
import { loadTune, type Tune } from '../sim/rates'
import { tr, isEnglish } from './i18n'
import {
  createElement,
  AirVent,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Battery,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  CirclePause,
  CirclePlay,
  CircleX,
  Crosshair,
  DoorOpen,
  Drone,
  Flag,
  Fullscreen,
  Gamepad2,
  Gauge,
  GraduationCap,
  Headset,
  Glasses,
  Helicopter,
  Keyboard,
  Map as MapIcon,
  MapPin,
  Maximize,
  Minimize,
  Monitor,
  Mouse,
  Move3d,
  Navigation,
  Pause,
  Plane,
  Play,
  Plus,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings2,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Swords,
  Timer,
  Trophy,
  Users,
  Video,
  Volume2,
  VolumeX,
  Wind,
  X,
  Zap,
  ScanLine,
  Copy,
  SquareArrowOutUpRight,
  Smartphone,
  Wifi,
  CircleCheck,
  TriangleAlert,
  Mountain,
  Eye,
  Activity,
  Focus,
  Compass,
  ChevronDown,
  Route,
  type IconNode,
} from 'lucide'
import { frameById, type Frame } from '../sim/fleet'
import type { Quality } from '../view/landscape'
import { saved, save } from '../sim/mission'
import type { Device } from '../sim/input'

const icons: Record<string, IconNode> = {
  air: AirVent,
  down: ArrowDown,
  back: ArrowLeft,
  arrow: ArrowRight,
  open: ArrowUpRight,
  battery: Battery,
  check: Check,
  left: ChevronLeft,
  right: ChevronRight,
  help: CircleHelp,
  circlePause: CirclePause,
  circlePlay: CirclePlay,
  circleX: CircleX,
  crosshair: Crosshair,
  exit: DoorOpen,
  quad: Drone,
  flag: Flag,
  full: Fullscreen,
  gamepad: Gamepad2,
  gauge: Gauge,
  graduationCap: GraduationCap,
  headset: Headset,
  vr: Glasses,
  heli: Helicopter,
  keyboard: Keyboard,
  map: MapIcon,
  pin: MapPin,
  max: Maximize,
  min: Minimize,
  monitor: Monitor,
  mouse: Mouse,
  orbit: Move3d,
  navigate: Navigation,
  pause: Pause,
  wing: Plane,
  play: Play,
  plus: Plus,
  power: Power,
  radio: Radio,
  refresh: RefreshCw,
  restart: RotateCcw,
  settings: Settings2,
  shield: Shield,
  sliders: SlidersHorizontal,
  spark: Sparkles,
  star: Star,
  sun: Sun,
  swords: Swords,
  timer: Timer,
  trophy: Trophy,
  users: Users,
  video: Video,
  volume: Volume2,
  mute: VolumeX,
  wind: Wind,
  x: X,
  zap: Zap,
  scan: ScanLine,
  copy: Copy,
  external: SquareArrowOutUpRight,
  touch: Smartphone,
  wifi: Wifi,
  ok: CircleCheck,
  warn: TriangleAlert,
  mountain: Mountain,
  eye: Eye,
  activity: Activity,
  focus: Focus,
  heading: Compass,
  more: ChevronDown,
  route: Route,
}
const iconCache = new Map<string, string>()
export function icon(name: string, size = 20) {
  const key = name + size
  const cached = iconCache.get(key)
  if (cached) return cached
  const html = createElement(icons[name], {
    width: size,
    height: size,
    'stroke-width': 1.85,
    'aria-hidden': 'true',
  }).outerHTML
  iconCache.set(key, html)
  return html
}
export function esc(s: string | number) {
  return String(s).replace(
    /[<>&"']/g,
    (v) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[v]!,
  )
}
export const button = (name: string, action: string, label: string, classes = 'icon-btn') =>
  `<button class="${classes}" type="button" title="${label}" aria-label="${label}" data-do="${action}">${icon(name)}</button>`
export const $ = <T extends HTMLElement = HTMLElement>(q: string, root: ParentNode = document) =>
  root.querySelector<T>(q)!
export const $$ = <T extends HTMLElement = HTMLElement>(q: string, root: ParentNode = document) =>
  Array.from(root.querySelectorAll<T>(q))
export const logo = `<svg viewBox="0 0 48 36" width="45" height="34" class="sigil" fill="currentColor" aria-hidden="true">
  <path d="m1 14 45-13-18 34-5-12 13-14-17 11z"/><path d="M3 22l13 1-7 9z"/></svg>`
export const wordmark = '<span class="word">SOAR<i>FPV</i></span>'
export const tooltip = (v: string) => `<span class="note">${v}</span>`
export const devices: Record<Device, string> = { keyboard: '键盘', gamepad: '手柄 / 遥控器', touch: '触屏双摇杆' }
export const views = { fpv: '第一人称', chase: '第三人称', pilot: '地面视角' }
export type CameraMode = keyof typeof views
export type Prefs = Weather & {
  roomWeather?: Weather
  frame: string
  place: string
  mode: 'free' | 'school' | 'trial' | 'target'
  assist: boolean
  horizon: boolean
  air: boolean
  camera: CameraMode
  temporal: boolean
  upscale: Upscale
  shutter: number
  fisheye: number
  vector: TrackMode
  rig: number
  sensor: Sensor
  glow: number
  flare: number
  exposure: number
  gimbalFov: number
  fov: number
  tilt: number | null
  quality: Quality
  airflow: boolean
  vario: boolean
  music: boolean
  track: Cue | 'auto'
  engineVolume: number
  musicVolume: number
  volume: number
  muted: boolean
  ghost: boolean
  alias: string
  hud: boolean
  rates: number
  fps: boolean
}
const defaults: Prefs = {
  frame: 'spark5',
  place: 'field',
  mode: 'free',
  assist: true,
  horizon: false,
  air: false,
  camera: 'fpv',
  temporal: true,
  upscale: 'native',
  shutter: 18,
  fisheye: 60,
  vector: 'ground',
  rig: 0,
  sensor: 'digital',
  glow: 65,
  flare: 55,
  exposure: 0,
  gimbalFov: 74,
  fov: 106,
  tilt: null,
  quality: 'high',
  ...still,
  airflow: false,
  vario: true,
  music: true,
  track: 'auto',
  engineVolume: 100,
  musicVolume: 48,
  volume: 40,
  muted: false,
  ghost: true,
  alias: '',
  hud: true,
  rates: 100,
  fps: false,
}
export const prefs: Prefs = { ...defaults, ...saved<Partial<Prefs>>('prefs', {}) }
Object.assign(prefs, conditions(prefs))
prefs.upscale = reconstruction(prefs.upscale)
const profiles = new Map<string, Tune>()
export function tuneFor(f: Frame) {
  if (!profiles.has(f.id)) profiles.set(f.id, loadTune(f, prefs.rates))
  return profiles.get(f.id)!
}
export function savePrefs() {
  save('prefs', prefs)
}
export function resetPrefs() {
  Object.assign(prefs, defaults)
  savePrefs()
}
export const planeLabel = (f: Frame) => (isEnglish() ? tr(f.role) : f.title + ' · ' + f.role)
export const preview = (id: string) =>
  './previews/' + id + '.webp' + (frameById(id)?.kind === 'quad' ? '?bell=1' : '')
export const img = (id: string, css = '') => `<img draggable="false" class="${css}" alt="" src="${preview(id)}">`
export function choices<T extends string>(key: string, selected: T, values: Record<T, string>) {
  return `<div class="choices" data-options="${key}">${Object.keys(values)
    .map(
      (v) =>
        `<button data-choice="${key}" data-val="${v}" aria-pressed="${v === selected}">${tr(values[v as T])}</button>`,
    )
    .join('')}</div>`
}
export function slider(
  id: string,
  label: string,
  value: number,
  lo: number,
  hi: number,
  suffix: string,
  step = 1,
  readout = value + suffix,
) {
  return `<label class="slider"><span>${label}<output data-value="${id}">${readout}</output></span><input type="range" data-range="${id}" data-suffix="${suffix}" min="${lo}" max="${hi}" step="${step}" value="${value}"></label>`
}
export function toggle(id: string, label: string, value: boolean, desc = '') {
  return `<label class="toggle"><span>${label}${desc ? `<small>${desc}</small>` : ''}</span><input type="checkbox" data-toggle="${id}" ${value ? 'checked' : ''}><i></i></label>`
}
export function notify(message: string, seconds = 3.4) {
  const existing = $('#toast')
  if (existing) existing.remove()
  const div = document.createElement('div')
  div.id = 'toast'
  div.setAttribute('role', 'status')
  div.textContent = tr(message)
  ;(document.querySelector('dialog[open]') ?? document.body).append(div)
  setTimeout(() => div.remove(), seconds * 1000)
}
export async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    notify(tr('当前浏览器或嵌入窗口不支持全屏'))
  }
}
