import { Vector3 } from 'three'
import { clamp, mix } from '../sim/math'
import { WindField, type WeatherProbe } from '../world/weather'
import { isEnglish } from './i18n'

const label = (zh: string, en: string) => (isEnglish() ? en : zh)
const v = new Vector3()
export const verticalTint = (y: number) => (y > 0.15 ? '#ffad5b' : y < -0.15 ? '#62c9ff' : '#eff6fa')
export const signed = (y: number) => (Math.abs(y) < 0.05 ? '0.0' : (y > 0 ? '+' : '−') + Math.abs(y).toFixed(1))
export const compass = (a: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][(Math.round(a / 45) + 8) % 8]
const mono = '"IBM Plex Mono", monospace'
type Arrow = { x: number; y: number; u: number; v: number; colour: string }
type Surface = (x: number, z: number) => number
const canvas = () => document.createElement('canvas')
function drawArrow(g: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, alpha: number) {
  g.globalAlpha = alpha
  const a = Math.atan2(dy, dx),
    n = Math.hypot(dx, dy),
    h = Math.min(4, n * 0.45)
  g.translate(x, y)
  g.rotate(a)
  g.beginPath()
  g.moveTo(-n * 0.5, 0)
  g.lineTo(n * 0.5, 0)
  g.lineTo(n * 0.5 - h, -h * 0.72)
  g.moveTo(n * 0.5, 0)
  g.lineTo(n * 0.5 - h, h * 0.72)
  g.stroke()
  g.rotate(-a)
  g.translate(-x, -y)
}
function text(
  g: CanvasRenderingContext2D,
  txt: string,
  x: number,
  y: number,
  align: CanvasTextAlign = 'left',
  color = '#f4f7fd',
) {
  g.fillStyle = color
  g.strokeStyle = '#0b1118cb'
  g.textAlign = align
  g.lineJoin = 'round'
  g.font = '500 11px ' + mono
  g.lineWidth = 3
  g.strokeText(txt, x, y)
  g.fillText(txt, x, y)
}
function line(g: CanvasRenderingContext2D, x: number, y: number, xx: number, yy: number, colour: string, width = 1) {
  g.lineWidth = width
  g.strokeStyle = colour
  g.beginPath()
  g.moveTo(x, y)
  g.lineTo(xx, yy)
  g.stroke()
}
function context(surface: HTMLCanvasElement, w: number, h: number) {
  const dpr = Math.min(2, devicePixelRatio || 1)
  if (surface.width !== Math.round(w * dpr) || surface.height !== Math.round(h * dpr)) {
    surface.width = Math.round(w * dpr)
    surface.height = Math.round(h * dpr)
  }
  const g = surface.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  return g
}

