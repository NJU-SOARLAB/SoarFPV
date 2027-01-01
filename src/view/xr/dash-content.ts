import type { ArenaClient } from '../../net/client'
import { attitude, SEA_LEVEL } from '../../sim/aero'
import { retractable, wingspeed } from '../../sim/fleet'
import type { Flight } from '../../sim/flight'
import type { Inputs } from '../../sim/input'
import { clamp, DEG } from '../../sim/math'
import type { Mission } from '../../sim/mission'
import { pitchLimit } from '../../sim/rates'
import { english } from '../../ui/en'
import type { FrameQueue } from '../frame-queue'
import type { XRThrottleMode } from './controllers'

export type XRInstrumentState = {
  ship: Flight
  controls: Pick<Inputs, 'device' | 'hint' | 'stick' | 'armPosition'>
  mission?: Mission
  net?: Pick<ArenaClient, 'state' | 'me'>
  timing?: Pick<FrameQueue, 'fps' | 'p95' | 'gpuMs'>
  xr: boolean
  connected?: boolean
  throttleMode?: XRThrottleMode
  hidden?: boolean
  reason?: string
  english?: boolean
}

export const localized = (zh: string, en: boolean) => (en && Object.hasOwn(english, zh) ? english[zh] : zh)
export const percent = (v: number) => Math.round(clamp(v) * 100) + '%'
export function signed(v: number) {
  if (Math.abs(v) < 0.05) return '0.0'
  return (v > 0 ? '+' : '') + v.toFixed(1)
}
function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds))
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')
}
const distance = (m: number) => (m < 100 ? m.toFixed(1) : Math.round(m)) + ' m'

export function mechanics({ ship, controls }: XRInstrumentState, en: boolean) {
  const { f, dyn: d } = ship
  const rpm = Math.round(d.rotor * f.maxRPM) + ' rpm'
  if (f.kind === 'heli') return rpm + '   ·   ' + (en ? 'COL ' : '总距 ') + signed(d.collective * pitchLimit) + '°'
  if (f.kind === 'quad') return rpm + '   ·   ' + Math.round(d.power) + ' W'
  const t = (zh: string, english: string) => (en ? english : zh)
  if (f.tiltrotor) {
    let mode = t('转换', 'CONVERT')
    if (d.nacelle < 0.005) mode = t('垂起', 'HOVER')
    else if (d.nacelle > 0.995) mode = t('巡航', 'CRUISE')
    return mode + '   ·   ' + t('倾角 ', 'TILT ') + Math.round(d.nacelle * 90) + '°'
  }
  let gear = t('起落架 ', 'GEAR ') + percent(d.gear)
  if (d.gear === 0) gear = t('已收轮', 'GEAR UP')
  else if (d.gear === 1) gear = t('已放轮', 'GEAR DOWN')
  if (f.engine === 'jet') return 'N1 ' + percent(d.rotor) + '   ·   ' + Math.round(d.egt) + ' °C   ·   ' + gear
  const flaps = controls.stick.flaps ? t('襟翼放下', 'FLAPS DOWN') : t('襟翼收回', 'FLAPS UP')
  const config = retractable(f) ? gear : flaps
  return 'AoA ' + signed(d.alpha / DEG) + '°   ·   ' + config
}

export type Strip = {
  label: string
  detail: string
  value?: string
  warning?: boolean
  progress?: number
  bearing?: number
}

