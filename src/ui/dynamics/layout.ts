import type { BenchSetup, BenchTest, Sweep } from '../../sim/bench-solver'
import { fleet, types, type Frame } from '../../sim/fleet'
import { esc, icon, img, planeLabel } from '../common'
import { tr } from '../i18n'
import { channel, l, pages, plotUnit, probeLabel, tabName, testDetail, testNote } from './labels'
import { wingSummary } from './wing'

const icons: Record<BenchTest, string> = { power: 'zap', aero: 'wind', pitch: 'heli', rates: 'radio' }
const flat = (action: string, glyph: string, label: string, extra = '') =>
  `<button class="lab-icon" data-act="${action}" aria-label="${label}" title="${label}" ${extra}>${icon(glyph, 19)}</button>`

function stage(f: Frame) {
  const index = fleet.indexOf(f) + 1
  const size =
    f.kind === 'wing' ? l('翼展', 'Span') : f.kind === 'quad' ? l('轴距', 'Wheelbase') : l('桨径', 'Rotor')
  const pick = l('选择机型', 'Choose aircraft')
  return `<section class="lab-stage">
    <div class="lab-model">
      <div class="lab-index">
        ${flat('prev', 'left', l('上一架', 'Previous aircraft'))}
        <span>${String(index).padStart(2, '0')} <i>/</i> ${fleet.length}</span>
        ${flat('next', 'right', l('下一架', 'Next aircraft'))}
      </div>
      <button class="lab-model-name" data-act="picker" aria-haspopup="dialog" aria-label="${pick} · ${esc(f.name)}">
        ${esc(f.name)}${icon('more', 20)}
      </button>
      <p>${esc(planeLabel(f))}</p>
      <div class="lab-spec">
        <span>${size} <b>${Math.round(f.span * 1000)} mm</b></span>
        <span><b data-mass></b></span>
        ${f.cells ? `<span><b>${f.cells}S</b></span>` : ''}
      </div>
    </div>
    <button class="lab-preview" data-act="picker" tabindex="-1" aria-label="${pick}">
      <span aria-hidden="true"></span>${img(f.id)}
    </button>
    <div class="lab-instrument"></div>
  </section>`
}

export function layout(f: Frame, b: BenchSetup) {
  return `<header class="lab-header">
    <div class="lab-title">${flat('back', 'back', l('返回', 'Back'))}<h1>${l('动力学试验台', 'Dynamics Lab')}</h1></div>
    <nav aria-label="${l('试验项目', 'Tests')}">${pages(f)
      .map(
        (test) =>
          `<button data-tab="${test}" aria-pressed="${b.test === test}">${icon(icons[test], 18)}${tabName(test)}</button>`,
      )
      .join('')}</nav>
    <button class="lab-reset" data-act="reset">${icon('restart', 16)}${l('恢复原厂', 'Reset to stock')}</button>
  </header>
  <div class="lab-work">
    <div class="lab-main">
      ${stage(f)}
      <article class="lab-scope">
        <div class="lab-toolbar"></div>
        <div class="lab-stats"></div>
        <div class="lab-plot"><svg role="img"></svg></div>
        <div class="lab-transport">
          <button class="lab-icon" data-act="play"></button>
          <button class="lab-icon" data-act="zoom" hidden>${icon('focus', 17)}</button>
          <label for="lab-probe"></label>
          <input type="range" id="lab-probe" min="0" step="1">
          <output for="lab-probe"></output>
        </div>
      </article>
    </div>
    <aside class="lab-panel">
      <div class="lab-fields"></div>
      <div class="lab-hint"></div>
    </aside>
  </div>
  <footer class="lab-footer">
    <div class="lab-scope-info">${icon('shield', 17)}
      <span>${l('机体调校下次单机起飞生效，联机使用原厂机体。', 'Airframe changes apply on your next solo flight. Multiplayer uses stock airframes.')}</span>
    </div>
    <div class="lab-actions">
      <div class="lab-state" role="status"></div>
      ${flat('undo', 'restart', l('放弃未保存的调校', 'Discard unsaved changes'))}
      <button data-act="save">${icon('check', 17)}${l('保存调校', 'Save tune')}</button>
      <button data-act="fly"></button>
    </div>
  </footer>
  <dialog class="lab-dialog" aria-labelledby="lab-dialog-title"></dialog>
  <div class="lab-alert" role="status"></div>`
}

