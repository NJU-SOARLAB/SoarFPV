import type { Frame } from '../sim/fleet'
import {
  curves,
  pitchLimit,
  collectiveAngle,
  actual,
  travel,
  throttleCurve,
  rotationAxes,
  rateLimit,
  preset,
  type Tune,
  type Style,
} from '../sim/rates'
import { clamp } from '../sim/math'
import { axisLabel, type Axis } from '../sim/input'
import { tr } from './i18n'
import { $, $$, icon } from './common'

const colours = { roll: '#d4fa3a', pitch: '#50d7ff', yaw: '#ff9264', throttle: '#ffc24a' }
const styles: Record<Style, string> = { stock: '机型默认', cinema: '航拍', freestyle: '花飞', race: '竞速' }
type Field = 'weight' | 'stickExpo' | 'center' | 'max' | 'expo' | 'mid' | 'throttleExpo'
const fields: Record<Field, [string, number, number, string]> = {
  weight: ['舵量', 10, 150, '%'],
  stickExpo: ['摇杆 Expo', -50, 95, '%'],
  center: ['中心灵敏度', 0, 500, '°/s'],
  max: ['最大角速度', 50, rateLimit, '°/s'],
  expo: ['飞控 Expo', 0, 100, '%'],
  mid: ['油门中点', 10, 90, '%'],
  throttleExpo: ['油门 Expo', 0, 95, '%'],
}
const X = (v: number) => 50 + v * 420
const Y = (v: number) => 176 - v * 154

