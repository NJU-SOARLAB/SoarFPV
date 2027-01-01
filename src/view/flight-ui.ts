import { climbText } from '../sim/telemetry'
import { beaufort } from '../world/weather'
import { flightMode, pitchLimit } from '../sim/rates'
import { tr } from '../ui/i18n'
import { button, esc, icon, prefs, views, $ } from '../ui/common'
import type { Inputs } from '../sim/input'
import type { Flight } from '../sim/flight'
import { type Mission, fmtTime } from '../sim/mission'
import type { ArenaClient } from '../net/client'
import { clamp } from '../sim/math'
import { retractable, wingspeed } from '../sim/fleet'
import { colours } from '../ui/lobby'

export function flightShell() {
  return `<div id="flight">
    <canvas id="view" aria-label="${tr('三维飞行场景')}"></canvas><canvas id="hud" aria-label="${tr('飞行仪表')}"></canvas>
    <div class="in-game flight-info"></div>
    <div class="in-game" id="pilot-keys"></div>
    <div class="in-game flight-actions">
     <button class="viewbtn" data-do="view" aria-label="${tr('切换视角')}">${icon('video')}<span id="cam"></span><kbd id="cam-key"></kbd></button>
     ${button('vr', 'vr', tr('VR 飞行'), 'icon-btn xr-only')}
     ${button('restart', 'reset', tr('复位'))}${button('help', 'help', tr('操作指南'))}${button('pause', 'pause', tr('暂停与设置'))}
    </div>
    <div id="flight-note" class="in-game"></div>
    <div id="startup" class="in-game" aria-live="polite"></div>
    <div id="signal" class="in-game"></div>
    <div id="stats" class="in-game"></div>
    <div id="mechanics" class="in-game" hidden></div>
    <div id="virtual" hidden>
     <div data-stick="left" class="stick" aria-label="${tr('油门和偏航')}"><i></i></div>
     <div data-stick="right" class="stick" aria-label="${tr('俯仰和横滚')}"><i></i></div>
     <button data-hold="fire" aria-label="${tr('发射')}">${icon('crosshair', 26)}</button>
     <button data-hold="brake" aria-label="${tr('刹车')}">${tr('刹车')}</button>
    </div>
  </div>`
}

// Keep the live WebGPU and HUD canvases, pointer capture and listeners.
export function translateFlightShell() {
  const next = document.createElement('template')
  next.innerHTML = flightShell()
  const live = $('#flight')
  for (const attr of ['aria-label', 'title']) {
    const nodes = live.querySelectorAll('[' + attr + ']')
    next.content
      .querySelectorAll('[' + attr + ']')
      .forEach((el, i) => nodes[i]?.setAttribute(attr, el.getAttribute(attr)!))
  }
  $('[data-hold=brake]', live).textContent = tr('刹车')
}

