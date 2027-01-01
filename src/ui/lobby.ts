import { hostingWeather, roomForecast, type RoomRole } from './room-weather'
import type { Weather } from '../world/weather'
import { shutterReadout } from '../view/exposure'
import { cues } from '../view/music'
import { flightMode } from '../sim/rates'
import { keyActions, keyLabels, keyText } from '../sim/keys'
import { tr, isEnglish, language } from './i18n'
import { fleet, types, type Frame, wingspeed, spanLabel } from '../sim/fleet'
import { places, type Locale } from '../world/terrain'
import { modes, saved, scoreKey, fmtTime, type Solo, type RecordBook } from '../sim/mission'
import { ROUND_RULES, MAX_PLAYERS } from '../net/protocol'
import { configuredFrame, hasAirframeTune } from '../sim/airframe-tuning'
import type { RoomState, Mode } from '../net/protocol'
import {
  button,
  choices,
  devices,
  esc,
  icon,
  img,
  logo,
  planeLabel,
  prefs,
  slider,
  toggle,
  views,
  wordmark,
} from './common'
import type { Inputs } from '../sim/input'

export type Page = 'home' | 'fleet' | 'maps' | 'online'
const tabs = { home: '飞行大厅', fleet: '机库', maps: '地图', online: '联机对战' }
export function header(page: Page, controls: Inputs) {
  return `<header class="topbar">
  <button class="brand" data-do="home" aria-label="${tr('SoarFPV 飞行大厅')}">${logo}<b>SOAR <em>LAB</em></b></button>
  <nav>${Object.entries(tabs)
    .map(
      ([key, name]) => `<button data-do="${key}" ${key === page ? 'aria-current="page"' : ''}>${tr(name)}</button>`,
    )
    .join(
      '',
    )}<button class="lab-nav" data-do="dynamics" aria-label="${tr('动力学试验台')}" title="${tr('动力学试验台')}">${icon('activity', 18)}<span>${tr('动力学试验台')}</span></button>${page === 'home' ? `<button class="lab-nav wx-nav" data-do="weather" aria-label="${tr('风场与滑翔')}" title="${tr('风场与滑翔')}">${icon('wind', 18)}<span>${tr('风场')}</span></button>` : ''}</nav>
  <div class="tools">
  <button class="device-btn" data-do="controls" title="${tr('控制器与标定')}">${icon('gamepad', 21)} <span>${controls.device === 'gamepad' ? tr('遥控器') : tr(devices[controls.device])}</span></button>
  ${button(prefs.muted ? 'mute' : 'volume', 'mute', prefs.muted ? tr('开启声音') : tr('静音'))}
  ${button('settings', 'options', tr('飞行设置'))}
  ${button(document.fullscreenElement ? 'min' : 'max', 'full', tr('切换全屏'))}
  </div></header>`
}
export const modesList = ['free', 'school', 'trial', 'target'] as const
const subtitle = (p: Locale) =>
  isEnglish() ? (p.indoor ? 'Indoor · 3″–5″' : p.dem ? 'USGS · 3DEP' : p.night ? 'Night flight' : 'Outdoor') : p.sub
