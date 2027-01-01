import type { StereoSummary } from '../view/xr/stats'
import { save, saved } from '../sim/mission'
import type { Inputs } from '../sim/input'
import { choices, icon, esc } from './common'
import { tr } from './i18n'
import type { XRThrottleMode } from '../view/xr/controllers'

export type HeadsetOptions = {
  source: 'pilot' | 'hands'
  throttle: XRThrottleMode
  travel: 'full' | 'seated' | 'fixed'
  horizon: 'rigid' | 'level'
}
export type VRStatus = 'checking' | 'ready' | 'unavailable'
let status: VRStatus = 'checking'
let serial = 0
export function headsetReady() {
  return status === 'ready'
}
export async function detectHeadset(force = false) {
  const current = ++serial
  let available = false
  if (navigator.gpu && navigator.xr && window.isSecureContext) {
    try {
      available = await navigator.xr.isSessionSupported('immersive-vr')
    } catch {
      /* Denied or unavailable. */
    }
  }
  if (current !== serial) return
  status = available ? 'ready' : 'unavailable'
  document.documentElement.dataset.xr = status
  if (!force) navigator.xr?.addEventListener?.('devicechange', () => void detectHeadset(true))
}

let activeOptions: HeadsetOptions | undefined
export function options(input: Inputs): HeadsetOptions {
  if (activeOptions) return { ...activeOptions }
  const old = saved<Partial<HeadsetOptions> | null>('headset', null)
  return {
    source: old?.source === 'hands' || (old?.source !== 'pilot' && input.device === 'touch') ? 'hands' : 'pilot',
    throttle: old?.throttle === 'absolute' ? 'absolute' : 'incremental',
    travel: old?.travel === 'full' || old?.travel === 'fixed' ? old.travel : 'seated',
    horizon: old?.horizon === 'level' ? 'level' : 'rigid',
  }
}
const groups = {
  source: { pilot: '遥控器或键盘', hands: 'VR 双摇杆' },
  throttle: { incremental: '增量油门', absolute: '直接油门' },
  travel: { seated: '座舱', full: '自由移动', fixed: '仅旋转' },
  horizon: { rigid: '跟随机身', level: '保持水平' },
} as const
export function setHeadset(input: Inputs, key: string, value: string) {
  if (!Object.hasOwn(groups, key)) return
  if (!Object.hasOwn(groups[key as keyof HeadsetOptions], value)) return
  const next = options(input)
  Object.assign(next, { [key]: value })
  activeOptions = next
  save('headset', next)
}
export function headsetPanel(input: Inputs) {
  const cfg = options(input)
  const row = <T extends keyof HeadsetOptions>(key: T, label: string) =>
    `<h3>${tr(label)}</h3>${choices<string>('xr-' + key, cfg[key], groups[key])}`
  const pad = cfg.source === 'hands'
  const key = (label: string) => `<kbd>${esc(label)}</kbd>`
  return `<div class="settings xr-settings">
    <div class="xr-ready">${icon('vr', 25)}<div><b>WebXR · WebGPU</b><p>${tr('每眼独立投影，使用头显原生视场。')}</p></div></div>
    ${row('source', '操纵设备')}
    ${
      pad
        ? `<p>${tr('左摇杆控制油门和偏航，右摇杆控制俯仰和横滚。地面先把左杆拉到底。')}</p>
    <div class="xr-keys"><span>${key('A')} ${tr('解锁 / 上锁')}</span><span>${key('B')} ${tr('切换飞行模式')}</span><span>${key('X')} ${tr('切换视角')}</span><span>${key('Y')} ${tr('机型功能')}</span>
    <span>${key('L3')} ${tr('暂停')}</span><span>${key('R3')} ${tr('长按复位')}</span></div>
    ${row('throttle', '手动与巡航油门')}
    <p>${tr(cfg.throttle === 'absolute' ? '以摇杆位置控制，松杆回到 50%。' : '推拉改变油门，松杆保持当前油门。自稳悬停时中杆定高。')}</p>`
        : `
    <p>${tr('保持当前输入和校准。VR 手柄不会接管操纵。')}</p>
    <div class="xr-keys"><span>${key(input.hint('arm'))} ${tr('解锁 / 上锁')}</span><span>${key(input.hint('assist'))} ${tr('切换飞行模式')}</span><span>${key(input.hint('view'))} ${tr('切换视角')}</span><span>${key(input.hint('pause'))} ${tr('暂停')}</span></div>`
    }
    ${row('travel', '头部移动范围')}
    <p>${tr('座舱限制位移至 8 cm，自由移动为 35 cm。眼距由头显提供。')}</p>
    ${row('horizon', '飞行视角')}
    <p>${tr(cfg.horizon === 'level' ? '锁定地平线，保留机头方向与头部转动。' : '保留飞行器的滚转和俯仰。')}</p>
    <p class="xr-note">${tr(pad ? '面朝前方进入。双手同时按握把或按 N 可重新居中。' : '面朝前方进入，按 N 可重新居中。').replace(' N ', ' ' + esc(input.hint('recenter')) + ' ')}</p>
    <button data-do="immerse" class="primary wide">${icon('vr', 20)} ${tr('进入 VR')}</button>
  </div>`
}

export function unavailable() {
  return `<p>${tr('请用支持 WebGPU 和沉浸式 WebXR 的头显浏览器打开，或在连接头显后重新检测。')}</p>
   <button class="secondary wide" data-do="xr-retry">${icon('restart', 16)} ${tr('重新检测头显')}</button>`
}

export function flightReport(r?: StereoSummary) {
  if (!r || !r.renders) return ''
  return `<div id="xr-report">
  <b>VR · ${r.width} × ${r.height} ${tr('每眼')}${r.hz ? '　' + r.hz + ' Hz' : ''}</b>
  <span>${r.fps.toFixed(1)} FPS　·　P95 ${r.p95.toFixed(1)} ms　·　${r.seconds.toFixed(1)} s</span>
  <small>${tr('双眼渲染')} ${r.renders}　·　${tr('旋转重投影')} ${r.warps}　·　${r.layer}</small></div>`
}
