import { clamp } from '../../sim/math'
import { isEnglish } from '../../ui/i18n'
import {
  advisory,
  localized,
  mechanics,
  objective,
  percent,
  signed,
  type Strip,
  type XRInstrumentState,
} from './dash-content'

export type { XRInstrumentState }
export type XRMenuAction = 'resume' | 'reset' | 'recenter' | 'exit'
export const XR_HUD_WIDTH = 1024,
  XR_HUD_HEIGHT = 224
export const XR_MENU_WIDTH = 1024,
  XR_MENU_HEIGHT = 768

type Ink = CanvasRenderingContext2D
const white = '#f0fbff',
  lime = '#dcff39',
  cyan = '#77eaff',
  muted = '#b2cdd5',
  line = '#335260',
  danger = '#ff946c'
const sport = '"Barlow Condensed",system-ui,sans-serif'
const normal = 'system-ui,sans-serif'
const phaseText = {
  live: 'ARM',
  off: 'SAFE',
  ready: 'SAFE',
  start: 'START',
  check: 'CHECK',
  hold: 'HOLD',
  cut: 'CUT',
  crashed: 'STOP',
}

function text(
  g: Ink,
  s: string,
  x: number,
  y: number,
  size: number,
  width: number,
  color = white,
  align: CanvasTextAlign = 'left',
  font = sport,
) {
  g.fillStyle = color
  g.font = '700 ' + size + 'px ' + font
  g.textAlign = align
  g.fillText(s, x, y, width)
}
function panel(
  g: Ink,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  r = 12,
  border?: string,
  stroke = 2,
) {
  g.beginPath()
  g.roundRect(x, y, w, h, r)
  g.fillStyle = fill
  g.fill()
  if (border) {
    g.strokeStyle = border
    g.lineWidth = stroke
    g.stroke()
  }
}

function begin(g: Ink, w: number, h: number) {
  g.save()
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, w, h)
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  g.lineCap = 'round'
}

function strip(g: Ink, s: Strip) {
  const color = s.warning ? danger : cyan
  panel(g, 4, 165, 1016, 55, s.warning ? '#451c16f7' : '#07151ef2', 12, s.warning ? '#e87f55' : line)
  g.font = '700 33px ' + sport
  const left = Math.min(194, g.measureText(s.label).width) + 34
  const right = s.value ? 797 : 996
  text(g, s.label, 25, 192, 33, left - 34, color)
  g.fillStyle = s.warning ? '#b85439' : line
  g.fillRect(left + 9, 178, 2, 28)
  text(g, s.detail, left + 30, 192, 30, right - left - 30, white, 'left', s.detail.length > 44 ? sport : normal)
  if (s.bearing !== undefined) {
    g.save()
    g.translate(822, 192)
    g.rotate(s.bearing)
    g.fillStyle = cyan
    g.beginPath()
    g.moveTo(0, -16)
    g.lineTo(12, 13)
    g.lineTo(0, 8)
    g.lineTo(-12, 13)
    g.closePath()
    g.fill()
    g.restore()
  }
  if (s.value)
    text(g, s.value, 997, 192, 34, s.bearing === undefined ? 183 : 148, s.warning ? danger : lime, 'right')
  if (s.progress !== undefined) {
    g.fillStyle = lime
    g.fillRect(20, 214, 984 * s.progress, 4)
  }
}

function modeName(s: XRInstrumentState, en: boolean) {
  const { stick } = s.controls
  if (stick.assist) return en ? 'ANGLE' : '自稳'
  if (s.ship.f.kind === 'quad') return stick.horizon ? 'HORIZON' : 'ACRO'
  if (s.ship.f.kind === 'wing' && s.ship.f.tiltrotor) return en ? 'RATE' : '角速度'
  return en ? 'MANUAL' : '手动'
}

function gauge(g: Ink, x: number, label: string, value: string, level?: number, color = white) {
  text(g, label, x, 80, 29, 180, muted, 'center')
  text(g, value, x, 122, 53, 185, color, 'center')
  if (level === undefined) return
  for (let i = 0; i < 16; i++) {
    g.fillStyle = i < Math.round(clamp(level) * 16) ? color : line
    g.fillRect(x - 71 + i * 9, 148, 6, 5)
  }
}

