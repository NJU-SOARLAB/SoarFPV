import type { Sweep } from '../../sim/bench-solver'
import { clamp } from '../../sim/math'
import { pitchLimit } from '../../sim/rates'
import { plotUnit, probeValue } from './labels'

function nice(step: number) {
  if (step < 1e-7) return 1
  const p = 10 ** Math.floor(Math.log10(step))
  const n = [1, 1.2, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10].find((k) => k * p >= step - 1e-9)
  return (n ?? 10) * p
}

// Zero lines always coincide. Channels in the same unit share a single scale.
function scales(s: Sweep, secondary: number, reference?: Sweep) {
  const pitch = s.channels[0] === 'angle'
  const shared = plotUnit(s, 0) === plotUnit(s, secondary)
  const points = reference ? [...s.points, ...reference.points] : s.points
  const ranges = [0, secondary].map((i) => {
    const data = points.filter((p) => !p.untrimmed).map((p) => p.values[i])
    return { hi: Math.max(0, ...data), lo: Math.max(0, ...data.map((v) => -v)) }
  })
  const below = Math.round(4 * Math.max(...ranges.map((r) => r.lo / (r.hi + r.lo || 1))))
  const negative = ranges.some((r) => r.lo > 1e-7)
  const positive = ranges.some((r) => r.hi > 1e-7)
  // Keep the entire editable pitch range reachable, even when every knot has the same sign.
  const zero = pitch ? 2 : negative ? (positive ? clamp(below, 1, 3) : 4) : 0
  const units = ranges.map((r) => nice(Math.max(r.hi / (4 - zero || 1), r.lo / (zero || 1))))
  if (shared) units.fill(Math.max(...units))
  if (pitch) units[0] = pitchLimit / 2
  return { zero, units }
}
const tick = (n: number) =>
  n !== 0 && (Math.abs(n) < 0.001 || Math.abs(n) >= 10000) ? n.toExponential(1) : String(+n.toFixed(3))
const color = ['var(--acid)', 'var(--lab-cyan)']