export function toolbar(f: Frame, b: BenchSetup, s: Sweep) {
  const choices =
    b.test === 'power'
      ? [l('稳态输出', 'Steady state'), l('阶跃响应', 'Step response')]
      : b.test === 'rates'
        ? [l('摇杆曲线', 'Stick sweep'), l('脉冲响应', 'Pulse response')]
        : null
  const title =
    b.test === 'aero'
      ? f.kind === 'wing'
        ? l('升力与阻力', 'Lift & drag')
        : l('阻力与功率', 'Drag & power')
      : l('总距与推力', 'Pitch & thrust')
  const study = f.kind === 'wing' && b.test === 'aero'
  const studies = {
    polar: l('升阻力', 'Lift & drag'),
    derivatives: l('动导数与舵效', 'Derivatives'),
    glide: l('配平与滑翔', 'Trim & glide'),
  }
  const tabs = study
    ? `<div class="lab-switch lab-studies">${Object.entries(studies)
        .map(([key, name]) => `<button data-study="${key}" aria-pressed="${b.study === key}">${name}</button>`)
        .join('')}</div>`
    : ''
  return `${tabs || (choices ? `<div class="lab-switch">${choices.map((name, i) => `<button data-act="${i ? 'transient' : 'sweep'}" aria-pressed="${!!i === b.transient}">${name}</button>`).join('')}</div>` : `<h2>${title}</h2>`)}
    <button class="lab-locate" data-act="locate">${icon('focus', 15)}<span></span><b></b></button>
    <button class="lab-compare" data-act="compare"><i></i>${l('原厂对照', 'Stock overlay')}</button>
    ${flat('help', 'help', l('试验说明', 'How this test works'), 'aria-haspopup="dialog"')}${wingSummary(s)}`
}

export function stats(s: Sweep) {
  return s.channels
    .map((signal, i) => {
      const [label] = channel(signal)
      const unit = plotUnit(s, i)
      const plot = l('切换右轴曲线', 'Plot on right axis')
      const header =
        (s.glide || s.derivative) && i > 0
          ? `<button data-plot="${i}" aria-pressed="${i === 1}" title="${plot}"><i></i>${label}${icon('activity', 14)}</button>`
          : `${i < 2 ? '<i></i>' : ''}${label}`
      return `<div class="lab-stat" data-signal="${signal}">
      <div>${header}</div>
      <strong><b></b> <small>${unit}</small></strong>
      <span>${l('原厂', 'Stock')} <em></em></span>
    </div>`
    })
    .join('')
}

export function renderScope(host: HTMLElement, s: Sweep, f: Frame, b: BenchSetup) {
  host.querySelector('.lab-stats')!.innerHTML = stats(s)
  host.querySelector('.lab-toolbar')!.innerHTML = toolbar(f, b, s)
  host.classList.toggle('lab-wing', !!s.derivative || !!s.glide)
  host.querySelector('.lab-hint')!.innerHTML = `${icon('activity', 17)}<span>${testNote(f, b)}</span>`
  const name = probeLabel(s, b, f)
  host.querySelector('.lab-transport label')!.textContent = name
  host.querySelector('.lab-plot svg')!.setAttribute(
    'aria-label',
    s.channels
      .slice(0, 2)
      .map((key) => channel(key)[0])
      .join(' / ') +
      ' · ' +
      name,
  )
}

export function picker(f: Frame) {
  return `<div class="lab-fleet">${(['quad', 'wing', 'heli'] as const)
    .map(
      (kind) => `<section>
    <h3>${icon(kind, 18)} ${tr(types[kind])}</h3>
    ${fleet
      .filter((other) => other.kind === kind)
      .map(
        (other) => `<button data-aircraft="${other.id}" aria-pressed="${f === other}">
      ${img(other.id)}<span><b>${esc(other.name)}</b><small>${esc(planeLabel(other))}</small></span>
      ${other === f ? icon('check', 17) : ''}</button>`,
      )
      .join('')}
  </section>`,
    )
    .join('')}</div>`
}

export function help(f: Frame, b: BenchSetup) {
  return `<p>${testNote(f, b)}</p>${testDetail(f, b)
    .map((t) => `<p>${t}</p>`)
    .join('')}
    <p>${l('拖动图表游标或下方滑块查看读数。虚线表示原厂和当前曲线有差异。点击参数旁的回转箭头可单独还原。', 'Drag the plot cursor or slider to inspect a reading. Dashes show where stock results differ. Use the arrow beside a parameter to restore it.')}</p>`
}
export function dialogBody(title: string, content: string) {
  return `<div class="lab-dialog-title"><h2 id="lab-dialog-title">${title}</h2>${flat('dismiss', 'x', l('关闭', 'Close'))}</div>${content}`
}