// Only one advisory is shown. Flying the aircraft takes priority over scoring.
export function advisory(s: XRInstrumentState, en: boolean): Strip | undefined {
  const { ship: a, controls: c, xr } = s
  const { f, dyn: d, phase } = a
  if (phase === 'crashed') return { label: en ? 'IMPACT' : '坠机', detail: localized(a.fault, en), warning: true }
  if (xr && s.connected === false)
    return {
      label: 'XR',
      detail: en ? 'Reconnect both controllers and centre the sticks' : '请连接左右手柄，并将摇杆回中',
      warning: true,
    }
  if (a.autoRotating) {
    const flare = a.agl < ((f.id === 'zen700' ? 6 : 5) * SEA_LEVEL) / d.rho && a.vel.y < -1.5
    return {
      label: en ? 'HOLD' : '自旋',
      detail: flare
        ? en
          ? 'Raise collective to flare'
          : '提总距，减小下沉'
        : en
          ? 'Autorotation · Keep rotor speed up'
          : '自旋下滑，保持旋翼转速',
      warning: true,
    }
  }
  if (phase === 'cut') return { label: en ? 'CUT' : '动力中断', detail: localized(a.status(), en), warning: true }
  if (phase === 'check' || phase === 'start')
    return {
      label: phase === 'check' ? 'CHECK' : 'START',
      detail: localized(a.status(), en),
      value: en ? 'Throttle low' : '保持低油门',
      progress: clamp(a.elapsed / (phase === 'check' ? 1.2 : f.startTime)),
    }
  if (phase !== 'live' && !(f.kind === 'wing' && f.sailplane && !d.onGround)) {
    let detail: string
    if (xr) detail = en ? 'Lower left stick fully, then press A' : '左杆拉到底，再按 A 解锁'
    else if (c.armPosition !== undefined)
      detail = localized(c.armPosition ? '将开关拨回 DISARM，再拨到 ARM' : '油门最低，拨到 ARM 即可启动', en)
    else if (c.device === 'keyboard')
      detail = en
        ? `${c.hint('zero')} zero throttle   ·   ${c.hint('arm')} arm   ·   ${c.hint('power')} cold start`
        : `${c.hint('zero')} 油门归零   ·   ${c.hint('arm')} 解锁   ·   ${c.hint('power')} 冷启动`
    else if (c.device === 'gamepad')
      detail = en ? `Throttle low, then press ${c.hint('arm')}` : `油门拉到底，再按 ${c.hint('arm')} 解锁`
    else detail = en ? 'Throttle fully down, then arm' : '将油门拉到底，再解锁'
    return { label: en ? 'START' : '启动', detail }
  }
  if (f.kind === 'wing' && !d.onGround && (!f.tiltrotor || d.nacelle > 0.84)) {
    if (a.agl > 0.75 && (d.separation > 0.19 || d.bodyAir.length() < wingspeed(f) * 1.04))
      return { label: en ? 'STALL' : '失速', detail: en ? 'Lower the nose' : '压低机头', warning: true }
    if (retractable(f) && d.gear < 1 && a.agl < 5 && a.vel.y < -0.44)
      return {
        label: en ? 'GEAR' : '起落架',
        detail: en ? 'Landing gear not locked' : '起落架未锁定',
        warning: true,
      }
  }
  if (d.energy < 0.12)
    return {
      label: en ? 'LOW' : '余量低',
      detail: localized(f.cells ? '低电量' : '燃油不足', en),
      value: percent(d.energy),
      warning: true,
    }
  if (f.kind === 'wing' && f.sailplane && !d.onGround && d.rotor < 0.07 && !s.net) {
    const rate = a.vario.rate
    const text = (v: number) => (v >= 0.05 ? '+' : '') + (Math.abs(v) < 0.05 ? 0 : v).toFixed(1) + ' m/s'
    return {
      label: 'TE',
      value: text(rate),
      detail: (en ? 'Air ' : '气流 ') + text(a.wind.y),
      warning: rate < -1.45,
    }
  }
}