/** Draw into the caller's reusable, transparent 1024 × 224 texture. */
export function drawXRHUD(g: Ink, s: XRInstrumentState) {
  const en = s.english ?? isEnglish()
  const a = s.ship,
    d = a.dyn
  const message = advisory(s, en)
  begin(g, XR_HUD_WIDTH, XR_HUD_HEIGHT)
  if (!s.hidden) {
    panel(g, 4, 4, 1016, 154, '#061218ed', 14, line)
    g.fillStyle = line
    g.fillRect(22, 56, 980, 2)
    for (let i = 1; i < 5; i++) g.fillRect(11 + i * 200, 74, 2, 65)
    const live = a.phase === 'live'
    const state = phaseText[a.phase]
    const keyColor = live ? lime : message?.warning ? danger : muted
    g.fillStyle = keyColor
    g.beginPath()
    g.arc(31, 31, 7, 0, Math.PI * 2)
    g.fill()
    text(g, a.f.name, 52, 30, 35, 202)
    text(g, state, 282, 30, 32, 100, keyColor)
    text(g, modeName(s, en), 410, 30, 31, 155, cyan)
    text(g, mechanics(s, en), 997, 30, 31, 424, white, 'right')
    const altitude = Math.max(0, a.agl)
    const speed = d.bodyAir.length() * 3.6
    const energy = d.energy
    const throttle = s.controls.stick.throttle
    gauge(g, 111, en ? 'AGL  m' : '离地  m', altitude < 100 ? altitude.toFixed(1) : String(Math.round(altitude)))
    gauge(g, 311, en ? 'AIR  km/h' : '空速  km/h', speed < 10 ? speed.toFixed(1) : String(Math.round(speed)))
    const te = s.net && a.f.kind === 'wing' && a.f.sailplane && d.rotor < 0.07 && !d.onGround
    gauge(g, 511, te ? 'TE  m/s' : en ? 'V/S  m/s' : '升降  m/s', signed(te ? a.vario.rate : a.vel.y))
    gauge(
      g,
      711,
      a.f.kind === 'heli' ? (en ? 'COL' : '总距') : en ? 'THR' : '油门',
      percent(throttle),
      throttle,
      cyan,
    )
    gauge(
      g,
      911,
      a.f.cells ? (en ? 'BAT' : '电量') : en ? 'FUEL' : '燃油',
      percent(energy),
      energy,
      energy > 0.2 ? lime : danger,
    )
  }
  if (message || !s.hidden) strip(g, message ?? objective(s, en))
  g.restore()
}

const buttons = [
  { action: 'resume', y: 186 },
  { action: 'recenter', y: 300 },
  { action: 'exit', y: 414 },
] as const
const left = 96,
  width = 832,
  height = 96,
  radius = 18

/** Texture UVs are top-left based. Match the rounded button silhouettes. */
export function hitXRMenu(u: number, v: number): XRMenuAction | undefined {
  if (!Number.isFinite(u) || !Number.isFinite(v)) return
  const x = u * XR_MENU_WIDTH - left,
    y = v * XR_MENU_HEIGHT
  const dx = x - clamp(x, radius, width - radius)
  for (const button of buttons) {
    const dy = y - button.y - clamp(y - button.y, radius, height - radius)
    if (dx * dx + dy * dy <= radius * radius) return button.action
  }
}

function glyph(g: Ink, action: XRMenuAction, y: number, color: string) {
  g.save()
  g.translate(149, y)
  g.strokeStyle = g.fillStyle = color
  g.lineWidth = 4
  g.beginPath()
  if (action === 'resume') {
    g.moveTo(-10, -15)
    g.lineTo(15, 0)
    g.lineTo(-10, 15)
    g.closePath()
    g.fill()
  } else if (action === 'recenter') {
    g.arc(0, 0, 14, 0, 2 * Math.PI)
    g.stroke()
    g.beginPath()
    for (let i = 0; i < 4; i++) {
      g.moveTo(10, 0)
      g.lineTo(20, 0)
      g.rotate(Math.PI / 2)
    }
    g.stroke()
  } else {
    g.moveTo(1, -16)
    g.lineTo(-15, -16)
    g.lineTo(-15, 16)
    g.lineTo(1, 16)
    g.moveTo(-2, 0)
    g.lineTo(18, 0)
    g.moveTo(10, -8)
    g.lineTo(18, 0)
    g.lineTo(10, 8)
    g.stroke()
  }
  g.restore()
}