export function setupCards(f: Frame, p: Locale, online = false) {
  return `<button class="setup vehicle" data-do="fleet"><span class="eyebrow">${tr('飞行器')}${!online && hasAirframeTune(f) ? ` <em class="tune-flag">${tr('已调校')}</em>` : ''}</span><b>${f.name}</b><small>${planeLabel(f)}</small>${img(f.id)}${icon('open', 16)}</button>
    <button class="setup location" data-do="maps">${img(p.id)}<span class="eyebrow">${tr('飞行场地')}</span><b>${tr(p.name)}</b><small>${subtitle(p)}</small>${icon('open', 16)}</button>
    ${online ? '' : `<button class="setup conditions" data-do="options"><span class="eyebrow">${tr('飞行设置')}</span><b>${prefs.assist ? tr('自稳') : flightMode(prefs, f) === 'horizon' ? 'HORIZON' : f.kind === 'quad' ? 'ACRO' : tr('手动')} · ${prefs.camera === 'fpv' ? 'FPV' : tr(views[prefs.camera])}</b><small>${prefs.mode === 'free' ? (prefs.air ? tr('空中起飞') : tr('地面起飞')) : prefs.mode === 'school' ? tr('地面起飞') : tr('空中起飞')}　${p.indoor ? tr('无风') : prefs.thermals && !p.night ? tr('热气流') + ' · ' + prefs.wind + ' m/s' : prefs.wind ? prefs.wind + ' m/s' : prefs.turbulence ? tr('湍流') : tr('无风')}</small>${icon('open', 16)}</button>`}`
}
export function home(f: Frame, p: Locale, controls: Inputs) {
  const mode = prefs.mode
  const record = saved<RecordBook | null>(scoreKey(mode, p.id, f.id, hasAirframeTune(f)), null)
  return `<div class="landing">
    <section class="hero">
      <div class="hero-copy">
        <div class="masthead">${wordmark}<small>${tr('无人机飞行模拟器')}</small></div>
        <div class="playlist" aria-label="${tr('单人模式')}">${modesList
          .map(
            (k) => `<button data-mode="${k}" aria-pressed="${mode === k}">
            ${icon(modes[k].icon, 23)}<strong>${tr(modes[k].title)}</strong><span>${icon('right', 17)}</span></button>`,
          )
          .join('')}</div>
        <div class="mode-desc">${record ? icon('trophy', 16) + tr(' 个人最佳　') + fmtTime(record.best) : tr(modes[mode].desc)}</div>
      </div>
      <button class="score-switch" data-do="music" aria-pressed="false"><span class="equalizer" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><span id="score-title">${tr('播放音乐')}</span></button>
      <button class="link-room vr-entry xr-only" data-do="vr">${icon('vr', 19)} ${tr('VR 飞行')} ${icon('right', 15)}</button>
      <button class="link-room"  data-do="online">${icon('users', 17)} ${tr('加入房间')} ${icon('right', 15)}</button>
    </section>
    <section class="preflight" aria-label="${tr('本次飞行')}">
      ${setupCards(f, p)}
      <button class="launch" data-do="go">${icon('navigate', 30)}<b>${tr('开始飞行')}</b><kbd>${controls.keymap.start === 'Enter' ? '↵' : esc(keyText(controls.keymap.start))}</kbd></button>
    </section>
    <footer class="bottombar">
      <button data-do="help">${icon('keyboard', 16)} ${tr('操作指南')} <kbd>${esc(keyText(controls.keymap.help))}</kbd></button>
      <button data-do="controls">${icon('sliders', 15)} ${tr('键位与遥控器')}</button>
      <button data-do="tune">${icon('activity', 15)} ${tr('摇杆与角速度')}</button>
      ${import.meta.env.MODE === 'pages' ? `<a class="lab-link" href="${isEnglish() ? '/open-source/' : '/zh/open-source/'}">SOARLAB ${icon('open', 14)}</a>` : ''}
      <a href="https://github.com/NJU-SOARLAB/SoarFPV" target="_blank" rel="noopener noreferrer">GPLv3　·　GitHub ${icon('open', 14)}</a>
    </footer></div>`
}
export function title(kicker: string, name: string, back = 'back') {
  return `<div class="section-title">${button('back', back, tr('返回'), 'back-btn')}<h1>${name}</h1><span class="eyebrow">${kicker}</span></div>`
}
export function hangar(original: Frame) {
  const f = configuredFrame(original)
  return `<section class="subpage hangar">
    ${title('HANGAR / ' + String(fleet.length).padStart(2, '0'), tr('选择飞行器'))}
    <div class="hangar-grid">
      <section class="browser">
        ${choices('type', f.kind, types)}
        ${fleet
          .filter((other) => other.kind === f.kind)
          .map(
            (o) => `<button class="craft-row" data-plane="${o.id}" aria-pressed="${f.id === o.id}">
          ${img(o.id)}<span><b>${o.name}</b><small>${planeLabel(o)}</small></span>${icon(o.id === f.id ? 'check' : 'right', 18)}</button>`,
          )
          .join('')}
      </section>
      <div class="display-case">
        <div class="instrument-lines"></div>
        <div class="model-name"><span class="eyebrow">${tr(types[f.kind])}　 /　${tr(f.role)}</span><h2>${f.name}</h2></div>
        <canvas id="studio" aria-label="${tr('拖动旋转，滚轮缩放')}"></canvas>
        ${img(f.id, 'fallback studio-preview')}
        <div class="rotate-note">${icon('orbit', 16)} ${tr('拖动旋转 · 滚轮缩放')}</div>
        <div class="specs">
          <div><span>${tr('起飞重量')}</span><strong>${Math.round(f.mass * 1000)} <small>g</small></strong></div>
          <div><span>${tr(spanLabel(f).split(' ')[0])}</span><strong>${Math.round(f.span * 1000)} <small>mm</small></strong></div>
          <div><span>${tr('静推重比')}</span><strong>${(f.thrust / (f.mass * 9.80665)).toFixed(1)} <small>∶ 1</small></strong></div>
          <div><span>${f.kind === 'wing' ? tr('失速估算') : tr('最高转速')}</span><strong>${f.kind === 'wing' ? wingspeed(f).toFixed(1) : f.maxRPM} <small>${f.kind === 'wing' ? 'm/s' : 'rpm'}</small></strong></div>
        </div>
      </div>
    </div>
    <div class="bottom-action"><p>${tr(f.notes)}</p><button class="secondary hangar-lab" data-do="dynamics">${icon('activity', 18)} ${tr('动力学试验台')}</button><button class="primary" data-do="select">${tr('选用')} ${tr(f.title)} ${icon('check', 19)}</button></div>
  </section>`
}
export function maps(p: Locale) {
  return `<section class="subpage map-browser">
    ${title('FLIGHT SITES / ' + String(places.length).padStart(2, '0'), tr('选择飞行场地'))}
    <div class="map-grid">${places
      .map(
        (place) => `<button class="map-card" data-map="${place.id}" aria-pressed="${place.id === p.id}">
      ${img(place.id)}<span class="map-flag">${place.indoor ? tr('室内') : place.dem ? tr('3DEP 实测地形') : place.night ? tr('夜间') : tr('室外')}</span>
      <span class="map-caption"><b>${tr(place.name)}</b><small>${subtitle(place)}</small></span>
      ${place.id === p.id ? `<i>${icon('check', 19)}</i>` : ''}
    </button>`,
      )
      .join('')}</div>
    <div class="bottom-action"><p>${tr(p.notes)} ${p.indoor ? tr('室内可选 MICA 3、OmniNxt 和 VOLT 5。') : ''}</p><button class="primary" data-do="select">${tr('选择场地')} ${icon('check', 19)}</button></div>
  </section>`
}
export function settings(f: Frame, p: Locale, inGame = false, online?: { weather: Weather; role: RoomRole }) {
  const quality = { low: tr('性能'), medium: tr('均衡'), high: tr('极高') }
  return `<div class="settings">
    <h3>${tr('语言')}</h3>
    ${choices('language', language, { auto: tr('跟随系统'), zh: '简体中文', en: 'English' })}
    ${online ? roomForecast(p, online.weather, online.role) : p.indoor ? `<p class="muted">${tr('室内场地无风')}</p>` : `<button class="secondary wide tuning-link" data-do="weather">${icon('wind', 18)}${tr('风场与滑翔')} · ${prefs.wind.toFixed(1)} m/s ${icon('right', 16)}</button>`}
    <h3>${tr('视角与操纵')}</h3>
    ${choices('camera', prefs.camera, views)}
    <button class="secondary wide tuning-link vr-settings-link" data-do="vr">${icon('vr', 18)} ${tr('VR 飞行')}</button>
    <h3>${tr('速度矢量标')}</h3>
    ${choices('vector', prefs.vector, { ground: '地面航迹', air: '相对空气', off: '隐藏标记' })}
    <h3>${tr('飞行模式')}</h3>
    ${choices<string>('flight', flightMode(prefs, f), f.kind === 'quad' ? { angle: tr('自稳'), horizon: 'Horizon', acro: 'Acro' } : { angle: tr('自稳'), acro: tr('手动') })}
    <button class="secondary wide tuning-link" data-do="tune">${icon('activity', 17)} ${tr('摇杆与角速度')}</button>
    ${f.kind === 'heli' ? `<button class="secondary wide tuning-link" data-do="pitchCurve">${icon('activity', 17)} ${tr('螺距曲线')}</button>` : ''}
    ${!inGame && prefs.mode === 'free' ? toggle('air', tr('直接在空中开始'), prefs.air, tr('关闭时从地面一键启动或手动通电')) : ''}
    <h3>${tr('FPV 镜头')}</h3>
    ${choices('sensor', prefs.sensor, { clean: '清晰', digital: '数字高清', analog: '模拟图传' })}
    ${f.id === 'aura3s' ? '' : f.id === 'omninxt' && prefs.rig ? '<p class="muted">' + tr('四角镜头采用 135° 鱼眼裁切。切回虚拟前视可自调镜头。') + '</p>' : slider('fisheye', tr('鱼眼强度'), prefs.fisheye, 0, 100, '%')}
    ${prefs.quality !== 'low' || !inGame ? slider('shutter', tr('FPV 快门角 · 均衡 / 极高'), prefs.shutter, 0, 100, '%', 1, shutterReadout(prefs.shutter)) : ''}
    ${f.id === 'aura3s' ? slider('gimbalFov', tr('云台广角水平视场'), prefs.gimbalFov, 55, 105, '°') : f.id === 'omninxt' && prefs.rig ? '' : slider('fov', tr('FPV 水平视场角'), prefs.fov, 70, 135, '°')}
    ${slider('tilt', tr('FPV 相机上仰角'), prefs.tilt ?? f.tilt, f.id === 'aura3s' ? -90 : -12, f.id === 'aura3s' ? 45 : 55, '°')}
    ${
      !inGame
        ? `<h3>${tr('画面与环境')}</h3>
      ${choices('quality', prefs.quality, quality)}
      ${toggle('ghost', tr('个人最佳影子'), prefs.ghost, tr('穿门计时中显示同场地、同机型的最佳航迹'))}`
        : ''
    }
    ${!inGame || prefs.quality !== 'low' ? toggle('temporal', tr('时域抗锯齿'), prefs.temporal, tr('均衡与极高画质下，结合多帧画面减轻远处细线、树叶和屋顶的闪烁。')) : ''}
    <h3>${tr('超分辨率')} · AMD FSR 1</h3>
      ${choices('upscale', prefs.upscale, { native: '原生', fsr77: '77%', fsr67: '67%', fsr50: '50%' })}
      <p class="muted graphics-hint">${tr('百分比是内部渲染边长。77% 偏重细节，50% 偏重帧率。仪表始终按输出分辨率绘制。')}</p>
    <h3>${tr('光影与后期')}</h3>
    ${slider('exposure', tr('曝光补偿'), prefs.exposure, -1.5, 1.5, ' EV', 0.1)}
    ${prefs.quality === 'low' && inGame ? '' : slider('glow', tr('高光辉光'), prefs.glow, 0, 100, '%')}
    ${p.indoor ? '' : slider('flare', tr('太阳眩光'), prefs.flare, 0, 100, '%')}
    ${toggle('fps', tr('显示帧率'), prefs.fps, tr('宽屏显示最近 120 帧的间隔、P95、内部分辨率和设备支持的 GPU 计时'))}
    <h3>${tr('声音')}</h3>
    ${slider('volume', tr('主音量'), prefs.volume, 0, 100, '%')}
    ${slider('engineVolume', tr('动力与风声'), prefs.engineVolume, 0, 100, '%')}
    ${toggle('music', tr('背景音乐'), prefs.music, tr('飞行时降低配乐音量，保留动力和告警声'))}
    <label class="track-select">${tr('配乐选择')}<select id="soundtrack">${Object.entries({
      auto: tr('跟随场景'),
      ...cues,
    })
      .map(([key, name]) => `<option value="${key}" ${prefs.track === key ? 'selected' : ''}>${name}</option>`)
      .join('')}</select></label>
    ${slider('musicVolume', tr('音乐音量'), prefs.musicVolume, 0, 100, '%')}
  </div>`
}
export function manual(input: Inputs) {
  const k = (id: keyof typeof input.keymap) => keyText(input.keymap[id])

  const key = (comb: string, info: string) =>
    `<div>${comb
      .split(' ')
      .map((k) => `<kbd>${k}</kbd>`)
      .join(' ')}<span>${info}</span></div>`
  return `<div class="manual">
  <h3>${tr('首次起飞')}</h3>
  <p><kbd>${k('start')}</kbd> ${tr('一键启动')} · <kbd>${k('power')}</kbd> ${tr('手动通电')} · <kbd>${k('arm')}</kbd> ${tr('解锁 / 上锁')} · <kbd>${k('disarm')}</kbd> ${tr('立即上锁')}</p>
  <p>${tr('油门到底即可一键启动。手动通电保留完整的冷启动。自稳多旋翼松杆悬停，手动模式松杆保持油门。')}</p>
  <p>${tr('直升机空中上锁后仍可控总距。自稳时中杆下滑，近地提总距收尾，空中再次解锁可恢复动力。')}</p>
  <p><kbd>${k('angle')}</kbd> ${tr('自稳')} · <kbd>${k('horizon')}</kbd> Horizon · <kbd>${k('acro')}</kbd> Acro · <kbd>${k('assist')}</kbd> ${tr('自稳 / 手动')}</p>
  <p>${tr('Horizon 中杆回平，大杆可翻滚。Acro 松杆保持姿态，需反向打杆改平。两者都手动控制油门。')}</p>
  <h3>${tr('风场与滑翔')}</h3>
  <p>${tr('联机时，房主可在建房、候场或对局菜单中修改房间风场。其他飞手可查看风场，自行切换气流显示。')}</p>
  <p>${tr('从大厅打开风场，选择“积云热气流”或“山脊滑翔”，点“配置滑翔练习”。收油滑翔，橙色表示上升，蓝色表示下沉。')}</p>
  <p><kbd>${k('airflow')}</kbd> ${tr('切换气流箭头和升沉地图。TE 显示总能量升降率，气流显示空气的垂直速度。上升提示音越快，净爬升越强。')}</p>
  <h3>${tr('专用操纵')}</h3>
  <p><kbd>${k('transition')}</kbd> ${tr('ZMO 离地 2.1 m 后可切入固定翼，切回垂起要留出减速距离。')}</p>
  <p><kbd>${k('sensor')}</kbd> ${tr('切换 AURA 的 1× / 3× 镜头或 OmniNxt 的四角鱼眼。')} <kbd>${k('gimbalDown')}</kbd> <kbd>${k('gimbalUp')}</kbd> ${tr('调整云台俯仰。')}</p>
  <p><kbd>${k('acro')}</kbd> ${tr('直升机手动模式按螺距曲线输出总距，可在飞行设置中编辑五个点。')}</p>
  <h3>${tr('飞行仪表')}</h3>
  <p>${tr('带短翼的青圈是速度矢量标。GS 指地面航迹，AS 指相对空气的速度方向。超出视野时显示边缘指引，倒飞向后时显示后向提示。白色准星是镜头中心或射击瞄点。')}</p>
  <h3>${tr('键盘')}</h3><div class="key-list">
    ${keyActions.map((a) => key(k(a), tr(keyLabels[a]))).join('')}
    ${key('Esc', tr('暂停 / 菜单'))}
  </div>
  <h3>${tr('手柄与触屏')}</h3>
  <p>${tr('连接 USB 或蓝牙遥控器，选择设备并标定。打开“按键与开关”，先记录 DISARM，拨到另一端记录 ARM。保存后在低油门从 DISARM 拨到 ARM。')}</p>
  <p>${tr('穿门时，黄绿色是当前门，青色是下一门。打靶和对战沿机头方向发射，准星会根据相机上仰角偏移。线上菜单不会暂停其他人的对局。')}</p>
  </div>`
}
export function online(mode: Mode, f: Frame, p: Locale, code: string) {
  const rules = ROUND_RULES[mode]
  return `<section class="subpage multiplayer">
   ${title('MULTIPLAYER', tr('联机对战'), 'home')}
   <div class="network-grid">
    <section class="host-form">
     ${choices('online', mode, { race: tr('联网竞速'), battle: tr('空中对战') })}
     <h2>${icon(modes[mode].icon, 32)}${tr(modes[mode].title)}</h2>
     <p>${mode === 'race' ? tr('顺向穿越全部赛门，率先完成 ') + rules.target + tr(' 圈获胜。') : tr('击中对手 4 次得 1 分，率先拿到 ') + rules.target + tr(' 分获胜。')} ${rules.seconds / 60} ${tr('分钟限时，2–')}${MAX_PLAYERS} ${tr('人。')}</p>
     <div class="host-setup">${setupCards(f, p, true)}</div>
     ${roomForecast(p, hostingWeather(p), 'create')}
     <button data-do="create" class="primary">${icon('plus')} ${tr('创建房间')}</button>
    </section>
    <section class="join-form">
     <label>${tr('飞手昵称')}<input maxlength="16" autocomplete="off" id="alias" value="${esc(prefs.alias)}" placeholder="${tr('输入昵称')}"></label>
     <div class="join-rule"></div><h3>${icon('users')} ${tr('已有房间码')}</h3>
     <label>${tr('房间码')}<input maxlength="6" autocomplete="off" id="code" value="${esc(code)}" placeholder="${tr('6 位房间码')}" autocapitalize="characters"></label>
     <button data-do="join" class="secondary">${tr('加入房间')} ${icon('arrow')}</button>
     <small>${import.meta.env.MODE === 'pages' ? tr('官网房间由房主浏览器运行，房主退出即结束。创建或加入时使用 PeerJS Cloud 和 STUN/TURN，直连时飞手可能看到彼此的 IP 地址。') : tr('同一房间使用相同机型和场地，飞手昵称仅在对局中展示。')}</small>
    </section>
   </div>
  </section>`
}
export const colours = ['#d7ff37', '#ff744e', '#45dfff', '#fb71cd', '#fbb42b', '#a798ff', '#43ff99', '#fbfaff']
export function standings(room: RoomState, me: string) {
  return room.players
    .map(
      (p, i) => `<div class="standing ${me === p.id ? 'me' : ''}"><span>${(i + 1).toString().padStart(2, '0')}</span>
    <b>${esc(p.alias)} ${me === p.id ? tr('· 你') : ''}</b><small>${p.ready === false ? tr('加载中') : room.host === p.id ? tr('房主') : ''}</small>
    <span>${room.mode === 'race' ? (p.finish !== null ? fmtTime(p.finish) : p.laps + tr(' 圈 · ') + p.next + tr(' 门')) : p.score + tr(' 分 · ') + p.deaths + tr(' 次坠机')}</span></div>`,
    )
    .join('')
}
export function waiting(room: RoomState, id: string, ready: boolean) {
  const canStart = ready && room.players.every((p) => p.ready !== false)
  const host = room.host === id
  const f = fleet.find((x) => x.id === room.airframe)!,
    p = places.find((x) => x.id === room.map)!
  const winner = room.players.find((x) => x.id === room.winner)
  const result = room.phase === 'result'
  return `<div class="waiting">
  <div class="room-top"><div><span class="eyebrow">${result ? tr('本局结束') : tr('房间码')}</span><h2>${result ? (winner ? esc(winner.alias) + tr(' 获胜') : tr('平局')) : room.code}</h2></div>
    ${result ? '' : button('copy', 'copy', tr('复制房间码'))}</div>
  <p>${tr(modes[room.mode].title)}　·　${tr(p.name)}　·　${f.name}</p>
  ${import.meta.env.MODE === 'pages' && host ? `<p>${tr('你是房主。请保持此页面打开并留在前台。')}</p>` : ''}
  ${roomForecast(p, room.weather, host ? 'host' : 'guest', ready)}
  <div class="roster">${standings(room, id)}</div>
  <p>${room.players.length} / ${MAX_PLAYERS} ${tr('人')}　${room.players.length < 2 ? tr('等待另一位飞手加入') : !canStart ? tr('等待其他飞手加载场景') : host ? tr('可以开始比赛') : tr('等待房主开始')}</p>
  <div class="dialog-actions"><button class="secondary" data-do="leave">${tr('退出房间')}</button>
    ${host ? `<button class="primary" data-do="match" ${room.players.length < 2 || !canStart ? 'disabled' : ''}>${canStart ? (result ? tr('再来一局') : tr('开始比赛')) : tr('加载场景…')}</button>` : ''}</div>
  </div>`
}
