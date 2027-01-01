import { forecasts, sameWeather, siteWeather } from './world/weather'
import { hostingWeather, roomForecast, windSummary, type RoomRole } from './ui/room-weather'
import type { WeatherPanel, WindSetup } from './ui/weather'
import {
  detectHeadset,
  headsetPanel,
  flightReport,
  options as headsetOptions,
  setHeadset,
  unavailable,
  headsetReady,
} from './ui/headset'
import { configuredFrame } from './sim/airframe-tuning'
import { shutterReadout } from './view/exposure'
import { Music, cues, soundtrack } from './view/music'
import { keyFor, keyText } from './sim/keys'
import { tr, language, setLanguage, preferredLanguage, languageKey, type Language } from './ui/i18n'
import { GpuError, AssetError } from './ui/errors'
import './ui/ui.css'
import './ui/flight.css'
import './ui/flight-report.css'
import { downloadPerformance, performanceReport } from './ui/flight-report'
import './ui/pilot.css'
import { ArenaClient, type Mode, type RoomState } from './net/client'
import { fleet, frameById, supported, type Frame } from './sim/fleet'
import { deviceKey, Inputs, pads, type Action, type Device } from './sim/input'
import { fmtTime, modes, saved } from './sim/mission'
import { $, button, esc, fullscreen, icon, logo, notify, prefs, savePrefs } from './ui/common'
import { ControlsPanel } from './ui/controls'
import { hangar, header, home, manual, maps, online, settings, waiting, type Page } from './ui/lobby'
import type { Game, Menu } from './view/game'
import type { Studio } from './view/studio'
import { loadTerrain } from './world/load'
import { placeById, places, type Locale } from './world/terrain'

setLanguage(language, false)
const app = $('#app')
const input = new Inputs()
const net = new ArenaClient(undefined, true)
const dialog = document.createElement('dialog')
dialog.setAttribute('aria-labelledby', 'dialog-title')
document.body.append(dialog)
let page: Page = 'home',
  back: Page = 'home'
let f = frameById(prefs.frame) ?? fleet[0]
let p = placeById(prefs.place) ?? places[0]
let current: Frame = f,
  place: Locale = p
let mode: Mode = 'race',
  code = ''
let game: Game | undefined, studio: Studio | undefined, controlsPanel: ControlsPanel | undefined
let pending = false,
  epoch = 0,
  audio: AudioContext | undefined
let score: Music | undefined
let modal = '',
  lastRound = -1,
  roomKey = ''
let weatherPanel: WeatherPanel | undefined
let weatherSource = ''
let roomOwner = ''
let performanceData: ReturnType<typeof performanceReport>
let preferredDevice = saved<Device>('device', input.device)
let preferredPad = saved<string>('preferredPad', '')
if (preferredDevice !== 'gamepad') input.device = preferredDevice
if (!supported(f, p.indoor)) p = places[0]

function clearWeather() {
  weatherPanel?.dispose()
  weatherPanel = undefined
}
function modalBox(kind: string, name: string, body: string, close = true) {
  clearWeather()
  performanceData = undefined
  controlsPanel = undefined
  modal = kind
  dialog.dataset.kind = kind
  dialog.innerHTML = `<div class="dialog-header"><h2 id="dialog-title">${name}</h2>${close ? button('x', 'close', tr('关闭')) : ''}</div><div class="dialog-content">${body}</div>`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
  syncScore()
}
function dismiss() {
  clearWeather()
  performanceData = undefined
  modal = ''
  controlsPanel = undefined
  dialog.close()
  syncScore()
}
function missingRadio() {
  if (!game || input.device !== 'gamepad' || input.gp) return false
  openControls()
  notify(tr('控制器已断开，请重新连接或换用键盘'))
  return true
}
function closeModal() {
  if (modal === 'weather' && weatherSource === 'room' && net.state) {
    weatherSource = ''
    roomKey = ''
    roomView(net.state)
    return
  }
  if (modal === 'weather' && weatherSource === 'settings') {
    openSettings()
    return
  }
  if (modal === 'room' || modal === 'loading') return
  if (['result', 'crash', 'timeout'].includes(modal)) {
    action('retry')
    return
  }
  if (game) {
    if (modal !== 'pause' && modal !== 'lost') {
      game.pause('pause')
      return
    }
    if (missingRadio()) return
    game.resume()
  } else if (page === 'home') render()
  dismiss()
}
dialog.addEventListener('cancel', (e) => {
  e.preventDefault()
  closeModal()
})
dialog.addEventListener('click', (e) => {
  if (e.target !== dialog) return
  const r = dialog.getBoundingClientRect()
  if (e.clientX < r.x || e.clientX > r.right || e.clientY < r.y || e.clientY > r.bottom) closeModal()
})
function remember() {
  prefs.frame = f.id
  prefs.place = p.id
  savePrefs()
}
function changePlane(a: Frame) {
  if (f.id !== a.id) {
    prefs.tilt = null
    prefs.rig = 0
  }
  f = a
  if (!supported(f, p.indoor)) {
    p = places[0]
    notify(tr('当前机型需要室外场地，已切换至云溪航校'))
  }
  remember()
}
function changeMap(a: Locale) {
  p = a
  if (!supported(f, p.indoor)) {
    f = fleet[1]
    prefs.tilt = null
    prefs.rig = 0
    notify(tr('已为室内场地选用 MICA 3'))
  }
  remember()
}
function disposeStudio() {
  studio?.dispose()
  studio = undefined
}
async function setupStudio(id: number) {
  const canvas = $<HTMLCanvasElement>('#studio')
  try {
    const [{ Studio }, { requestGpu }] = await Promise.all([import('./view/studio'), import('./view/gpu')])
    if (id !== epoch || page !== 'fleet') return
    const device = await requestGpu()
    if (id !== epoch) {
      device.destroy()
      return
    }
    const view = (studio = new Studio(canvas, device))
    view.renderer.onDeviceLost = () => {
      if (id !== epoch || studio !== view) return
      disposeStudio()
      canvas.remove()
      notify(tr('显卡连接已断开，请返回大厅重试。'))
    }
    await Promise.all([view.prepare(), view.select(current)])
    if (id === epoch && studio === view) view.start()
  } catch {
    if (id === epoch) {
      disposeStudio()
      canvas.remove()
    }
  }
}
let lab: { close: () => void } | undefined
let loadingLab = false