// The same physical points feed the section, the map and the probe. Cached
// terrain and vector arrows keep the animation independent of field sampling.
export class WindChart {
  private base = canvas()
  private contours = canvas()
  private image = canvas()
  private section = canvas()
  private w = 0
  private h = 0
  private sh = 0
  private scale = 1
  private arrows: Arrow[] = []
  private raf = 0
  private dirty = true
  private last = 0
  private currentZoom = 0
  private mapChanged = true
  private observer: ResizeObserver
  private east = 0
  private south = 0
  private readonly cursor = new Vector3(0, 160, -150)
  private cap = 1200
  private readonly reading: WeatherProbe = { background: 0, slope: 0, thermal: 0, gust: 0, wave: 0 }
  private sample = new Vector3()
  private height: Surface
  constructor(
    private readonly top: HTMLCanvasElement,
    private readonly side: HTMLCanvasElement,
    readonly field: WindField,
    height: Surface,
    private clock: number,
    private readonly plane: Vector3 | undefined,
    private readonly probe: (at: Vector3, wind: Vector3, reading: WeatherProbe, buried: boolean) => void,
    private readonly showRelease = true,
  ) {
    this.height = (x, z) => Math.max(field.place.water ?? -Infinity, height(x, z))
    if (plane) {
      this.east = plane.x
      this.south = plane.z
      this.cursor.set(plane.x, clamp(plane.y, 10, field.place.ceiling - 1), plane.z)
    }
    this.observer = new ResizeObserver(() => this.invalidate(true))
    this.observer.observe(top)
    this.observer.observe(side)
    for (const screen of [top, side]) {
      const section = screen === this.side
      const pick = (ev: PointerEvent) => {
        if (!this.w || !screen.hasPointerCapture(ev.pointerId)) return
        const b = screen.getBoundingClientRect()
        const x = clamp((ev.clientX - b.left) / b.width),
          y = clamp((ev.clientY - b.top) / b.height)
        this.cursor.x = this.east + ((x - 0.5) * this.w) / this.scale
        if (section) this.cursor.y = Math.max(1, Math.round((1 - y) * this.cap))
        else this.cursor.z = this.south + ((y - 0.5) * this.h) / this.scale
        this.clampCursor()
        this.invalidate()
      }
      screen.onpointerdown = (ev) => {
        screen.setPointerCapture(ev.pointerId)
        pick(ev)
      }
      screen.onpointermove = pick
      screen.onkeydown = (ev) => {
        if (ev.key === 'Home') {
          ev.preventDefault()
          this.locate()
          return
        }
        if (!ev.key.startsWith('Arrow')) return
        ev.preventDefault()
        const step = ev.shiftKey ? 100 : 20
        this.cursor.x += step * (Number(ev.key === 'ArrowRight') - Number(ev.key === 'ArrowLeft'))
        const dy = step * (Number(ev.key === 'ArrowDown') - Number(ev.key === 'ArrowUp'))
        if (section) this.cursor.y = clamp(this.cursor.y - dy, 1, this.cap)
        else this.cursor.z += dy
        this.clampCursor()
        this.invalidate()
      }
    }
    this.raf = requestAnimationFrame(this.frame)
  }
  dispose() {
    cancelAnimationFrame(this.raf)
    this.observer.disconnect()
    for (const c of [this.top, this.side]) {
      c.onpointerdown = c.onpointermove = c.onkeydown = null
    }
  }
  private clampCursor() {
    const p = this.field.place
    this.cursor.x = clamp(
      this.cursor.x,
      Math.max(-p.half, this.east - (0.5 * this.w) / this.scale),
      Math.min(p.half, this.east + (0.5 * this.w) / this.scale),
    )
    this.cursor.z = clamp(
      this.cursor.z,
      Math.max(-p.depth, this.south - (0.5 * this.h) / this.scale),
      Math.min(p.depth, this.south + (0.5 * this.h) / this.scale),
    )
  }
  locate() {
    if (!this.plane && !this.showRelease) {
      this.cursor.set(0, 160, -150)
      this.zoom(this.currentZoom)
      return
    }
    const { x, y, z } = this.plane ?? this.field.sailplaneRelease()
    this.cursor.set(x, clamp(y, 1, this.field.place.ceiling), z)
    this.zoom(this.currentZoom)
  }
  presetProbe() {
    if (this.plane) return
    const release = this.field.sailplaneRelease()
    if (release.ridge) {
      this.cursor.set(release.x, release.y, release.z)
      this.zoom(this.currentZoom)
    } else {
      // The first thermal on the practice track is just north of release.
      this.cursor.set(0, this.field.weather.wind >= 5 && !this.field.weather.thermals ? 410 : 160, -150)
      this.zoom(this.currentZoom)
    }
  }
  preview(second: number) {
    this.clock = second
    this.invalidate()
  }
  slice(y: number) {
    this.cursor.y = clamp(y, 1, this.field.place.ceiling)
    this.invalidate()
  }
  zoom(choice: number) {
    this.currentZoom = choice
    this.east = choice === 1 ? this.cursor.x : choice === 2 ? 0 : (this.plane?.x ?? 0)
    this.south = choice === 1 ? this.cursor.z : choice === 2 ? 0 : (this.plane?.z ?? 0)
    this.invalidate(true)
  }
  invalidate(map = false) {
    this.mapChanged ||= map
    this.dirty = true
  }
  private frame = (now: number) => {
    if (this.dirty) {
      const w = this.top.clientWidth,
        h = this.top.clientHeight,
        sh = this.side.clientHeight
      if (w && h && sh) {
        const p = this.field.place
        this.w = w
        this.h = h
        this.sh = sh
        this.scale =
          this.currentZoom === 2
            ? Math.min(w / (2 * p.half), h / (2 * p.depth))
            : w / (this.currentZoom === 1 ? 980 : Math.min(2 * p.half, 3580))
        this.clampCursor()
        if (this.mapChanged) this.land()
        this.paint()
        this.mapChanged = false
        this.dirty = false
        this.last = 0
      }
    }
    if (this.w && (!this.last || (this.arrows.length && now - this.last >= 45))) {
      this.overlay(now)
      this.last = now
    }
    this.raf = requestAnimationFrame(this.frame)
  }
  private eastAt(u: number) {
    return this.east + ((u - 0.5) * this.w) / this.scale
  }
  private southAt(v: number) {
    return this.south + ((v - 0.5) * this.h) / this.scale
  }
  private x(x: number) {
    return this.w * 0.5 + (x - this.east) * this.scale
  }
  private z(z: number) {
    return this.h * 0.5 + (z - this.south) * this.scale
  }
  private outside(x: number, z: number) {
    return Math.abs(x) > this.field.place.half || Math.abs(z) > this.field.place.depth
  }
  private land() {
    const g = this.contours.getContext('2d')!
    const w = (this.contours.width = Math.min(480, Math.ceil(this.w * 0.67))),
      h = (this.contours.height = Math.ceil((this.h * w) / this.w))
    const data = g.createImageData(w, h),
      d = data.data
    const values = new Float32Array(w * h)
    const step = this.w / (w * this.scale)
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = this.eastAt((i + 0.5) / w),
          z = this.southAt((j + 0.5) / h)
        values[j * w + i] = this.outside(x, z) ? NaN : this.height(x, z)
      }
    const interval = this.currentZoom === 1 ? 15 : 45
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i,
          o = k * 4,
          y = values[k]
        if (!Number.isFinite(y)) continue
        const l = i && Number.isFinite(values[k - 1]) ? values[k - 1] : y
        const t = j && Number.isFinite(values[k - w]) ? values[k - w] : y
        const grade = clamp((2 * y - l - t) / step, -1, 1)
        const contrast =
          17 * grade +
          (Math.floor(y / interval) !== Math.floor(l / interval) ||
          Math.floor(y / interval) !== Math.floor(t / interval)
            ? 16
            : 0)
        const slope = clamp((y + 20) / 550)
        const water = y === (this.field.place.water ?? -Infinity)
        d[o] = water ? 12 : mix(28, 68, slope) + contrast
        d[o + 1] = water ? 50 : mix(54, 76, slope) + contrast
        d[o + 2] = water ? 76 : mix(58, 73, slope) + contrast
        d[o + 3] = 255
      }
    g.putImageData(data, 0, 0)
  }
  private heat(g: CanvasRenderingContext2D, section: boolean) {
    const rows = section ? 38 : Math.round((112 * this.h) / this.w)
    const width = (this.image.width = 112)
    const z = this.cursor.z
    this.image.height = rows
    const grid = this.image.getContext('2d')!,
      data = grid.createImageData(width, rows)
    const heights = section
      ? Array.from({ length: width }, (_, i) => this.height(this.eastAt((i + 0.5) / width), z))
      : null
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < width; i++) {
        const x = this.eastAt((i + 0.5) / width),
          south = section ? z : this.southAt((j + 0.5) / rows)
        const y = section ? (1 - (j + 0.5) / rows) * this.cap : this.cursor.y
        if (this.outside(x, south)) continue
        const ground = heights ? heights[i] : this.height(x, south)
        const o = 4 * (j * width + i),
          d = data.data
        if (y < ground) {
          d[o] = 22
          d[o + 1] = 24
          d[o + 2] = 30
          d[o + 3] = section ? 255 : 134
          continue
        }
        const lift = this.field.sample(x, y, south, this.clock, v).y
        const strength = clamp(Math.abs(lift) / 3.8)
        if (lift > 0) {
          d[o] = 255
          d[o + 1] = 107 + 125 * strength
          d[o + 2] = 61 + 32 * strength
        } else {
          d[o] = 44 + 20 * strength
          d[o + 1] = 136 + 80 * strength
          d[o + 2] = 255
        }
        d[o + 3] = 232 * Math.sqrt(strength)
      }
    grid.putImageData(data, 0, 0)
    g.drawImage(this.image, 0, 0, this.w, section ? this.sh : this.h)
  }
  private paint() {
    const { w, h, sh, field } = this
    const g = context(this.base, w, h)
    const { x, y, z } = this.cursor
    g.fillStyle = '#0e171e'
    g.fillRect(0, 0, w, h)
    g.drawImage(this.contours, 0, 0, w, h)
    this.heat(g, false)
    const spacing = this.currentZoom === 1 ? 100 : this.currentZoom === 2 ? 1000 : 500
    const step = spacing * this.scale
    for (let i = this.x(0) % step; i < w; i += step) line(g, i, 0, i, h, '#dcf4ff18')
    for (let j = this.z(0) % step; j < h; j += step) line(g, 0, j, w, j, '#dcf4ff18')
    const len = field.place.id === 'meadow' ? 480 : 310
    const cx = this.x(0),
      cz = this.z(0),
      runway = len * this.scale * 0.5
    line(g, cx, cz - runway, cx, cz + runway, '#0e1922', 6)
    line(g, cx, cz - runway, cx, cz + runway, '#fcfcf5', 3)
    text(g, 'RWY', cx + 9, cz + runway + 2)
    this.arrows = []
    if (!field.calm) {
      for (let j = 21; j < h - 7; j += 32)
        for (let i = 18 + (Math.floor(j / 32) % 2) * 13; i < w - 7; i += 34) {
          const ex = this.eastAt(i / w),
            sz = this.southAt(j / h)
          if (this.outside(ex, sz) || this.height(ex, sz) > y) continue
          field.sample(ex, y, sz, this.clock, v)
          const n = Math.hypot(v.x, v.z)
          if (n < 0.05) continue
          const mul = clamp(8 + 1.26 * n, 8, 20) / n
          this.arrows.push({
            x: i,
            y: j,
            u: v.x * mul,
            v: v.z * mul,
            colour: Math.abs(v.y) > 2 ? '#18222d' : '#e4faff',
          })
        }
    }
    g.setLineDash([5, 4])
    line(g, 0, this.z(z), w, this.z(z), '#fbfff486')
    g.setLineDash([])
    text(g, 'N', 18, 19, 'center')
    g.strokeStyle = '#ffffff'
    g.lineWidth = 1.3
    drawArrow(g, 18, 33, 0, -14, 1)
    const unit = step > 120 ? 0.5 : 1
    line(g, 14, h - 14, 14 + step * unit, h - 14, '#e7eff6', 2)
    text(g, spacing * unit + ' m', 14, h - 22)
    const point =
      this.plane ?? (this.showRelease && field.place.id === 'meadow' ? field.sailplaneRelease() : undefined)
    if (point) {
      const mx = this.x(point.x),
        mz = this.z(point.z)
      if (mx >= 0 && mx <= w && mz >= 0 && mz <= h) {
        const right = mx > w - 74
        g.beginPath()
        g.arc(mx, mz, 5, 0, Math.PI * 2)
        g.fillStyle = '#d4fa3a'
        g.fill()
        g.strokeStyle = '#0c1419'
        g.lineWidth = 1.6
        g.stroke()
        text(
          g,
          this.plane ? label('本机', 'AC') : label('放飞', 'Start'),
          mx + (right ? -12 : 12),
          clamp(mz + (this.plane ? -7 : 4), 15, h - 9),
          right ? 'right' : 'left',
        )
      }
    }
    const q = context(this.section, w, sh)
    const weather = field.weather
    this.cap = Math.min(
      field.place.ceiling,
      Math.max(650, Math.ceil(y / 250) * 250, weather.thermals ? weather.mixingHeight + 125 : 840),
    )
    const screen = (h: number) => sh * (1 - h / this.cap)
    q.fillStyle = '#152531'
    q.fillRect(0, 0, w, sh)
    this.heat(q, true)
    for (const y of [0.25, 0.5, 0.75]) line(q, 0, sh * y, w, sh * y, '#e7eff61c')
    const sx = this.w / 24
    for (let j = 14; j < sh; j += 21)
      for (let i = sx * 0.5; i < w; i += Math.max(22, sx)) {
        const ex = this.eastAt(i / w),
          a = this.cap * (1 - j / sh)
        if (a < this.height(ex, z) || this.outside(ex, z)) continue
        field.sample(ex, a, z, this.clock, v)
        const n = Math.hypot(v.x, v.y)
        if (n < 0.06) continue
        q.strokeStyle = '#e5f4ff'
        q.lineWidth = 1
        drawArrow(q, i, j, (12 * v.x) / n, (-12 * v.y) / n, 0.65)
      }
    q.globalAlpha = 1
    q.beginPath()
    q.moveTo(0, sh)
    for (let i = 0; i <= w; i += 2) {
      const ex = this.eastAt(i / w)
      q.lineTo(i, this.outside(ex, z) ? sh : screen(Math.max(0, this.height(ex, z))))
    }
    q.lineTo(w, sh)
    q.fillStyle = '#0e181f'
    q.fill()
    q.strokeStyle = '#9bb5b1'
    q.stroke()
    q.setLineDash([5, 4])
    if (field.hasClouds) {
      const y = screen(weather.cloudBase)
      line(q, 0, y, w, y, '#e3f6ff83')
      text(q, label('云底 ', 'BASE ') + Math.round(weather.cloudBase) + ' m', w - 10, y - 5, 'right')
    }
    line(q, 0, screen(y), w, screen(y), '#d4fa3aaf')
    q.setLineDash([])
    line(q, this.x(x), 0, this.x(x), sh, '#d4fa3ad9')
    text(q, this.cap + ' m', 9, 15)
    text(q, 'W', 9, sh - 8)
    text(q, 'E', w - 9, sh - 8, 'right')
    text(q, Math.round(y) + ' m', 9, clamp(screen(y) - 5, 29, sh - 21), 'left', '#dbff6a')
    const side = context(this.side, w, sh)
    side.drawImage(this.section, 0, 0, w, sh)
    const below = this.height(x, z) > y
    field.sample(x, y, z, this.clock, this.sample, this.reading)
    this.probe(this.cursor, this.sample, this.reading, below)
  }
  private overlay(time: number) {
    const g = context(this.top, this.w, this.h)
    g.drawImage(this.base, 0, 0, this.w, this.h)
    g.lineWidth = 1.14
    const phase = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.5 : time * 0.0004
    for (const a of this.arrows) {
      const u = (phase + (a.x * 3 + a.y) / 325) % 1
      g.strokeStyle = a.colour
      drawArrow(g, a.x + a.u * (u - 0.5), a.y + a.v * (u - 0.5), a.u, a.v, 0.32 + 0.56 * Math.sin(Math.PI * u))
    }
    g.globalAlpha = 1
    const x = this.x(this.cursor.x),
      y = this.z(this.cursor.z)
    g.beginPath()
    g.arc(x, y, 9, 0, Math.PI * 2)
    g.strokeStyle = '#081114'
    g.lineWidth = 4
    g.stroke()
    g.lineWidth = 2
    g.strokeStyle = '#d4fa3a'
    g.stroke()
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(x, y, 2.5, 0, 2 * Math.PI)
    g.fill()
  }
}