export class TuneEditor {
  axis: Axis = 'roll'
  stage: 'radio' | 'fc'
  selected: Style | '' = ''
  constructor(
    readonly frame: Frame,
    readonly tune: Tune,
  ) {
    this.stage = frame.kind === 'wing' ? 'radio' : 'fc'
  }
  private get isCollective() {
    return this.axis === 'throttle' && this.frame.kind === 'heli'
  }
  private dragKnot: number | undefined
  private get fc() {
    return this.stage === 'fc' && this.axis !== 'throttle' && this.frame.kind !== 'wing'
  }
  private get row() {
    return this.tune[this.axis === 'throttle' ? 'roll' : this.axis]
  }
  private get active(): Field[] {
    return this.axis === 'throttle'
      ? ['mid', 'throttleExpo']
      : this.fc
        ? ['center', 'max', 'expo']
        : ['weight', 'stickExpo']
  }
  private value(field: Field) {
    return field === 'mid' || field === 'throttleExpo' ? this.tune[field] : this.row[field]
  }
  render() {
    const options = (Object.keys(styles) as Style[])
      .map((k) => `<button data-style="${k}" aria-pressed="${k === this.selected}">${tr(styles[k])}</button>`)
      .join('')
    const axisList: Axis[] = [...rotationAxes, 'throttle']
    const labels = axisList
      .map(
        (k) =>
          `<button data-tune-axis="${k}" aria-pressed="${k === this.axis}">${tr(k === 'throttle' && this.frame.kind === 'heli' ? '螺距曲线' : axisLabel[k])}</button>`,
      )
      .join('')
    const fieldsHtml = this.isCollective
      ? this.pitchFields()
      : this.active
          .map((f) => {
            const [name, min, max, unit] = fields[f],
              v = this.value(f)
            return `<div class="rate-field"><label for="rate-${f}">${tr(name)}</label>
        <input id="rate-${f}" type="range" data-rate="${f}" min="${min}" max="${max}" value="${v}">
        <div><input aria-label="${tr(name)} · ${unit}" type="number" inputmode="numeric" data-numeric="${f}" min="${min}" max="${max}" value="${v}"><span>${unit}</span></div></div>`
          })
          .join('')
    const explanation = this.isCollective
      ? '手动模式按曲线输出正负总距，自稳模式自动保持升降率。拖动图上的五个点或输入螺距角。'
      : this.axis === 'throttle'
        ? '中点附近更细腻。自稳的升降率控制保持线性。'
        : this.fc
          ? '横滚和俯仰在 Acro 下按角速度响应。实测转速受动力和惯量限制。'
          : '摇杆先经过舵量和 Expo，再进入飞控。发射机已设曲线时建议从 0% 开始。'
    return `<section class="tune">
    <div class="tune-top"><b>${this.frame.name}</b><small>${tr('按机型保存')}</small></div>
    ${this.isCollective ? '' : `<div class="rate-presets">${options}</div>`}
    ${this.frame.kind === 'wing' ? `<p>${tr('固定翼手动模式直接控制舵面，角速度随空速变化。')}</p>` : `<div class="rate-stage"><button data-layer="radio" aria-pressed="${!this.fc}">01　${tr('摇杆曲线')}</button><span>→</span><button data-layer="fc" aria-pressed="${this.fc}">02　Actual Rates</button></div>`}
    <div class="rate-axes">${labels}</div>
    ${
      this.isCollective
        ? `<div class="rate-presets pitch-presets">${Object.keys(curves)
            .map(
              (key, i) =>
                `<button data-pitch-style="${key}" aria-pressed="${this.tune.collective.every((v, j) => v === curves[key as keyof typeof curves][j])}">${tr(['常规', '运动', '3D 对称'][i])}</button>`,
            )
            .join('')}</div>`
        : ''
    }
    <div class="scope"><div class="scope-header"><span>${tr('输入')} <b id="scope-x">50%</b></span><span>${this.isCollective ? tr('总距') : this.fc ? tr('目标角速度') : tr('输出')} <strong id="scope-y"></strong></span></div>
      <svg role="img" aria-label="${tr('操纵响应曲线')}" viewBox="0 0 500 206"></svg>
    </div>
    <div class="rate-fields">${fieldsHtml}</div>
    <p class="rate-note">${tr(explanation)}</p>
    ${this.axis !== 'throttle' ? `<button class="text-btn" data-tuning="copy">${icon('copy', 15)} ${tr('将当前层复制到三轴')}</button>` : ''}
    </section>`
  }
  private pitchFields() {
    return this.tune.collective
      .map(
        (v, i) => `<div class="rate-field"><label for="pi-${i}">${tr('杆位')} ${i * 25}%</label>
    <input type="range" id="pi-${i}" data-knot="${i}" min="-14" max="14" step=".25" value="${v}">
    <div><input type="number" aria-label="${tr('总距')} · ${25 * i}%" data-knot="${i}" min="-14" max="14" step=".25" value="${v}"><span>°</span></div></div>`,
      )
      .join('')
  }
  private setPitch(root: HTMLElement, i: number, v: number, skip?: HTMLInputElement) {
    const value = Math.round(clamp(v, -pitchLimit, pitchLimit) * 4) / 4
    this.tune.collective[i] = value
    for (const el of $$<HTMLInputElement>('[data-knot="' + i + '"]', root)) if (el !== skip) el.value = String(value)
    for (const el of $$('[data-pitch-style]', root)) el.setAttribute('aria-pressed', 'false')
    this.plot(root)
    this.probe(root, i * 0.25)
  }
  click(d: DOMStringMap) {
    if (d.pitchStyle && Object.hasOwn(curves, d.pitchStyle)) {
      this.tune.collective = [...curves[d.pitchStyle as keyof typeof curves]]
      return true
    }

    if (d.style) {
      this.selected = d.style as Style
      Object.assign(this.tune, preset(this.frame, this.selected), { collective: this.tune.collective })
    } else if (d.layer) {
      this.stage = d.layer as typeof this.stage
      if (this.fc === false && this.stage === 'fc') this.axis = 'roll'
    } else if (d.tuneAxis) {
      this.axis = d.tuneAxis as Axis
      if (this.axis === 'throttle') this.stage = 'radio'
    } else if (d.tuning === 'copy') {
      const row = this.row
      for (const k of rotationAxes)
        Object.assign(
          this.tune[k],
          this.fc
            ? { center: row.center, max: row.max, expo: row.expo }
            : { weight: row.weight, stickExpo: row.stickExpo },
        )
      this.selected = ''
    } else return false
    return true
  }
  input(el: HTMLInputElement, root: HTMLElement, commit = false) {
    if (el.dataset.knot !== undefined && this.isCollective) {
      const i = Number(el.dataset.knot)
      if (
        !commit &&
        el.type === 'number' &&
        (!Number.isFinite(el.valueAsNumber) || Math.abs(el.valueAsNumber) > pitchLimit)
      )
        return
      this.setPitch(
        root,
        i,
        Number.isFinite(el.valueAsNumber) ? el.valueAsNumber : this.tune.collective[i],
        commit ? undefined : el,
      )
      return
    }
    const f = (el.dataset.rate || el.dataset.numeric) as Field
    if (!f) return
    const [, min, max] = fields[f]
    if (!commit && el.dataset.numeric && (el.value === '' || el.valueAsNumber < min || el.valueAsNumber > max))
      return
    const v = Number.isFinite(el.valueAsNumber) ? Math.round(clamp(el.valueAsNumber, min, max)) : this.value(f)
    if (f === 'mid' || f === 'throttleExpo') this.tune[f] = v
    else this.row[f] = v
    if (this.row.center > this.row.max) {
      if (f === 'max') this.row.center = this.row.max
      else this.row.max = this.row.center
    }
    this.selected = ''
    for (const btn of $$('[data-style]', root)) btn.setAttribute('aria-pressed', 'false')
    for (const k of this.active)
      for (const attr of ['rate', 'numeric']) {
        const item = $<HTMLInputElement>('[data-' + attr + '="' + k + '"]', root)
        if (commit || item !== el) item.value = String(this.value(k))
      }
    this.plot(root)
  }
  private get max() {
    return this.fc ? Math.ceil(Math.max(...rotationAxes.map((k) => this.tune[k].max)) / 100) * 100 : 100
  }
  private curve(a: Axis, x: number) {
    if (this.isCollective) return collectiveAngle(x, this.tune.collective)
    if (a === 'throttle') return 100 * throttleCurve(x, this.tune)
    const channel = this.tune[a]
    const travelled = travel(x, channel)
    return this.fc ? actual(travelled, channel) : 100 * travelled
  }
  private pointY(value: number) {
    return Y(this.isCollective ? 0.5 + (0.5 * value) / pitchLimit : value / this.max)
  }
  plot(root: HTMLElement) {
    const svg = root.querySelector<SVGSVGElement>('.scope svg')
    if (!svg) return
    const max = this.max
    let marks = ''
    for (let n = 0; n <= 4; n++) {
      const x = X(n / 4),
        y = Y(n / 4)
      marks += `<path class="grid" d="M50 ${y}H470M${x} 22V176"/><text x="41" y="${y + 4}" text-anchor="end">${this.isCollective ? (n - 2) * pitchLimit * 0.5 + '°' : Math.round((n * max) / 4)}</text><text x="${x}" y="196" text-anchor="middle">${25 * n}%</text>`
    }
    const traces: Axis[] =
      this.axis === 'throttle' ? ['throttle'] : [...rotationAxes.filter((k) => k !== this.axis), this.axis]
    for (const axis of traces) {
      const points = Array.from(
        { length: 101 },
        (_, i) => X(i / 100) + ',' + this.pointY(this.curve(axis, i / 100)).toFixed(2),
      ).join(' ')
      marks += `<polyline points="${points}" stroke="${colours[axis]}" opacity="${axis === this.axis ? 1 : 0.4}" stroke-width="${axis === this.axis ? 2.8 : 1.7}"/>`
    }
    if (this.isCollective) {
      marks += '<path stroke="#ffffff60" stroke-dasharray="6 3" d="M50 99H470"/>'
      marks += this.tune.collective
        .map(
          (v, i) =>
            `<circle fill="#152432" stroke="#ffc24a" stroke-width="3" r="6" cx="${X(i / 4)}" cy="${this.pointY(v)}"/>`,
        )
        .join('')
    }
    svg.innerHTML = marks + `<path class="probe"/><circle class="probe-dot" fill="${colours[this.axis]}" r="4.5"/>`
    const seek = (e: PointerEvent) => {
      const matrix = svg.getScreenCTM()
      if (!matrix) return
      const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
      const x = clamp((point.x - 50) / 420)
      if (this.isCollective && e.type === 'pointerdown') {
        this.dragKnot = Math.round(x * 4)
        svg.setPointerCapture(e.pointerId)
      }
      if (this.isCollective && this.dragKnot !== undefined && svg.hasPointerCapture(e.pointerId)) {
        this.setPitch(root, this.dragKnot, ((99 - point.y) / 77) * pitchLimit)
      } else this.probe(root, x)
    }
    svg.onpointermove = svg.onpointerdown = seek
    svg.onlostpointercapture = () => {
      this.dragKnot = undefined
    }
    this.probe(root, 0.5)
  }
  probe(root: HTMLElement, x: number) {
    const dot = root.querySelector<SVGCircleElement>('.scope .probe-dot')
    if (!dot) return
    const out = this.curve(this.axis, Math.abs(x)),
      px = X(Math.abs(x)),
      py = this.pointY(out)
    dot.setAttribute('cx', String(px))
    dot.setAttribute('cy', String(py))
    $('.scope .probe', root).setAttribute('d', `M50 ${py}H${px}V176`)
    $('#scope-x', root).textContent = Math.round(x * 100) + '%'
    $('#scope-y', root).textContent = this.isCollective
      ? out.toFixed(2) + '°'
      : Math.round(Math.sign(x) * out) + (this.fc ? ' °/s' : '%')
  }
}