function bindings(g: Ink, s: XRInstrumentState, en: boolean) {
  const {
    controls: c,
    ship: { f },
  } = s
  const t = (zh: string, english: string) => (en ? english : zh)
  const device = { keyboard: t('键盘', 'KEYBOARD'), gamepad: t('遥控器', 'RADIO'), touch: t('触屏', 'TOUCH') }
  const input = s.xr ? t('XR 双摇杆  ·  模式 2', 'XR • MODE 2') : device[c.device]
  let context = modeName(s, en)
  if (s.xr) {
    const hover = c.stick.assist && (f.kind !== 'wing' || (f.tiltrotor && !c.stick.cruise))
    if (s.connected === false) context = t('手柄已断开', 'Controllers disconnected')
    else if (hover && s.ship.autoRotating) context = t('中杆下滑', 'Center to glide')
    else if (hover) context = t('回中定高', 'Center to hold altitude')
    else
      context =
        s.throttleMode === 'absolute' ? t('直接油门', 'Direct throttle') : t('增量油门', 'Incremental throttle')
  }
  text(g, input, 67, 556, 31, 430, cyan)
  text(g, context, 957, 556, 30, 460, muted, 'right')
  const key = (x: number, y: number, code: string, label: string) => {
    panel(g, x, y - 21, 99, 44, '#1f3842', 9)
    text(g, code, x + 49, y, 30, 89, white, 'center')
    text(g, label, x + 116, y, 29, 307, white, 'left', normal)
  }
  key(66, 611, s.xr ? 'A' : c.hint('arm'), t('解锁 / 上锁', 'Arm / disarm'))
  key(524, 611, s.xr ? 'B' : c.hint('assist'), t('切换模式', 'Flight mode'))
  key(66, 668, s.xr ? 'X' : c.hint('view'), t('切换视角', 'Camera'))
  if (f.kind === 'wing' && f.tiltrotor) key(524, 668, s.xr ? 'Y' : c.hint('transition'), t('倾转切换', 'Transition'))
  else if (f.kind === 'wing' && f.engine !== 'prop')
    key(524, 668, s.xr ? 'Y' : c.hint('gear'), t('起落架', 'Landing gear'))
  else if (f.kind === 'wing') key(524, 668, s.xr ? 'Y' : c.hint('flaps'), t('襟翼', 'Flaps'))
  else if (f.kind === 'quad' && f.cameraRig) key(524, 668, s.xr ? 'Y' : c.hint('sensor'), t('切换镜头', 'Sensor'))
  else key(524, 668, s.xr ? 'RT' : c.hint('fire'), t('发射', 'Fire'))
  const bottom = s.xr
    ? t(
        '按左摇杆暂停   ·   长按右摇杆 1 秒重飞   ·   双握把复位视角',
        'L3 pause   ·   Hold R3 1 s to restart   ·   Both grips recenter',
      )
    : t(
        `${c.hint('pause')} 暂停    ·    ${c.hint('reset')} 重飞    ·    ${c.hint('recenter')} 视角复位`,
        `${c.hint('pause')} pause    ·    ${c.hint('reset')} restart    ·    ${c.hint('recenter')} recenter`,
      )
  text(g, bottom, 512, 722, 29, 908, muted, 'center')
}

/** The caller handles resume as a retry when the current sortie has ended. */
export function drawXRMenu(g: Ink, s: XRInstrumentState, hover?: XRMenuAction) {
  const en = s.english ?? isEnglish()
  const t = (zh: string, english: string) => (en ? english : zh)
  const ended = s.ship.phase === 'crashed' || s.mission?.finished || s.mission?.timedOut
  const labels = {
    resume: ended ? t('重新飞行', 'Fly again') : t('继续飞行', 'Resume'),
    recenter: t('视角复位', 'Recenter view'),
    exit: t('退出 VR', 'Exit VR'),
  }
  let title = s.net ? t('飞行菜单', 'Flight menu') : t('已暂停', 'Paused')
  if (ended) title = t('飞行结束', 'Flight ended')
  if (s.reason || s.ship.fault) title = localized(s.reason || s.ship.fault, en)
  begin(g, XR_MENU_WIDTH, XR_MENU_HEIGHT)
  panel(g, 8, 8, 1008, 752, '#07131afa', 28, line)
  text(g, title, 66, 63, 49, 510, white, 'left', title.length > 16 ? sport : normal)
  const q = s.timing
  let perf = s.ship.f.name
  if (q && q.fps > 0) {
    perf = Math.round(q.fps) + ' FPS'
    if (q.p95 > 0) perf += '   ·   P95 ' + q.p95.toFixed(1) + ' ms'
    else if (q.gpuMs > 0) perf += '   ·   GPU ' + q.gpuMs.toFixed(1) + ' ms'
  }
  text(g, perf, 957, 65, 33, 365, cyan, 'right')
  g.fillStyle = line
  g.fillRect(66, 107, 891, 2)
  text(
    g,
    t('视线选中，按下扳机确认', 'Look at an option and press the trigger'),
    512,
    145,
    33,
    860,
    muted,
    'center',
    normal,
  )
  for (const { action, y } of buttons) {
    // Leave the centre dark so the headset's bright gaze cursor is visible.
    const selected = action === hover
    const middle = y + height / 2
    panel(
      g,
      left,
      y,
      width,
      height,
      selected ? '#354920' : '#142a34',
      radius,
      selected ? lime : line,
      selected ? 5 : 2,
    )
    glyph(g, action, middle, selected ? lime : cyan)
    text(g, labels[action], 512, middle, 41, 605, white, 'center', normal)
    if (selected) panel(g, left + width - 35, y + 21, 8, height - 42, lime, 4)
  }
  bindings(g, s, en)
  g.restore()
}