async function openLab() {
  if (lab || loadingLab || pending || game?.net) return
  loadingLab = true
  const launchId = epoch
  const initial = game ? frameById(game.site.frame.id)! : page === 'fleet' ? current : f
  const from = modal
  try {
    const { mountDynamics } = await import('./ui/dynamics/index')
    if (launchId !== epoch || pending || modal !== from || game?.net) return
    if (!game) {
      ++epoch
      disposeStudio()
    }
    dismiss()
    const panel = document.createElement('div')
    panel.id = 'dynamics'
    document.body.append(panel)
    let dispose = () => {}
    const close = () => {
      lab = undefined
      dispose()
      panel.remove()
      app.inert = false
      document.title = title
    }
    const backTo = () => {
      close()
      if (game) showMenu(from as Menu)
      else render()
    }
    const fly = (original: Frame) => {
      close()
      if (game) leave()
      changePlane(original)
      navigate('home')
      void start('go', true)
    }
    const title = document.title
    document.title = tr('动力学试验台') + ' · SoarFPV'
    app.inert = true
    lab = { close }
    try {
      dispose = mountDynamics(panel, initial, backTo, fly)
    } catch (e) {
      backTo()
      throw e
    }
  } catch (err) {
    console.error(err)
    notify(tr('载入失败'))
  } finally {
    loadingLab = false
  }
}
function render() {
  if (lab) return
  const id = ++epoch
  disposeStudio()
  app.innerHTML =
    header(page, input) +
    (page === 'home'
      ? home(f, p, input)
      : page === 'fleet'
        ? hangar(current)
        : page === 'maps'
          ? maps(place)
          : online(mode, f, p, code))
  syncScore()
  if (page === 'fleet') void setupStudio(id)
}
function navigate(dest: Page) {
  if (dest === 'fleet' || dest === 'maps') {
    if (page === 'home' || page === 'online') back = page
    current = f
    place = p
  }
  page = dest
  render()
  app.scrollTop = 0
}
function roomWeather() {
  if (net.state)
    return { role: (net.state.host === net.id ? 'host' : 'guest') as RoomRole, weather: net.state.weather }
  if (!game && page === 'online') return { role: 'create' as const, weather: hostingWeather(p) }
}
async function openWeather(requested?: Locale, draft?: WindSetup) {
  const scoped = roomWeather()
  const loc = game?.site.place ?? requested ?? p
  if (loc.indoor && (game || scoped)) return
  if (modal !== 'weather') weatherSource = modal
  modalBox('weather', tr(scoped ? '房间风场' : '风场与滑翔'), `<p>${tr('读取地形高程')}</p>`)
  const host = $('.dialog-content', dialog)
  try {
    const { WeatherPanel } = await import('./ui/weather')
    if (modal !== 'weather' || !host.isConnected) return
    const selected = loc.indoor ? placeById('meadow')! : loc
    // A loading peer can receive a new host or forecast while the panel
    // chunk downloads. Initialise from the most recent complete snapshot.
    const scope = roomWeather()
    weatherPanel = new WeatherPanel(
      host,
      selected,
      game?.site.frame ?? f,
      net.state?.elapsed ?? game?.ship.time ?? 0,
      game?.ship.pos.clone(),
      input.hint('airflow'),
      (data, glide) => {
        if (scope) {
          prefs.airflow = data.airflow
          prefs.vario = data.vario
          if (prefs.airflow) prefs.hud = true
          if (scope.role === 'create' || (scope.role === 'host' && net.state?.host === net.id)) {
            const weather = siteWeather(selected, data)
            if (scope.role === 'create' || !net.state || !sameWeather(weather, net.state.weather)) {
              prefs.roomWeather = weather
              if (scope.role === 'host') net.setWeather(weather)
            }
          }
          savePrefs()
          if (!game) render()
          closeModal()
          return
        }
        Object.assign(prefs, data)
        if (data.airflow) prefs.hud = true
        if (glide && !game) {
          prefs.mode = 'free'
          prefs.air = true
          prefs.assist = true
          prefs.horizon = false
          p = placeById('meadow')!
          changePlane(frameById('cirrus')!)
          dismiss()
          render()
          notify(tr('已配置卷云、子午线飞行营地和空中起飞。进入飞行后收油滑翔。'), 5)
          return
        }
        if (!game && p !== selected) changeMap(selected)
        game?.site.air.configure(data)
        game?.ship.resetAirData()
        game?.hud.resetFlow()
        savePrefs()
        if (weatherSource === 'settings') openSettings()
        else if (game) game.pause('pause')
        else {
          dismiss()
          render()
        }
      },
      (map, values) => void openWeather(map, values),
      scope ? { ...scope.weather, airflow: prefs.airflow, vario: prefs.vario } : draft,
      scope?.role,
    )
  } catch {
    if (modal === 'weather' && host.isConnected) host.textContent = tr('载入失败')
  }
}
function openSettings() {
  modalBox(
    'settings',
    tr('飞行设置'),
    settings(game?.site.frame ?? f, game?.site.place ?? p, !!game, roomWeather()) +
      `<button class="primary wide" data-do="apply">${tr('完成')}</button>`,
  )
}
function openControls(tuning: boolean | 'collective' = false) {
  modalBox('controls', tr('控制器与标定'), '')
  controlsPanel = new ControlsPanel($('.dialog-content', dialog), input, game?.site.frame ?? f, tuning, () => {
    preferredDevice = input.device
    preferredPad = input.code
    if (game) {
      game.refreshTouch()
      game.pause('pause')
    } else {
      dismiss()
      render()
    }
  })
}
function showMenu(menu: Menu) {
  const g = game
  if (!g) return
  if (menu === 'headset') {
    modalBox('headset', tr('VR 飞行'), headsetReady() ? headsetPanel(input) : unavailable())
    const enter = dialog.querySelector<HTMLButtonElement>('[data-do=immerse]')
    if (enter) {
      const caption = Array.from(enter.childNodes)
      enter.disabled = true
      enter.textContent = tr('准备双眼画面…')
      void g.prepareHeadset().then(() => {
        if (!enter.isConnected || game !== g || g.disposed) return
        enter.replaceChildren(...caption)
        enter.disabled = false
      })
    }
    return
  }
  if (menu === 'controls') {
    openControls()
    return
  }
  if (menu === 'help') {
    modalBox('help', tr('操作指南'), manual(input))
    return
  }
  if (menu === 'settings') {
    openSettings()
    return
  }
  const failed = menu === 'crash' || menu === 'timeout',
    result = g.mission?.finished
  const report = performanceReport(g, prefs.fps)
  const heading = failed
    ? menu === 'crash'
      ? tr(g.ship.fault)
      : tr('超出时间')
    : result
      ? tr('挑战完成')
      : menu === 'lost'
        ? tr('控制器已断开')
        : g.net
          ? tr('对局进行中')
          : tr('飞行暂停')
  const summary = result
    ? `<div class="result-score"><b>${fmtTime(result.time)}</b>${icon('star', 24).repeat(result.stars)}</div>
    <p>${result.best ? tr('个人最佳 · ') : ''}${result.slots} ${tr('个目标全部完成')}</p>`
    : `<p>${g.site.frame.name} · ${tr(g.site.place.name)} · ${tr(modes[g.net?.state?.mode ?? g.mode].title)}</p>
     <p>${g.net ? tr('联机不会暂停，菜单打开时使用中立杆量。') : tr('留空 ') + fmtTime(g.ship.airTime) + tr('　航程 ') + Math.round(g.ship.distance) + ' m'}</p>`
  modalBox(
    menu,
    heading,
    `<div class="flight-menu">${summary}${flightReport(g.xrStats)}
    ${
      !failed && !result
        ? `<button data-do="resume" class="primary wide">${icon('play', 18)} ${tr('继续飞行')}</button>
    <div class="menu-line"><button data-do="controls" class="secondary">${icon('gamepad', 17)} ${tr('控制器')}</button><button data-do="options" class="secondary">${icon('settings', 17)} ${tr('飞行设置')}</button></div>
    ${g.site.indoor ? '' : g.net?.state ? roomForecast(g.site.place, g.net.state.weather, g.net.id === g.net.state.host ? 'host' : 'guest') : `<button data-do="weather" class="secondary">${icon('wind', 18)} ${tr('风场与滑翔')} <kbd>${esc(g.controls.hint('airflow'))}</kbd></button>`}
    <button data-do="vr" class="secondary xr-only">${icon('vr', 18)} ${tr('VR 飞行')}</button>
    <button data-do="help" class="secondary">${icon('help', 18)} ${tr('操作指南')}</button>`
        : ''
    }
    ${g.net ? '' : `<button data-do="dynamics" class="secondary">${icon('activity', 18)} ${tr('动力学试验台')}</button>`}
    <button data-do="retry" class="${failed || result ? 'primary' : 'secondary'}">${icon('restart', 18)} ${g.net ? tr('复位') : result ? tr('再飞一次') : tr('重新开始')} <kbd>${keyText(input.keymap.reset)}</kbd></button>
    <button data-do="leave" class="secondary">${icon('exit', 18)} ${g.net ? tr('退出房间') : tr('返回大厅')}</button>
    ${report ? `<button type="button" class="flight-report-link" data-do="export-performance" title="${tr('仅下载到本机。')}">${icon('down', 15)} ${tr('导出性能报告')} <span aria-hidden="true">JSON</span></button>` : ''}
  </div>`,
  )
  performanceData = report
}
function leave() {
  lab?.close()
  const multiplayer = !!game?.net || !!net.state || page === 'online'
  epoch++
  pending = false
  roomKey = ''
  roomOwner = ''
  lastRound = -1
  net.leave()
  game?.dispose()
  game = undefined
  dismiss()
  navigate(multiplayer ? 'online' : 'home')
}
function roomView(room: RoomState) {
  const waitingForPilots = room.phase === 'lobby' || room.phase === 'result'
  const host = net.id === room.host
  const ownerChanged = !!roomOwner && roomOwner !== room.host
  roomOwner = room.host
  const changed = game?.net && !sameWeather(game.site.air.weather, room.weather)
  if (changed && game) {
    game.site.air.configure(room.weather)
    game.ship.resetAirData()
    game.hud.resetFlow()
  }
  if (modal === 'weather' && (weatherSource === 'room') === waitingForPilots) {
    // Loading, joining or leaving must not destroy a host's draft.
    if (weatherPanel && weatherPanel.role !== (host ? 'host' : 'guest')) void openWeather()
    else weatherPanel?.syncRoom(room.weather, room.elapsed, game?.ship.pos)
    if (ownerChanged && host) notify(tr('你已成为房主'))
    return
  }
  if (!waitingForPilots && game?.ready && (changed || ownerChanged)) {
    if (modal === 'pause') showMenu('pause')
    else if (modal === 'settings') openSettings()
    if (ownerChanged && host) notify(tr('你已成为房主'))
    else if (changed) notify(tr(host ? '房间风场已更新' : '房主已更新风场') + ' · ' + windSummary(room.weather))
  }
  if (waitingForPilots) {
    if (game?.immersive) game.endHeadset()
    const key =
      room.phase +
      room.host +
      JSON.stringify(room.weather) +
      room.players.map((x) => x.id + x.score + x.next + x.ready).join('|') +
      String(game?.ready)
    if (roomKey !== key || modal !== 'room') {
      roomKey = key
      if (game) {
        game.controls.enabled = false
        game.audio?.volume(0)
      }
      modalBox(
        'room',
        room.phase === 'lobby' ? tr('等待飞手') : tr('比赛结果'),
        waiting(room, net.id, !!game?.ready),
        false,
      )
    }
  } else if (game?.ready) {
    if (modal === 'room' || modal === 'loading' || (modal === 'weather' && weatherSource === 'room')) dismiss()
    if (room.round !== lastRound) {
      lastRound = room.round
      game.reset()
      game.resume()
    }
  }
}
net.onState = roomView
net.onError = (msg) => {
  if (!pending) notify(tr(msg))
}
net.onClose = () => {
  leave()
  notify(tr('对局连接已断开，请重新加入房间'))
}
function currentSong() {
  if (!prefs.music || prefs.muted || prefs.musicVolume <= 0 || prefs.volume <= 0 || audio?.state !== 'running')
    return
  return score?.playing
}
function scoreBadge() {
  const badge = $('[data-do=music]')
  if (!badge) return
  const playing = currentSong()
  const text = score?.error ? tr('重新载入音乐') : playing ? cues[playing] : tr('播放音乐')
  badge.setAttribute('aria-pressed', String(!!playing))
  badge.title = playing ? tr('关闭音乐') : text
  badge.setAttribute('aria-label', badge.title)
  $('#score-title', badge).textContent = text
}
function syncScore() {
  const cue = soundtrack(game ? (game.net?.state?.mode ?? game.mode) : undefined, prefs.track)
  const volume = prefs.muted || !prefs.music || document.hidden ? 0 : (prefs.volume * prefs.musicVolume) / 10000
  const ratio = !game ? 1.25 : modal ? 0.36 : game.aiming ? 0.47 : 0.57
  if (audio?.state === 'running' && !score && volume > 0) score = new Music(audio, scoreBadge)
  score?.update(cue, volume * ratio)
  scoreBadge()
}
function getAudio() {
  try {
    if (!audio) {
      audio = new AudioContext({ latencyHint: 'interactive' })
      audio.addEventListener('statechange', syncScore)
    }
    if (audio.state === 'suspended') void audio.resume().catch(() => {})
    syncScore()
  } catch {
    /* Visual flight is still available without Web Audio. */
  }
  return audio
}
async function start(action: 'go' | 'create' | 'join', testFlight = false, headset = false) {
  if (pending || game) return
  if (input.device === 'gamepad' && !input.gp) {
    openControls()
    notify(tr('控制器已断开，请重新连接或换用键盘'))
    return
  }
  const multi = action !== 'go'
  if (multi) {
    if (!prefs.alias.trim()) {
      $('#alias').focus()
      notify(tr('请填写飞手昵称'))
      return
    }
    if (action === 'join' && code.trim().length !== 6) {
      $('#code').focus()
      notify(tr('请输入 6 位房间码'))
      return
    }
    savePrefs()
  }
  const id = ++epoch
  pending = true
  const ctx = getAudio()
  let device: GPUDevice | undefined
  const progress = (message: string, done?: number, total?: number) => {
    if (id !== epoch || modal !== 'loading') return
    const label = $('#load-label', dialog)
    const bar = $<HTMLProgressElement>('#load-progress', dialog)
    label.textContent = message
    bar.setAttribute('aria-label', message)
    if (done !== undefined && total) {
      bar.max = total
      bar.value = done
      $('#load-units', dialog).textContent = done + ' / ' + total
    } else {
      bar.removeAttribute('value')
      $('#load-units', dialog).textContent = ''
    }
  }
  try {
    modalBox(
      'loading',
      multi ? tr('正在连接房间') : tr('正在准备飞行'),
      `<div class="load-state">${logo}<p>${multi ? tr('同步场地、机型和飞手信息…') : tr('正在加载 ') + tr(p.name) + ' · ' + f.name}</p></div><div class="load-label"><span id="load-label"></span><span id="load-units"></span></div>
    <progress id="load-progress"></progress><button class="secondary wide" data-do="leave">${tr('取消')}</button>`,
      false,
    )
    progress(tr('连接 WebGPU 设备'))
    // Keep the baked obstacle geometry out of the lobby. The weather
    // preview and the flight share this module once either needs a site.
    const [{ requestGpu }, { Game }, { Site }] = await Promise.all([
      import('./view/gpu'),
      import('./view/game'),
      import('./world/site'),
    ])
    if (id !== epoch) return
    device = await requestGpu()
    if (id !== epoch) return
    let frame = f,
      loc = p
    if (multi) {
      progress(tr('正在连接房间'))
      const dial = import.meta.env.MODE === 'pages' ? (await import('./net/direct')).openDirect : undefined
      if (id !== epoch) return
      const room =
        action === 'create'
          ? await net.create(
              { alias: prefs.alias.trim(), map: p.id, airframe: f.id, mode, weather: hostingWeather(p) },
              dial,
            )
          : await net.join(code.trim(), prefs.alias.trim(), dial)
      if (id !== epoch) return
      frame = frameById(room.airframe)!
      loc = placeById(room.map)!
      mode = room.mode
    }
    progress(loc.dem ? tr('读取地形高程') : tr('准备飞行场地'))
    await loadTerrain(loc)
    if (id !== epoch) return
    const site = new Site(loc, multi ? frame : configuredFrame(frame))
    site.air.configure(multi ? net.state!.weather : prefs)
    const g = (game = new Game(device, site, input, testFlight ? 'free' : prefs.mode, multi ? net : undefined, ctx))
    device = undefined
    g.onMenu = showMenu
    g.onVolume = syncScore
    syncScore()
    g.onDeviceLost = () => {
      if (id !== epoch || game !== g) return
      // Drop the whole session, including any server input stream. Never
      // resume into a dead device or auto-recreate an online room.
      leave()
      recovery(
        tr('WebGPU 连接已中断'),
        multi ? tr('已退出对局。请重新加入房间。') : tr('本次飞行已结束。重新载入将申请新的显卡连接。'),
        multi,
      )
    }
    await g.launch(progress, headset)
    if (id !== epoch) return
    pending = false
    if (net.state) {
      net.ready()
      roomView(net.state)
    } else {
      dismiss()
      window.focus()
      if (headset) g.pause('headset')
    }
  } catch (err) {
    if (id !== epoch) return
    const e = err instanceof Error ? err.message : tr('载入失败')
    leave()
    if (err instanceof GpuError) modalBox('support', tr('此设备暂不支持飞行'), '<p>' + esc(e) + '</p>')
    else if (err instanceof AssetError) recovery(tr('载入失败'), tr(e), multi)
    else notify(tr(e), 6)
  } finally {
    device?.destroy()
  }
}
function recovery(title: string, description: string, multiplayer: boolean) {
  const retry = multiplayer ? '' : '<button class="primary wide" data-do="go">' + tr('重新载入') + '</button>'
  modalBox('recovery', title, '<p>' + esc(description) + '</p>' + retry)
}
function action(key: string) {
  if (key === 'export-performance') {
    if (performanceData && !downloadPerformance(performanceData))
      notify(tr('此浏览器无法下载报告，请检查下载权限或更换浏览器。'))
    return
  }
  if (key === 'leave') {
    leave()
    return
  }
  if (key === 'close') {
    closeModal()
    return
  }
  if (key === 'copy') {
    if (net.state)
      void navigator.clipboard?.writeText(net.state.code).then(
        () => notify(tr('房间码已复制')),
        () => notify(tr('房间码 ') + net.state?.code),
      )
    return
  }
  if (pending) return
  if (key === 'vr') {
    if (game) game.pause('headset')
    else {
      if (modal) dismiss()
      if (!headsetReady()) modalBox('headset', tr('VR 飞行'), unavailable())
      else void start('go', false, true)
    }
    return
  }
  if (key === 'xr-retry') {
    void detectHeadset(true).then(() => {
      if (modal === 'headset') action('vr')
    })
    return
  }
  if (key === 'immerse' && game && modal === 'headset') {
    const g = game
    if (g.immersive) return
    const config = headsetOptions(input)
    if (config.source === 'pilot' && input.device === 'touch') {
      notify(tr('请选择 VR 双摇杆或连接遥控器'))
      return
    }
    if (config.source === 'pilot' && missingRadio()) return
    const launch = g.enterHeadset(config)
    dismiss()
    void launch.catch((e) => {
      if (game !== g || g.disposed) return
      g.pause('headset')
      notify(
        e instanceof DOMException && e.name === 'NotAllowedError'
          ? tr('请允许浏览器进入 VR')
          : tr('未能开启 VR，请确认头显已连接'),
        4,
      )
    })
    return
  }
  if (key === 'dynamics') {
    void openLab()
    return
  }
  if (key === 'match') {
    net.start()
    return
  }
  if (key === 'tune' || key === 'pitchCurve') {
    if (game && !modal) game.pause('pause')
    openControls(key === 'pitchCurve' ? 'collective' : true)
    return
  }
  if (key === 'controls') {
    if (game && !modal) game.pause('pause')
    openControls()
    return
  }
  if (key === 'help') {
    if (game) game.pause('help')
    else modalBox('help', tr('操作指南'), manual(input))
    return
  }
  if (key === 'weather') {
    void openWeather()
    return
  }
  if (key === 'options') {
    openSettings()
    return
  }
  if (key === 'apply') {
    savePrefs()
    if (game) {
      if (missingRadio()) return
      game.resume()
      dismiss()
    } else {
      dismiss()
      render()
    }
    return
  }
  if (key === 'full') {
    void fullscreen()
    return
  }
  if (game) {
    if (modal === 'room') return
    if (key === 'resume' || key === 'retry') {
      if (missingRadio()) return
      dismiss()
      if (key === 'retry') game.act('reset')
      game.resume()
    } else if (!modal) game.act(key as Action)
    return
  }
  if (key === 'music') {
    const enabled = !!currentSong()
    prefs.music = !enabled
    if (!enabled) {
      prefs.muted = false
      if (prefs.musicVolume === 0) prefs.musicVolume = 48
      if (prefs.volume === 0) prefs.volume = 40
      score?.retry()
      getAudio()
    }
    savePrefs()
    render()
  } else if (key === 'mute') {
    prefs.muted = !prefs.muted
    if (!prefs.muted) getAudio()
    savePrefs()
    render()
  } else if (key === 'back') navigate(back)
  else if (key === 'select') {
    if (page === 'fleet') changePlane(current)
    else changeMap(place)
    navigate(back)
  } else if (key === 'create' || key === 'join' || key === 'go') void start(key)
  else if (['home', 'fleet', 'maps', 'online'].includes(key)) navigate(key as Page)
}