export function objective(s: XRInstrumentState, en: boolean): Strip {
  const { ship: a, mission: m, net } = s
  const room = net?.state,
    me = net?.me
  if (room && me) {
    const value = clock(room.remaining)
    if (room.phase === 'countdown' || me.respawn > 0)
      return {
        label: 'ONLINE',
        detail: localized(me.respawn > 0 ? '即将重生' : '准备起飞', en),
        value: Math.ceil(me.respawn || room.remaining) + ' s',
      }
    if (room.phase === 'result' || me.finish !== null)
      return { label: 'ONLINE', detail: en ? 'Finished' : '比赛结束', value }
    return room.mode === 'race'
      ? {
          label: (en ? 'LAP ' : '圈 ') + (me.laps + 1) + '/' + room.target,
          detail: (en ? 'Gate ' : '赛门 ') + (me.next + 1),
          value,
        }
      : {
          label: (en ? 'PTS ' : '得分 ') + me.score + '/' + room.target,
          detail: (en ? 'Shield ' : '护盾 ') + me.health + '%',
          value,
        }
  }
  if (m && m.mode !== 'free') {
    if (m.finished || m.timedOut)
      return {
        label: m.timedOut ? 'TIME' : 'FINISH',
        detail: m.timedOut ? (en ? 'Time expired' : '挑战超时') : en ? 'Challenge complete' : '挑战完成',
        value: clock(m.elapsed),
      }
    const goal = m.objective
    // Bearing is relative to the aircraft's nose, independent of head motion.
    const bearing =
      goal && Math.hypot(goal.x - a.pos.x, goal.z - a.pos.z) > 0.35
        ? Math.atan2(goal.x - a.pos.x, a.pos.z - goal.z) - attitude(a.q).heading
        : undefined
    const index = Math.min(m.index + 1, m.total) + '/' + m.total
    const guide = m.guidance
    if (m.mode === 'school' && m.task && guide) {
      const holding = guide.accepted && m.task.hold > 0
      return {
        label: index,
        detail: holding
          ? (en ? 'Hold position' : '保持位置') + '   ·   ' + distance(guide.distance)
          : localized(m.task.label, en),
        value: holding ? Math.max(0, m.task.hold - m.hold).toFixed(1) + ' s' : distance(guide.distance),
        bearing: holding ? undefined : bearing,
        progress: holding ? clamp(m.hold / m.task.hold) : undefined,
      }
    }
    const dist = goal ? distance(a.pos.distanceTo(goal)) : ''
    if (m.mode === 'trial')
      return { label: (en ? 'GATE ' : '赛门 ') + index, detail: dist, value: clock(m.elapsed), bearing }
    const key = s.xr ? (en ? 'Right trigger' : '右扳机') : s.controls.hint('fire')
    return {
      label: (en ? 'HITS ' : '命中 ') + m.index + '/' + m.total,
      detail: (en ? 'Fire · ' : '发射 · ') + key + '    ' + dist,
      value: clock(m.limit - m.elapsed),
      bearing,
    }
  }
  if (a.flown && a.dyn.onGround)
    return {
      label: en ? 'LAND' : '着陆',
      detail: en ? 'Touchdown' : '成功接地',
      value: Math.max(0, a.touchdown).toFixed(1) + ' m/s',
    }
  if (!a.flown && a.dyn.onGround) {
    const runway = a.f.kind === 'wing' && !a.f.tiltrotor
    const keys = !s.xr && s.controls.device === 'keyboard'
    const hint = keys ? s.controls.hint('more') : en ? 'Left stick up' : '推左杆'
    const climb = en ? 'Climb gently' : '缓慢升空'
    const pull = en ? 'Accelerate and gently pull back' : '加速滑跑，轻拉抬头'
    return {
      label: en ? 'ARMED' : '已解锁',
      detail: hint + '   ·   ' + (runway ? pull : climb),
    }
  }
  const heading = (Math.round(attitude(a.q).heading / DEG) + 360) % 360
  const aux =
    a.f.kind === 'wing' && a.f.engine === 'jet'
      ? Math.round(a.dyn.fuelFlow) + ' mL/min'
      : a.dyn.load.toFixed(1) + ' G'
  return {
    label: (en ? 'HDG ' : '航向 ') + String(heading).padStart(3, '0') + '°',
    detail: aux,
    value: clock(a.airTime),
  }
}