const lastValues = new WeakMap<HTMLElement, string>()
function put(q: string, value: string) {
  const el = $(q)
  if (lastValues.get(el) === value) return
  lastValues.set(el, value)
  el.hidden = !value
  el.innerHTML = value
}
export function progress(a: Flight, controls: Inputs) {
  const f = a.f
  const low = a.throttle <= 0.04
  const keys = controls.device === 'keyboard'
  if (a.phase === 'crashed' || a.phase === 'cut' || a.autoRotating) return ''
  if (f.kind === 'wing' && !f.tiltrotor && a.flown && !a.dyn.onGround && (a.phase === 'ready' || a.phase === 'off'))
    return ''
  if (a.phase === 'live') {
    // A low indoor hover is already airborne. Keep the half-metre
    // threshold for mission scoring independent from the takeoff tip.
    const lifted = (f.kind !== 'wing' || f.tiltrotor) && a.airTime >= 0.22 && a.agl > 0.1
    if (a.flown || lifted || a.elapsed > 15) return ''
    const tip =
      f.kind === 'wing' && !f.tiltrotor
        ? (keys
            ? tr('按住 W 加速，按 ↓ 抬头').replace('W', controls.hint('more')).replace('↓', controls.hint('back'))
            : tr('推油门滑跑，轻拉俯仰杆')) +
          tr(' · 抬轮约 ') +
          Math.round(wingspeed(f) * 4.35) +
          ' km/h'
        : keys
          ? tr('按住 W 升空，↑ 向前飞').replace('W', controls.hint('more')).replace('↑', controls.hint('forward'))
          : tr('缓推左杆升空，前推右杆飞行')
    return `<div class="power-line">${icon('ok', 17)} ${tr(a.status())}　·　${tip}</div>`
  }
  const hint = (key: 'start' | 'power' | 'arm') => (controls.device === 'touch' ? '' : ' ' + esc(controls.hint(key)))
  const physical = controls.armPosition
  const off = a.phase === 'off',
    wait = (a.phase === 'ready' || a.phase === 'hold') && low
  const ratio = clamp(a.elapsed / (a.phase === 'check' ? 1.2 : f.startTime))
  return `<div class="power-line">${icon('power', 17)}<strong>${tr(a.status())}</strong> · ${a.f.name}</div>
  ${
    physical !== undefined && (off || a.phase === 'ready' || a.phase === 'hold')
      ? `<div class="radio-ready">${esc(controls.hint('arm'))}　<b>${physical ? 'ARM' : 'DISARM'}</b></div>`
      : off
        ? `<div class="boot-action"><button class="primary" data-do="start">${tr('一键启动')}${hint('start')}</button><button class="secondary" data-do="power">${tr('手动通电')}${hint('power')}</button></div>`
        : wait
          ? `<button class="primary" data-do="arm">${tr('解锁动力')}${hint('arm')}</button>`
          : a.phase === 'ready' || a.phase === 'hold'
            ? ''
            : `<progress max="100" value="${Math.round(ratio * 100)}"></progress>`
  }
  <p>${!low ? tr('请保持油门最低') + (keys ? ' · ' + controls.hint('zero') + ' ' + tr('油门归零') : tr('，左杆拉到底')) : physical !== undefined && (off || wait) ? (physical ? tr('将开关拨回 DISARM，再拨到 ARM') : tr('油门最低，拨到 ARM 即可启动')) : off ? (keys ? esc(controls.hint('arm')) + ' · ' : '') + tr('立即启动，手动通电可体验完整自检') : wait ? tr('保持低油门，解锁即可启动') : tr('启动中，保持油门最低')}</p>`
}
export function instrumentText(a: Flight, control: Inputs, mission?: Mission, net?: ArenaClient) {
  const state = net?.state,
    me = net?.me
  const mode = flightMode(control.stick, a.f)
  const label =
    mode === 'angle'
      ? tr('自稳')
      : mode === 'horizon'
        ? 'HORIZON'
        : a.f.kind === 'quad'
          ? 'ACRO'
          : a.f.kind === 'wing' && a.f.tiltrotor
            ? tr('角速度模式')
            : tr('手动')
  const position = control.armPosition
  const armed = a.phase === 'live' || a.phase === 'start' || a.armPending
  const hint = (k: Parameters<Inputs['hint']>[0]) =>
    control.device === 'touch' ? '' : '<kbd>' + esc(control.hint(k)) + '</kbd>'
  put(
    '.flight-info',
    `<span>${a.f.name}</span><button data-do="assist" data-flight-mode="${mode}" title="${tr('切换飞行模式')}"><b>${label}</b>${hint('assist')}</button>${state ? '' : `<button data-do="arm" data-armed="${armed}" data-airborne="${!a.dyn.onGround}" title="${tr('解锁 / 上锁')}"><i></i>${position === undefined ? (a.autoRotating ? tr('恢复动力') : armed ? tr('上锁') : tr('解锁')) : `<em data-arm-position="${position ? 'on' : 'off'}">${position ? 'ARM' : 'DISARM'}</em>${armed === position ? '' : ' · ' + (armed ? tr('已解锁') : tr('动力已上锁'))}`}${hint('arm')}</button>`}`,
  )
  const manual = a.f.kind === 'quad' ? 'Acro' : a.f.kind === 'wing' && a.f.tiltrotor ? tr('角速度模式') : tr('手动')
  put(
    '#pilot-keys',
    `<button data-do="angle" aria-pressed="${mode === 'angle'}">${hint('angle')}${tr('自稳')}</button>${a.f.kind === 'quad' ? `<button data-do="horizon" aria-pressed="${mode === 'horizon'}">${hint('horizon')}Horizon</button>` : ''}<button data-do="acro" aria-pressed="${mode === 'acro'}">${hint('acro')}${manual}</button>
  <button data-do="tune" title="${tr('摇杆与角速度')}" aria-label="${tr('摇杆与角速度')}">${icon('activity', 15)}<small>Rates</small></button>${control.stick.brake ? `<em>${tr('刹车')}</em>` : ''}`,
  )
  put('#cam-key', control.device === 'touch' ? '' : esc(control.hint('view')))
  put('#cam', prefs.camera === 'fpv' ? 'FPV' : tr(views[prefs.camera]))
  const gear = a.dyn.gear
  const status = gear === 1 ? tr('已放下') : gear === 0 ? tr('已收起') : Math.round(gear * 100) + '%'
  const f = a.f
  let mechanics = ''
  if (!a.world.indoor && (!a.world.stillAir || (f.kind === 'wing' && f.sailplane))) {
    mechanics += `<button data-do="airflow" ${state ? `data-room-force="${beaufort(state.weather.wind)}"` : ''} aria-pressed="${prefs.airflow}" title="${tr('显示 / 隐藏气流')}">${icon('wind', 16)} ${tr('气流')} ${hint('airflow')}</button>`
  }
  if (f.kind === 'wing') {
    if (f.tiltrotor) {
      const tilt = a.dyn.nacelle,
        request = !!control.stick.cruise
      const label =
        tilt < 0.001 && !request
          ? tr('垂起')
          : tilt > 0.999 && request
            ? tr('固定翼巡航')
            : request
              ? tr('前倾转换')
              : tr('回转悬停')
      mechanics += `<button data-do="transition" data-motion="${tilt > 0 && tilt < 1}" aria-pressed="${request}" title="${tr('垂起 / 固定翼')}">${label} · ${Math.round(tilt * 90)}° ${hint('transition')}</button>`
    }
    mechanics += `<button data-do="flaps" aria-pressed="${!!control.stick.flaps}">${tr('襟翼')} ${hint('flaps')}</button>`
    if (retractable(f))
      mechanics += `<button data-do="gear" data-motion="${gear > 0 && gear < 1}">${tr('起落架')} · ${status} ${hint('gear')}</button>`
  } else if (f.kind === 'heli') {
    const pitch = a.dyn.collective * pitchLimit
    if (a.autoRotating || (a.phase === 'hold' && a.dyn.rotor > 0.02)) {
      const cue = ((f.id === 'zen700' ? 6 : 5) * 1.225) / Math.max(0.7, a.dyn.rho)
      const flare = a.autoRotating && control.stick.assist && a.vel.y < -1.5 && a.agl < cue
      const status = a.autoRotating ? (flare ? tr('提总距') : tr('自旋下滑')) : tr('旋翼滑转')
      mechanics += `<strong data-autorotation="${flare ? 'flare' : 'coast'}">${status} · ${Math.round(a.dyn.rotor * f.maxRPM)} rpm</strong>`
    }
    mechanics += `<button data-do="pitchCurve" title="${tr('螺距曲线')}">${icon('activity', 15)} ${tr('总距')} ${pitch > 0 ? '+' : ''}${pitch.toFixed(1)}° · ${control.stick.assist ? tr('自动') : tr('曲线')}</button>`
  } else if (f.cameraRig === 'gimbal') {
    mechanics += `<button data-do="gimbalDown" title="${tr('云台下俯')}">↓ ${hint('gimbalDown')}</button>
      <button data-do="sensor">${tr('云台')} ${prefs.tilt ?? f.tilt}° · ${prefs.rig === 1 ? 3 : 1}× ${hint('sensor')}</button>
      <button data-do="gimbalUp" title="${tr('云台上仰')}">↑ ${hint('gimbalUp')}</button>`
  } else if (f.cameraRig === 'array') {
    const view = ['虚拟前视', '右前鱼眼', '右后鱼眼', '左后鱼眼', '左前鱼眼'][prefs.rig] ?? '虚拟前视'
    mechanics += `<button data-do="sensor">${icon('video', 15)} ${tr(view)} ${hint('sensor')}</button>`
  }
  put('#mechanics', mechanics)
  put('#startup', state ? '' : progress(a, control))
  put(
    '#signal',
    state?.phase === 'countdown'
      ? Math.ceil(state.remaining) + `<small>${tr('准备起飞')}</small>`
      : me && me.respawn > 0
        ? Math.ceil(me.respawn) + `<small>${tr('即将重生')}</small>`
        : '',
  )
  const training = mission?.guidance
  const task = mission?.task
  if (training && task && mission) {
    const { horizontal, vertical, distance, inside, stable, accepted } = training
    const direction = Math.abs(vertical) < 0.05 ? '·' : vertical > 0 ? '↑' : '↓'
    const value = (v: number) => (v >= 100 ? Math.round(v) : v.toFixed(1)) + ' m'
    const holding = task.hold > 0
    const status = accepted
      ? tr('保持')
      : inside
        ? task.land
          ? tr('停稳')
          : tr('减速回平')
        : Math.abs(vertical) > task.radius
          ? vertical > 0
            ? tr('上升')
            : tr('下降')
          : tr('靠近目标')
    const switchKey = task.stage === 'cruise' || task.stage === 'brake' ? hint('transition') : ''
    const metrics = `<div class="training-range" data-accepted="${accepted}">
      <span>${task.land ? tr('落点距离') : tr('目标距离')}<b>${value(distance)}</b></span>
      <span>${tr('水平')}<b>${value(horizontal)}</b></span>
      <span>${tr('高差')}<b>${direction} ${value(Math.abs(vertical))}</b></span>
      ${holding ? `<span class="training-hold"><b>${status} · ${Math.max(0, task.hold - mission.hold).toFixed(1)}s</b><progress max="${task.hold}" value="${mission.hold}"></progress></span>` : ''}
    </div>`
    put(
      '#flight-note',
      `<div class="training-card${mission.hoverTarget ? ' hover-target' : ''}"><div class="training-title"><strong>${mission.index + 1}/${mission.total}</strong> ${switchKey} ${tr(mission.hint)}</div>${metrics}</div>`,
    )
    return
  }
  if (state && me) {
    const race = state.mode === 'race'
    put(
      '#flight-note',
      `<strong>${fmtTime(state.remaining)}</strong>${
        race
          ? me.finish !== null
            ? tr('已完赛')
            : `${tr('第')} ${me.laps + 1}/${state.target} ${tr('圈  ·')}  ${me.next + 1} ${tr('号门')}`
          : `${tr('护盾')} ${me.health}%　·　${me.shield > 0 ? tr('重生保护') : me.score + ' / ' + state.target + tr(' 分')}`
      }`,
    )
    const showFlow = prefs.hud && !me.respawn && !a.world.indoor && prefs.airflow && !a.world.stillAir
    const te = prefs.hud && !me.respawn && a.f.kind === 'wing' && a.f.sailplane && a.dyn.rotor < 0.07
    const wind = Math.hypot(a.wind.x, a.wind.z)
    const bearing = (Math.round((Math.atan2(a.wind.x, -a.wind.z) * 180) / Math.PI) + 360) % 360
    const strip =
      showFlow || te
        ? `<output class="net-weather" data-wind="${state.weather.wind}" data-local-speed="${wind.toFixed(2)}">
      ${showFlow ? `<span>${wind > 0.05 ? `${bearing}° · ` : ''}${wind.toFixed(1)} m/s</span><span>${tr('气流')} ↑ ${climbText(a.wind.y)}</span>` : ''}
      ${te ? `<span>TE ${climbText(a.vario.rate)}</span>` : ''}</output>`
        : ''
    put(
      '#stats',
      strip +
        state.players
          .map(
            (p, i) =>
              `<div class="${p.id === me.id ? 'self' : ''}">${i + 1}　${esc(p.alias)}<b>${race ? p.laps + ' / ' + p.next : p.score + tr(' 分')}</b></div>`,
          )
          .join(''),
    )
  } else if (mission && mission.mode !== 'free') {
    const timed = mission.mode === 'target' ? mission.limit - mission.elapsed : mission.elapsed
    let hint = tr(mission.hint)
    if (mission.mode === 'target') {
      if (control.device === 'touch') hint = tr('瞄准橙色浮标，点按发射')
      if (control.device !== 'touch') hint = tr('瞄准橙色浮标，发射键') + ' ' + control.hint('fire')
    }
    put(
      '#flight-note',
      `<strong>${Math.min(mission.index + 1, mission.total)}/${mission.total}</strong> ${hint}
      ${mission.mode === 'school' && mission.task?.hold ? `<progress max="${mission.task.hold}" value="${mission.hold}"></progress>` : ''}
      <strong>${fmtTime(Math.max(0, timed))}</strong>`,
    )
  } else {
    put(
      '#flight-note',
      a.phase === 'live' && a.flown && a.dyn.onGround
        ? tr('成功接地　·　下沉率 ') + Math.max(0, a.touchdown).toFixed(1) + ' m/s'
        : '',
    )
  }
}