document.addEventListener('click', (ev) => {
  if (lab) return
  const target = (ev.target as Element).closest<HTMLButtonElement>('button')
  if (!target || target.disabled) return
  const d = target.dataset
  if (d.do) {
    action(d.do)
    return
  }
  if (d.mode) {
    prefs.mode = d.mode as typeof prefs.mode
    savePrefs()
    render()
  }
  if (d.plane || d.choice === 'type') {
    current = d.plane ? frameById(d.plane)! : fleet.find((a) => a.kind === d.val)!
    const previous = $('#studio')
    // Keep the original canvas even while requestAdapter/requestDevice
    // is pending. A selection must not start another GPU initialization.
    if (previous) {
      $('.hangar').outerHTML = hangar(current)
      previous.removeAttribute('data-model')
      $('#studio').replaceWith(previous)
      if (studio) void studio.select(current).catch(() => notify(tr('载入失败')))
    } else render()
  }
  if (d.map) {
    place = placeById(d.map)!
    render()
  }
  if (d.choice?.startsWith('xr-') && d.val && modal === 'headset' && game) {
    const scroll = dialog.scrollTop
    setHeadset(input, d.choice.slice(3), d.val)
    showMenu('headset')
    dialog.scrollTop = scroll
    return
  }
  if (d.choice === 'online') {
    mode = d.val as Mode
    render()
  }
  if (d.choice === 'language' && d.val) {
    setLanguage(d.val as Language)
    refreshLanguage()
    return
  }
  if (d.choice === 'flight' && modal === 'settings') {
    prefs.assist = d.val === 'angle'
    prefs.horizon = d.val === 'horizon'
    target
      .closest('.choices')!
      .querySelectorAll('button')
      .forEach((b) => b.setAttribute('aria-pressed', String(b === target)))
    savePrefs()
  }
  if (
    d.choice === 'quality' ||
    d.choice === 'upscale' ||
    d.choice === 'camera' ||
    d.choice === 'sensor' ||
    d.choice === 'vector'
  ) {
    Object.assign(prefs, { [d.choice]: d.val })
    target
      .closest('.choices')!
      .querySelectorAll('button')
      .forEach((b) => b.setAttribute('aria-pressed', String(b === target)))
    savePrefs()
  }
})
document.addEventListener('input', (ev) => {
  const el = ev.target as HTMLInputElement
  const { toggle, range, suffix } = el.dataset
  if (el.id === 'alias') prefs.alias = el.value
  if (el.id === 'code') code = el.value.toUpperCase()
  if (modal !== 'settings') return
  if (el.id === 'soundtrack' && (el.value === 'auto' || Object.hasOwn(cues, el.value))) {
    prefs.track = el.value as typeof prefs.track
    score?.retry()
  }
  if (toggle && toggle in prefs) Object.assign(prefs, { [toggle]: el.checked })
  if (range && range in prefs) {
    Object.assign(prefs, { [range]: Number(el.value) })
    if (range === 'volume' || range === 'musicVolume') prefs.muted = false
    if (range === 'musicVolume' && prefs.musicVolume > 0) {
      prefs.music = true
      $<HTMLInputElement>('[data-toggle=music]').checked = true
    }
    $('[data-value="' + range + '"]').textContent =
      range === 'shutter' ? shutterReadout(prefs.shutter) : el.value + suffix
  }
  if (toggle === 'music' && prefs.music) prefs.muted = false
  if (
    (toggle === 'music' || range === 'volume' || range === 'musicVolume') &&
    prefs.music &&
    !prefs.muted &&
    audio?.state !== 'running'
  )
    getAudio()
  else syncScore()
  savePrefs()
})
function unlock(e: Event) {
  if ((e.target as Element)?.closest?.('[data-do=music]')) return
  if (audio?.state !== 'running' && !prefs.muted && prefs.music) getAudio()
}
document.addEventListener('pointerdown', unlock, { capture: true })
document.addEventListener('keydown', unlock, { capture: true })
document.addEventListener('touchend', unlock, { passive: true })
document.addEventListener('keydown', (e) => {
  if (lab) {
    if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as Element)?.closest?.('#dynamics')) {
      e.preventDefault()
      document
        .querySelector<HTMLButtonElement>(
          '#dynamics dialog[open] [data-act=dismiss], #dynamics .lab:has(dialog:not([open])) [data-act=back]',
        )
        ?.click()
    }
    return
  }
  if (controlsPanel?.captureKey(e)) return
  if (e.repeat || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
  const edit = (e.target as Element)?.matches?.('input,textarea,select')
  const btn = (e.target as Element)?.closest?.('button')
  if (modal) {
    if (modal === 'pause' && keyFor(input.keymap, e.code) === 'pause' && e.code !== 'Escape') {
      e.preventDefault()
      action('resume')
    } else if (keyFor(input.keymap, e.code) === 'reset' && ['pause', 'result', 'crash', 'timeout'].includes(modal)) {
      e.preventDefault()
      action('retry')
    }
    return
  }
  if (game?.immersive && !input.enabled) {
    const key = keyFor(input.keymap, e.code)
    if (key === 'reset' || key === 'pause' || key === 'recenter' || key === 'disarm') {
      e.preventDefault()
      game.act(key)
    }
    return
  }
  if (game || pending || edit) return
  if (e.code === 'Escape' && page !== 'home') {
    navigate(page === 'online' ? 'home' : back)
    return
  }
  const shortcut = keyFor(input.keymap, e.code)
  if (btn && (e.code === 'Enter' || e.code === 'Space')) return
  if (e.code === 'Enter' && (page === 'fleet' || page === 'maps')) {
    e.preventDefault()
    action('select')
  } else if (shortcut === 'start' && page === 'home') {
    e.preventDefault()
    action('go')
  } else if (shortcut === 'help') action('help')
  else if (shortcut === 'fullscreen') action('full')
  else if (shortcut === 'mute') action('mute')
})
function loseFocus() {
  if (game?.ready && !game.immersive && !game.net && !game.paused && !modal) game.pause('pause')
}
function refreshLanguage() {
  game?.translate()
  if (modal === 'weather') void openWeather()
  else if (modal === 'settings') openSettings()
  else if (modal === 'help') modalBox('help', tr('操作指南'), manual(input))
  else if (modal === 'room' && net.state) {
    roomKey = ''
    roomView(net.state)
  } else if (game && modal && modal !== 'controls' && modal !== 'loading') showMenu(modal as Menu)
  else if (!modal && !game && !pending) render()
}
window.addEventListener('languagechange', () => {
  if (language === 'auto') {
    setLanguage('auto', false)
    refreshLanguage()
  }
})
window.addEventListener('storage', (e) => {
  if (e.key === languageKey) {
    setLanguage(preferredLanguage(), false)
    refreshLanguage()
  }
})
window.addEventListener('blur', loseFocus)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) loseFocus()
  // Multiplayer keeps simulating while the tab is hidden. A suspended
  // window animation clock must not count as one very slow flight frame.
  if (game?.net && !game.immersive && prefs.fps) game.frames.reset()
  syncScore()
})
document.addEventListener('fullscreenchange', () => {
  if (!game && !pending && !modal) render()
})
window.addEventListener('pagehide', () => {
  lab?.close()
  score?.dispose()
  score = undefined
  net.leave()
  game?.dispose()
  disposeStudio()
})
input.onCommand = (a) => {
  if (lab || !game?.ready || pending) return
  if (!modal) game.act(a)
  else if (a === 'pause' && modal === 'pause') action('resume')
  else if (a === 'reset' && ['pause', 'result', 'crash', 'timeout'].includes(modal)) action('retry')
}
input.onDisconnect = () => {
  if (game?.ready && !modal) game.pause('lost')
  else notify(tr('控制器已断开，请重新连接或换用键盘'))
}
function poll(t: number) {
  if (preferredDevice === 'gamepad' && input.device !== 'gamepad' && !game && !modal) {
    const gp = pads().find((g) => deviceKey(g) === preferredPad)
    if (gp) {
      input.choose(gp)
      render()
    }
  }
  if (!game?.immersive) input.poll()
  controlsPanel?.tick(t)
  requestAnimationFrame(poll)
}
void detectHeadset()
render()
// A shared practice link opens a preview. Closing it leaves all saved
// aircraft, input and weather choices untouched.
function lobbyLink() {
  if (game || modal || pending || lab || page !== 'home') return
  if (location.hash === '#online') return navigate('online')
  const preset =
    location.hash === '#soaring' ? forecasts.cumulus : location.hash === '#ridge' ? forecasts.ridge : undefined
  if (preset) void openWeather(placeById('meadow')!, { ...preset, airflow: true, vario: prefs.vario })
}
window.addEventListener('hashchange', lobbyLink)
lobbyLink()
const policy = (navigator as Navigator & { getAutoplayPolicy?: (kind: string) => string }).getAutoplayPolicy?.(
  'audiocontext',
)
if ((navigator.userActivation?.hasBeenActive || policy === 'allowed') && prefs.music && !prefs.muted) getAudio()
requestAnimationFrame(poll)
