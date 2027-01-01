import { names, type RoomRole } from './room-weather'
import type { Frame } from '../sim/fleet'
import { Site } from '../world/site'
import { type Vector3 } from 'three'
import { $, $$, esc, icon, prefs, slider, toggle } from './common'
import { isEnglish, tr } from './i18n'
import {
  beaufort,
  conditions,
  sameWeather,
  forecasts,
  WindField,
  windChoices,
  type Forecast,
  type Weather,
} from '../world/weather'
import { type Locale, places } from '../world/terrain'
import { loadElevation } from '../world/load'
import { WindChart, compass, signed, verticalTint } from './wind-chart'
import './weather.css'

const t = (zh: string, en: string) => (isEnglish() ? en : zh)
const speedLabel = (v: number) => v.toFixed(1) + ' m/s'
const severity = [0, 0.3, 0.8, 1.6]
export type WindSetup = Weather & { airflow: boolean; vario: boolean }
export class WeatherPanel {
  private root: HTMLElement
  private field?: WindField
  private chart?: WindChart
  private w = conditions(prefs)
  private focus = 0
  private ahead = 0
  constructor(
    host: HTMLElement,
    private site: Locale,
    private frame: Frame,
    private time: number,
    private pos: Vector3 | undefined,
    hotkey: string,
    private done: (data: WindSetup, glide: boolean) => void,
    newSite: (site: Locale, draft: WindSetup) => void,
    draft?: WindSetup,
    readonly role?: RoomRole,
  ) {
    if (draft) this.w = conditions(draft)
    const w = this.w
    if (site.night) w.thermals = 0
    const height = Math.round(pos ? Math.max(1, pos.y) : w.wind >= 5 && !w.thermals ? 410 : 160)
    const guest = role === 'guest'
    const scope =
      role === 'guest'
        ? t('房主设置 · 仅查看', 'Host settings · View only')
        : role === 'create'
          ? t('建房时应用', 'For new rooms')
          : t('房主 · 全房间生效', 'Host · Applies to all pilots')
    const apply =
      role === 'guest'
        ? t('保存本机偏好', 'Save my preferences')
        : role === 'host'
          ? t('应用至全房间', 'Apply to room')
          : role === 'create'
            ? t('用于建房', 'Use for new room')
            : t('应用风场', 'Apply weather')
    host.innerHTML = `<div class="wx" data-scope="${role ?? 'solo'}">
      <section class="wx-graph">
        <div class="wx-line wx-site"><strong>${icon('pin', 16)}${
          pos || role
            ? tr(site.name)
            : `<select data-wx="site" aria-label="${tr('飞行场地')}">${places
                .filter((p) => !p.indoor)
                .map((p) => `<option value="${p.id}" ${p === site ? 'selected' : ''}>${tr(p.name)}</option>`)
                .join('')}</select>`
        }</strong>
        <div class="wx-switch">${[t('近场', 'Local'), t('飞场', 'Field'), t('全域', 'Region')].map((n, i) => `<button data-zoom="${[1, 0, 2][i]}" aria-pressed="${i === 1}">${n}</button>`).join('')}</div></div>
        <div class="wx-canvas">
          <canvas data-wx="map" tabindex="0" aria-label="${t('风场俯视图，拖动或用方向键移动采样点', 'Wind map. Drag or use the arrow keys to move the probe.')}"></canvas>
          <div class="wx-time wx-switch" aria-label="${t('预报时刻', 'Forecast time')}">${[0, 60, 180].map((n) => `<button data-ahead="${n}" aria-pressed="${n === 0}">${n ? '+' + n / 60 + ' min' : t('当前', 'Now')}</button>`).join('')}</div>
          <div class="wx-leg"><span>−4</span><i></i><span>+4 m/s</span></div>
          <output data-wx="loading">${tr('读取地形高程')}</output>
        </div>
        <div class="wx-readings">
          <div><small>${t('水平风速', 'Horizontal')}</small><b data-metric="speed">—</b></div>
          <div><small>${t('吹向', 'Flow to')}</small><b data-metric="bearing">—</b></div>
          <div><small>${t('净升沉', 'Vertical')}</small><b data-metric="lift">—</b></div>
          <div><small>${t('地形与波', 'Slope + wave')}</small><b data-metric="ridge">—</b></div>
          <div><small>${t('热气流', 'Thermal')}</small><b data-metric="thermal">—</b></div>
          <div><small>${t('垂直阵风', 'Gust ↑')}</small><b data-metric="gust">—</b></div>
        </div>
        <div class="wx-line wx-cut"><strong>${t('东西剖面', 'W–E section')}</strong><output data-wx="location"></output>
        ${pos || (!role && site.id === 'meadow') ? `<button data-wx="locate" aria-keyshortcuts="Home" title="${pos ? t('定位本机', 'Locate aircraft') : t('定位滑翔机放飞点', 'Locate sailplane release')} · Home">${icon('crosshair', 14)} ${pos ? t('本机', 'Aircraft') : t('放飞点', 'Release')}</button>` : ''}</div>
        <canvas data-wx="section" tabindex="0" aria-label="${t('东西剖面，拖动或用方向键改变高度', 'West to east section. Drag or use arrow keys to set the altitude.')}"></canvas>
        ${slider('slice', t('剖面高度 · 相对跑道', 'Slice above runway'), height, 1, site.ceiling, ' m')}
        <p data-wx="help">${t('点选俯视图查看当地风，拖动剖面选择高度。暖色上升，蓝色下沉。', 'Pick a point on the map, then drag in the section to set height. Orange shows rising air, blue shows sink.')}</p>
      </section>
      <section class="wx-controls">
        ${role ? `<div class="wx-room-note">${icon('users', 16)} <strong>${scope}</strong></div>` : ''}
        <fieldset class="wx-physics" ${guest ? 'disabled' : ''}>
        <div class="wx-presets">${(Object.keys(names) as Forecast[]).map((k) => `<button data-forecast="${k}" ${site.night && forecasts[k].thermals ? 'disabled' : ''}>${icon(names[k][2], 16)}${t(names[k][0], names[k][1])}</button>`).join('')}</div>
        <div class="wx-line"><strong>${t('蒲福风级', 'Beaufort force')}</strong><output data-wx="force"></output></div>
        <div class="wx-switch wx-force">${windChoices.map((v, i) => `<button data-force="${i}" title="${speedLabel(v)}" aria-label="${t('风力 ' + i + ' 级', 'Force ' + i)}">${i}</button>`).join('')}</div>
        <div class="wx-flow">
          <div class="wx-dial" role="img" aria-label="${t('风向罗盘', 'Wind compass')}"><span>N</span><span>E</span><span>S</span><span>W</span><i></i></div>
          <div>${slider('wind', t('10 米风速', '10 m wind'), w.wind, 0, 16, ' m/s', 0.1)}
          ${slider('windDirection', t('风吹向', 'Blowing to'), w.windDirection, 0, 359, '°')}</div>
        </div>
        <div class="wx-line"><strong>${t('湍流强度', 'Turbulence')}</strong><output data-wx="gust"></output></div>
        <div class="wx-switch">${[t('无', 'None'), t('轻度', 'Light'), t('中度', 'Moderate'), t('强烈', 'Strong')].map((n, i) => `<button data-gust="${i}">${n}</button>`).join('')}</div>
        <div class="wx-thermal">
        ${!site.night ? slider('thermals', t('热气流强度', 'Thermal strength'), w.thermals, 0, 6, ' m/s', 0.1) + `<div class="wx-line wx-conditions"><span data-wx="sky"></span><span data-wx="layer"></span></div>` : `<p>${t('夜间无日照热气流。', 'Solar thermals are inactive at night.')}</p>`}
        </div>
        <details>
          <summary>${t('风切变、山地效应与云底', 'Wind shear, terrain & cloud base')} ${icon('more', 16)}</summary>
          ${slider('turbulence', t('湍流速度 · RMS', 'Gust RMS'), w.turbulence, 0, 3, ' m/s', 0.01)}
          ${slider('shear', t('垂直风切变', 'Vertical shear'), w.shear, 0, 150, '%', 5)}
          ${slider('terrainLift', t('地形抬升与风障', 'Ridges & shelter'), w.terrainLift, 0, 150, '%', 5)}
          ${slider('mountainWave', t('背风波 · 风速大于 3 m/s', 'Lee waves · above 3 m/s'), w.mountainWave, 0, 150, '%', 5)}
          ${!site.night ? slider('mixingHeight', t('混合层顶', 'Mixing top'), w.mixingHeight, 300, 2100, ' m', 25) + slider('cloudBase', t('凝结高度', 'Condensation level'), w.cloudBase, 200, 2400, ' m', 25) : ''}
          <p>${t('高度以跑道为零点。热气流到达凝结高度才会形成积云，超过混合层顶后升力消散。', 'Heights use the runway as zero. Cumulus forms when thermals reach condensation. Lift fades at the mixing top.')}</p>
        </details>
        </fieldset>
        ${role ? `<p class="wx-local">${t('本机偏好', 'Personal preferences')}</p>` : ''}
        ${toggle('airflow', t('飞行中显示气流', 'Show airflow in flight') + ' · ' + esc(hotkey), prefs.airflow)}
        ${toggle('vario', t('滑翔机升降音', 'Sailplane vario audio'), prefs.vario)}
      </section>
      <footer class="wx-footer">
      ${!pos && !role ? `<button data-wx="soar" class="secondary">${icon('wing', 18)}${t('配置滑翔练习', 'Set up soaring')} <span>· CIRRUS 26</span></button>` : ''}
      ${role ? `<span class="wx-audience">${icon('wind', 16)} ${guest ? t('气流显示与声音仅影响本机', 'Airflow and audio choices are local') : role === 'create' ? t('不改变单机风场', 'Solo weather stays unchanged') : t('只在应用后同步给飞手', 'Pilots receive changes when you apply')}</span>` : ''}
      <button data-wx="${guest ? 'local' : 'apply'}" class="primary">${apply} ${icon('check', 18)}</button>
      </footer>
    </div>`
    this.root = $('.wx', host)
    if (draft)
      for (const k of ['airflow', 'vario'] as const)
        $<HTMLInputElement>('[data-toggle=' + k + ']', this.root).checked = draft[k]
    const selector = $<HTMLSelectElement>('[data-wx=site]', this.root)
    if (selector)
      selector.onchange = () => {
        const next = places.find((p) => p.id === selector.value)
        if (next && !next.indoor)
          newSite(next, { ...this.w, airflow: this.getToggle('airflow'), vario: this.getToggle('vario') })
      }
    this.root.onclick = (e) => {
      const b = (e.target as Element).closest('button')
      if (!b || b.disabled || (guest && b.closest('.wx-physics'))) return
      const { forecast, force, gust, zoom, wx, ahead } = b.dataset
      if (ahead !== undefined) {
        this.ahead = +ahead
        for (const el of $$('[data-ahead]', this.root)) el.setAttribute('aria-pressed', String(el === b))
        this.chart?.preview(this.time + this.ahead)
        return
      }
      if (wx === 'locate') {
        this.chart?.locate()
        return
      }
      if (wx === 'apply' || wx === 'local' || wx === 'soar') {
        const opt =
          wx === 'soar' && !this.w.thermals && this.w.wind === 0 && this.w.turbulence === 0
            ? forecasts.cumulus
            : this.w
        this.done(
          { ...opt, airflow: wx === 'soar' || this.getToggle('airflow'), vario: this.getToggle('vario') },
          wx === 'soar',
        )
        return
      }
      if (forecast) {
        Object.assign(this.w, forecasts[forecast as Forecast])
        this.update()
        this.chart?.presetProbe()
        return
      }
      if (force !== undefined) this.w.wind = windChoices[+force]
      if (gust !== undefined) this.w.turbulence = severity[+gust]
      if (zoom !== undefined) {
        this.focus = +zoom
        this.chart?.zoom(this.focus)
        for (const z of $$('[data-zoom]', this.root)) z.setAttribute('aria-pressed', String(z === b))
        return
      }
      this.update()
    }
    this.root.oninput = (e) => {
      const el = e.target as HTMLInputElement
      const key = el.dataset.range
      if (key === 'slice') {
        this.chart?.slice(+el.value)
        this.setSlider('slice', +el.value)
      } else if (!guest && key && Object.hasOwn(this.w, key)) {
        this.w[key as keyof Weather] = +el.value
        this.update()
      }
    }
    const dial = $('.wx-dial', this.root)
    const steer = (e: PointerEvent) => {
      if (!dial.hasPointerCapture(e.pointerId)) return
      const b = dial.getBoundingClientRect()
      const dx = e.clientX - b.left - b.width / 2,
        dy = e.clientY - b.top - b.height / 2
      if (Math.hypot(dx, dy) < 5) return
      this.w.windDirection = (Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360
      this.update()
    }
    dial.onpointerdown = (e) => {
      if (guest) return
      dial.setPointerCapture(e.pointerId)
      steer(e)
    }
    dial.onpointermove = steer
    this.update()
    void this.load()
  }
  // Room snapshots arrive at 20 Hz. The graph samples thousands of
  // locations, so only refresh it once per simulated second, or whenever
  // the forecast changes. Keep the host's unsent edits and the chosen probe.
  syncRoom(weather: Weather, time: number, position?: Vector3) {
    const change = this.role === 'guest' && !sameWeather(this.w, weather)
    const redraw = change || Math.floor(this.time) !== Math.floor(time)
    this.time = time
    if (position) this.pos?.copy(position)
    if (change) {
      this.w = conditions(weather)
      this.update()
    }
    if (redraw) this.chart?.preview(this.time + this.ahead)
  }

  private async load() {
    const note = $('[data-wx=loading]', this.root)
    try {
      await loadElevation(this.site)
      if (!this.root.isConnected || this.disposed) return
      const { height, air } = new Site(this.site, this.frame)
      this.field = air
      this.field.configure(this.w)
      this.chart = new WindChart(
        $('[data-wx=map]', this.root),
        $('[data-wx=section]', this.root),
        this.field,
        height,
        this.time,
        this.pos,
        (at, wind, components, below) => {
          const v = Math.hypot(wind.x, wind.z)
          const heading = (Math.round((Math.atan2(wind.x, -wind.z) * 180) / Math.PI) + 360) % 360
          const metric = (k: string, value: string, colour = '') => {
            const node = $('[data-metric=' + k + ']', this.root)
            node.textContent = below ? '—' : value
            node.style.color = below ? '' : colour
          }
          metric('speed', speedLabel(v))
          metric('bearing', v < 0.05 ? '—' : heading + '° ' + compass(heading))
          metric('lift', signed(wind.y) + ' m/s', verticalTint(wind.y))
          metric('thermal', signed(components.thermal), verticalTint(components.thermal))
          metric('gust', signed(components.gust), verticalTint(components.gust))
          const ridge = components.slope + components.wave
          metric('ridge', signed(ridge), verticalTint(ridge))
          const ew = at.x < 0 ? 'W' : 'E',
            ns = at.z < 0 ? 'N' : 'S'
          $('[data-wx=location]', this.root).textContent = below
            ? t('地形遮挡 · 请抬高剖面', 'Below terrain · raise slice')
            : Math.round(Math.abs(at.x)) + ' m ' + ew + ' · ' + Math.round(Math.abs(at.z)) + ' m ' + ns
          this.setSlider('slice', Math.round(at.y))
        },
        !this.role,
      )
      if (this.pos) this.chart.locate()
      else this.chart.presetProbe()
      this.chart.zoom(this.focus)
      this.chart.preview(this.time + this.ahead)
      note.hidden = true
    } catch {
      note.textContent = t('无法加载地形，请重新打开。', 'Unable to load terrain. Reopen to retry.')
    }
  }
  private setSlider(id: string, value: number, suffix?: string) {
    const input = $<HTMLInputElement>('[data-range=' + id + ']', this.root)
    if (!input) return
    input.value = String(value)
    $('[data-value=' + id + ']', this.root).textContent = suffix ?? value + String(input.dataset.suffix)
  }
  private getToggle(k: string) {
    return $<HTMLInputElement>('[data-toggle=' + k + ']', this.root).checked
  }
  private update() {
    const w = this.w,
      force = beaufort(w.wind)
    for (const k of Object.keys(w) as (keyof Weather)[])
      this.setSlider(k, w[k], k === 'windDirection' ? w[k] + '° ' + compass(w[k]) : undefined)
    for (const b of $$('[data-forecast]', this.root)) {
      const selected = forecasts[b.dataset.forecast as Forecast]
      b.setAttribute(
        'aria-pressed',
        String((Object.keys(w) as (keyof Weather)[]).every((k) => w[k] === selected[k])),
      )
    }
    for (const b of $$('[data-force]', this.root))
      b.setAttribute('aria-pressed', String(force === Number(b.dataset.force)))
    const tier = w.turbulence === 0 ? 0 : w.turbulence < 0.55 ? 1 : w.turbulence < 1.2 ? 2 : 3
    for (const b of $$('[data-gust]', this.root))
      b.setAttribute('aria-pressed', String(tier === Number(b.dataset.gust)))
    $('[data-wx=force]', this.root).textContent = 'Bft ' + force + '  /  ' + speedLabel(w.wind)
    $('[data-wx=gust]', this.root).textContent = w.turbulence.toFixed(2) + ' m/s RMS'
    $('.wx-dial i', this.root).style.transform = 'rotate(' + w.windDirection + 'deg)'
    if (!this.site.night) {
      $('[data-wx=sky]', this.root).textContent = !w.thermals
        ? t('无热气流', 'No thermals')
        : w.cloudBase < w.mixingHeight && w.cloudBase < this.site.ceiling
          ? t('积云底 ', 'Cloud base ') + w.cloudBase + ' m'
          : t('晴空热气流', 'Blue thermals')
      $('[data-wx=layer]', this.root).textContent = t('层顶 ', 'Cap ') + w.mixingHeight + ' m'
    }
    this.field?.configure(w)
    this.chart?.invalidate()
  }
  private disposed = false
  dispose() {
    this.disposed = true
    this.chart?.dispose()
  }
}