export class Scope {
  private readonly svg: SVGSVGElement
  private observer: ResizeObserver
  private current?: Sweep
  private stock?: Sweep
  private index = 0
  private secondary = 1
  private x = (_i: number) => 0
  private y = (_v: number, _channel: number) => 0
  private knob?: number
  private drawProbe = () => {}
  constructor(host: HTMLElement, seek: (index: number) => void, setKnot: (k: number, angle: number) => void) {
    this.svg = host.querySelector('svg')!
    this.observer = new ResizeObserver(() => this.draw())
    this.observer.observe(host)
    const move = (e: PointerEvent) => {
      if (
        !this.current ||
        !e.isPrimary ||
        (e.pointerType === 'touch' && e.type !== 'pointerdown' && !this.svg.hasPointerCapture(e.pointerId))
      )
        return
      const last = this.current.points.length - 1
      const rect = this.svg.getBoundingClientRect()
      const px = e.clientX - rect.left,
        py = e.clientY - rect.top
      const position = clamp((px - this.x(0)) / (this.x(last) - this.x(0)))
      if (!Number.isFinite(position)) return
      if (e.type === 'pointerdown') {
        this.svg.setPointerCapture(e.pointerId)
        if (this.current.channels[0] === 'angle') {
          const k = Math.round(position * 4)
          const i = (k * last) / 4
          if (Math.hypot(px - this.x(i), py - this.y(this.current.points[i].values[0], 0)) <= 18) {
            this.knob = k
            seek(i)
            return
          }
        }
      }
      if (this.knob !== undefined && this.svg.hasPointerCapture(e.pointerId)) {
        const angle = (py - this.y(0, 0)) / (this.y(1, 0) - this.y(0, 0))
        if (Number.isFinite(angle)) setKnot(this.knob, angle)
      } else seek(Math.round(position * last))
    }
    this.svg.onpointerdown = move
    this.svg.onpointermove = move
    this.svg.onlostpointercapture = () => {
      this.knob = undefined
    }
  }
  dispose() {
    this.observer.disconnect()
    this.svg.onpointerdown = this.svg.onpointermove = this.svg.onlostpointercapture = null
  }
  update(current: Sweep, stock: Sweep | undefined, index: number, secondary = 1) {
    this.current = current
    this.stock = stock
    this.index = index
    this.secondary = secondary
    this.draw()
  }
  probe(index: number) {
    this.index = index
    this.drawProbe()
  }
  private draw() {
    const s = this.current
    if (!s) return
    const w = this.svg.clientWidth,
      h = this.svg.clientHeight
    if (w < 150 || h < 80) return
    const compact = w < 520
    const L = compact ? 43 : 54,
      R = w - L,
      T = compact ? 20 : 24,
      B = h - 32
    const span = R - L
    const last = s.points.length - 1
    const axis = [0, this.secondary]
    const { units, zero } = scales(s, this.secondary, this.stock)
    const x = (this.x = (i) => L + (span * i) / last)
    const y = (this.y = (v, i) => B - ((B - T) * (zero + v / units[i])) / 4)
    const path = (run: Sweep, j: number) =>
      run.points
        .map((p, i) =>
          p.untrimmed
            ? ''
            : `${i && !run.points[i - 1].untrimmed ? 'L' : 'M'}${x(i).toFixed(2)} ${y(p.values[axis[j]], j).toFixed(2)}`,
        )
        .join('')
    const unitsText = [0, 1]
      .map(
        (j) =>
          `<text fill="${color[j]}" text-anchor="${j ? 'start' : 'end'}" x="${j ? R + 9 : L - 9}" y="11">${plotUnit(s, axis[j])}</text>`,
      )
      .join('')
    let marks = ''
    const count =
      s.variable === 'alpha' ||
      s.variable === 'angularRate' ||
      (s.variable === 'time' && Math.abs(s.points[last].x - 1.5) < 0.001)
        ? compact
          ? 3
          : 6
        : s.variable === 'speed'
          ? compact
            ? 2
            : 5
          : compact
            ? 4
            : 8
    for (let i = 0; i <= count * 2; ++i) {
      const px = x((i * last) / (count * 2))
      marks += `<path class="lab-gridline" opacity="${i % 2 ? 0.42 : 1}" d="M${px} ${T}V${B}"/>`
      if (!(i % 2)) {
        const pxValue = s.points[0].x + ((s.points[last].x - s.points[0].x) * i) / (count * 2)
        const text =
          s.variable === 'time'
            ? +pxValue.toFixed(3) + 's'
            : tick(pxValue) +
              (s.variable === 'alpha' || s.variable === 'beta'
                ? '°'
                : s.variable === 'stick' || s.variable === 'surface'
                  ? '%'
                  : '')
        marks += `<text class="lab-tick" x="${px}" y="${B + 22}" text-anchor="middle">${text}</text>`
      }
    }
    for (let i = 0; i <= 8; ++i) {
      const py = B - ((B - T) * i) / 8
      marks += `<path class="lab-gridline" opacity="${i % 2 ? 0.45 : 1}" d="M${L} ${py}H${R}" ${i === zero * 2 ? 'data-baseline="true"' : ''}/>`
      if (!(i % 2)) {
        for (const j of [0, 1]) {
          marks += `<text fill="${color[j]}" opacity=".9" x="${j ? R + 9 : L - 9}" y="${py + 3.5}" text-anchor="${j ? 'start' : 'end'}">${tick((i / 2 - zero) * units[j])}</text>`
        }
      }
    }
    let areas = ''
    if (s.glide) {
      for (let i = 0; i <= last; i++) {
        if (!s.points[i].untrimmed) continue
        const start = x(Math.max(0, i - 0.5))
        while (i < last && s.points[i + 1].untrimmed) i++
        const end = x(Math.min(last, i + 0.5))
        areas += `<rect data-no-trim x="${start}" y="${T}" width="${end - start}" height="${B - T}" fill="#ff9945" opacity=".12"/>`
      }
    }
    if (s.separation) {
      for (let i = 0; i < last; i++) {
        const sep = s.separation[i]
        if (sep > 0.001)
          areas += `<rect x="${x(i)}" y="${T}" width="${span / last + 0.25}" height="${B - T}" fill="#ff9945" opacity="${(0.12 * sep).toFixed(3)}"/>`
      }
    }
    let traces = ''
    for (const j of [1, 0]) {
      const d = path(s, j)
      const k = axis[j]
      if (
        this.stock &&
        this.stock.points.some(
          (p, i) =>
            !!p.untrimmed !== !!s.points[i].untrimmed || Math.abs(p.values[k] - s.points[i].values[k]) > 1e-6,
        )
      ) {
        traces += `<path d="${path(this.stock, j)}" stroke="${color[j]}" opacity=".63" stroke-width="1.65" stroke-dasharray="5 5"/>`
      }
      traces += `<path data-trace="${s.channels[k]}" d="${d}" stroke="${color[j]}" stroke-width="${j ? 2 : 2.5}"/>`
      if (s.glide) {
        const i = j ? (k === 1 ? s.glide.bestGlide : -1) : s.glide.minSink
        if (i >= 0) {
          const px = x(i),
            py = y(s.points[i].values[j], j)
          traces += `<path data-optimum="${j ? 'bestGlide' : 'minSink'}" stroke="${color[j]}" stroke-dasharray="3 4" d="M${px} ${B}V${py}"/><path fill="${color[j]}" stroke="#10151a" stroke-width="1.5" d="M${px} ${py - 6}l6 6-6 6-6-6Z"/>`
        }
      } else if (!j) areas += `<path d="${d}L${R} ${y(0, j)}H${L}Z" fill="url(#lab-fade)"/>`
    }
    const knots = s.channels[0] === 'angle'
    this.svg.classList.toggle('lab-draggable', knots)
    if (knots)
      for (let i = 0; i <= 4; i++) {
        const index = (i * last) / 4
        traces += `<circle class="lab-knot" cx="${x(index)}" cy="${y(s.points[index].values[0], 0)}" r="6.5" stroke="var(--acid)" stroke-width="2.5" fill="#111b20"/>`
      }
    this.svg.innerHTML = `<defs>
      <linearGradient id="lab-fade" x2="0" y2="1"><stop stop-color="var(--acid)" stop-opacity=".12"/><stop offset="1" stop-color="var(--acid)" stop-opacity=".01"/></linearGradient>
      </defs>${areas}${marks}${unitsText}
      <g fill="none" stroke-linejoin="round" stroke-linecap="round">${traces}</g>
      <g class="lab-cursor">
        <path stroke="#eaf3fc" opacity=".82" stroke-width="1.25" stroke-dasharray="3 3" d="M0 ${T - 3}V${B + 4}"/>
        ${[1, 0].map((j) => `<g><circle fill="${color[j]}" opacity=".19" r="10"/><circle fill="${color[j]}" r="5" stroke="#111b22" stroke-width="2"/></g>`).join('')}
        <rect x="-34" y="${B + 5}" width="68" height="25" rx="4" fill="#e9f2f8"/>
        <text text-anchor="middle" y="${B + 21}" fill="#0c1013"></text>
      </g>`
    const cursor = this.svg.querySelector('.lab-cursor')!
    const labels = this.svg.querySelectorAll<SVGTextElement>('.lab-tick')
    const dots = cursor.querySelectorAll('g')
    const text = cursor.querySelector('text')!
    this.drawProbe = () => {
      const p = s.points[this.index]
      labels.forEach((label, i) => {
        label.style.visibility =
          Math.abs(x(this.index) - x((i * last) / count)) < (compact ? 51 : 57) ? 'hidden' : 'visible'
      })
      cursor.setAttribute('transform', `translate(${x(this.index)},0)`)
      for (const j of [0, 1]) {
        dots[1 - j].setAttribute('visibility', p.untrimmed ? 'hidden' : 'visible')
        dots[1 - j].setAttribute('transform', `translate(0,${y(p.values[axis[j]], j)})`)
      }
      text.textContent = probeValue(s, p.x)
    }
    this.drawProbe()
  }
}
