import { Airflow, tint } from './airflow'
import { beadRadius } from './hover'
import { diagonalRadius, sensorPoint, sensorScale, type LensCamera } from './lens'
import type { FrameQueue } from './frame-queue'
import { ladder, flightPathRay, toBodyHorizontal } from './navigation'
import { climbText, packReading } from '../sim/telemetry'
import { tr } from '../ui/i18n'
import { Vector3, type PerspectiveCamera } from 'three'
import { attitude } from '../sim/aero'
import type { Flight } from '../sim/flight'
import type { Mission } from '../sim/mission'
import { fmtTime } from '../sim/mission'
import type { Site } from '../world/site'
import type { Inputs } from '../sim/input'
import { clamp, DEG } from '../sim/math'
import type { ArenaClient } from '../net/client'
import { colours } from '../ui/lobby'
import { prefs } from '../ui/common'
import { wingspeed, isTiltrotor } from '../sim/fleet'

const lime = '#dbff39',
  cyan = '#70eaff',
  white = '#f3fbff',
  danger = '#ff6748'
const mono = '"IBM Plex Mono",monospace',
  sport = '"Barlow Condensed",sans-serif'
const card = 'rgba(8,16,20,.65)'
const rpmFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const forward = new Vector3(),
  marker = new Vector3(),
  local = new Vector3(),
  trackPoint = new Vector3(),
  other = new Vector3()
const bearings = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
export type HudFrame = {
  ship: Flight
  camera: PerspectiveCamera
  controls: Inputs
  mission?: Mission
  net?: ArenaClient
  timing: FrameQueue
  seconds: number
  hit: number
  damage: number
  gateFx: number
  aiming: boolean
}
export function stall(ship: Flight) {
  const f = ship.f
  return (
    f.kind === 'wing' &&
    (!f.tiltrotor || ship.dyn.nacelle > 0.84) &&
    !ship.dyn.onGround &&
    ship.agl > 0.75 &&
    (ship.dyn.separation > 0.19 || ship.dyn.bodyAir.length() < wingspeed(f) * 1.04)
  )
}
export class Instruments {
  private g!: CanvasRenderingContext2D
  private w = 0
  private h = 0
  private small = false
  private ratio = 1
  private flow = new Airflow()
  private describedAt = -1
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly site: Site,
  ) {}
  resetFlow() {
    this.flow.reset()
    this.describedAt = -1
    this.canvas.removeAttribute('aria-description')
  }
  resize(w: number, h: number) {
    this.w = w
    this.h = h
    this.small = w < 770 || h < 481
    this.ratio = Math.min(devicePixelRatio, 2)
    this.canvas.width = w * this.ratio
    this.canvas.height = h * this.ratio
    // Large transparent surfaces with many small, shadowed glyphs can stall
    // the scene queue. Prefer a CPU-backed 2D surface above four megapixels.
    // Keep normal layer synchronization, every glyph and the full pixel grid.
    const large = this.canvas.width * this.canvas.height > 4 * 1024 * 1024
    this.g ??= this.canvas.getContext('2d', large ? { willReadFrequently: true } : undefined)!
    this.g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
  }
  private txt(
    s: string,
    x: number,
    y: number,
    px = 13,
    c = white,
    align: CanvasTextAlign = 'center',
    font = mono,
    weight = 500,
  ) {
    const g = this.g
    g.textAlign = align
    g.textBaseline = 'middle'
    g.fillStyle = c
    g.font = weight + ' ' + px + 'px ' + font
    g.fillText(s, x, y)
  }
  private rect(x: number, y: number, w: number, h: number, c = card, r = 6) {
    const g = this.g
    g.fillStyle = c
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    g.fill()
  }
  private line(x: number, y: number, x2: number, y2: number, c = white, width = 1.4) {
    const g = this.g
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x2, y2)
    g.strokeStyle = c
    g.lineWidth = width
    g.stroke()
  }
  private circle(x: number, y: number, r: number, c = white, width = 1.45, a = 0, b = Math.PI * 2) {
    const g = this.g
    g.beginPath()
    g.arc(x, y, r, a, b)
    g.strokeStyle = c
    g.lineWidth = width
    g.stroke()
  }
  private frameTime(q: FrameQueue) {
    const w = this.w
    if (this.small || w < 886) {
      const portrait = w < 640 && this.h > 480
      this.txt(
        q.fps.toFixed(0) + ' FPS',
        portrait ? 14 : w - 17,
        portrait ? 171 : this.small ? 122 : 64,
        12,
        lime,
        portrait ? 'left' : 'right',
      )
      return
    }
    const g = this.g
    g.save()
    g.shadowColor = 'transparent'
    const x = w - 273,
      y = 68
    this.rect(x, y - 11, 250, 34, card, 5)
    this.txt(q.internal, x + 10, y + 14, 10, cyan, 'left')
    if (q.gpuMs > 0) this.txt('GPU ' + q.gpuMs.toFixed(2) + ' ms', x + 239, y + 14, 10, white, 'right')
    this.txt(q.fps.toFixed(0) + ' FPS', x + 10, y, 12, lime, 'left')
    this.txt('P95 ' + q.p95.toFixed(1) + ' ms', x + 239, y, 12, white, 'right')
    const start = x + 65,
      end = x + 148
    this.line(start, y + 3, end, y + 3, '#99bfd073', 1)
    g.beginPath()
    for (let i = 0; i < q.size; i++) {
      const px = end - (q.size - i - 1) * 0.689
      const py = y + 8 - Math.min(16, q.interval(i) * 0.3)
      if (i === 0) g.moveTo(px, py)
      else g.lineTo(px, py)
    }
    g.strokeStyle = cyan
    g.lineWidth = 1.25
    g.stroke()
    g.restore()
  }
  private compass(heading: number) {
    // Reserve the upper row for the actual mode bindings and camera
    // controls. On narrow screens use a single heading window.
    if (this.w < 946) {
      const stacked = this.w < 640 && this.h > 480
      const x = stacked ? this.w - 43 : this.w / 2
      const y = stacked ? 54 : this.small ? 23 : 33
      this.rect(x - 23, y - 11, 46, 22, '#0a151ece')
      this.txt(String((Math.round(heading) + 360) % 360).padStart(3, '0') + '°', x, y, 12, lime)
      return
    }
    const g = this.g,
      cx = this.w * 0.5,
      base = this.small ? 21 : 27,
      step = this.small ? 2.05 : 3.22
    const size = this.small ? 36 : 51
    g.save()
    g.translate(cx, base)
    for (let d = Math.floor((heading - size) / 5) * 5; d <= heading + size; d += 5) {
      const x = (d - heading) * step,
        degrees = (d + 720) % 360
      if (Math.abs(x) < 29) continue
      this.line(x, -3, x, d % 15 === 0 ? 6 : 1, white, 1.2)
      if (degrees % 15 === 0) this.txt(degrees % 45 === 0 ? bearings[degrees / 45] : String(degrees), x, 16, 11)
    }
    this.rect(-25, -11, 50, 24, '#0e191bba', 4)
    this.txt(String((Math.round(heading) + 360) % 360).padStart(3, '0') + '°', 0, 1, 14, lime)
    this.line(-4, 17, 0, 21, lime, 2)
    this.line(4, 17, 0, 21, lime, 2)
    g.restore()
  }
  private horizon(roll: number, pitch: number, cam: PerspectiveCamera) {
    const g = this.g
    const span = Math.min(this.w * 0.133, 182)
    const { rotation, at } = ladder(roll, pitch, cam.fov, this.h)
    g.save()
    g.translate(this.w * 0.5, this.h * 0.5)
    g.rotate(rotation)
    g.globalAlpha = 0.87
    const step = this.small ? 30 : 10
    for (let angle = -80; angle <= 80; angle += 10) {
      if (angle % step !== 0) continue
      const flatY = at(angle)
      if (flatY === undefined) continue
      const y =
        flatY *
        sensorScale(
          (2 * Math.hypot(span * 0.66, flatY)) / Math.hypot(this.w, this.h),
          (cam as LensCamera).lensAngle ?? 0,
        )
      if (Math.abs(y) > this.h * 0.355) continue
      for (const sign of [-1, 1]) {
        if (angle === 0) {
          this.line(span * sign, y, span * 0.51 * sign, y, white, 1.55)
          this.line(span * sign, y, span * sign, y + 6, white)
        } else {
          if (angle < 0) g.setLineDash([6, 4])
          this.line(span * sign * 0.76, y, span * 0.49 * sign, y, '#ffffffab', 1.23)
          if (angle < 0) g.setLineDash([])
          this.line(span * sign * 0.49, y, span * sign * 0.49, y + Math.sign(angle) * 3, '#ffffffbd', 1.23)
          if (!this.small) this.txt(String(angle).replace('-', '−'), span * 0.86 * sign, y, 11, '#fffffff1')
        }
      }
    }
    g.restore()
  }
  private flightPath(s: HudFrame) {
    if (prefs.vector === 'off') return
    const state = flightPathRay(s.ship.vel, s.camera, trackPoint, prefs.vector === 'air' ? s.ship.wind : undefined)
    if (state === 'still') return
    const g = this.g
    const r = this.small ? 6 : 9
    const label = prefs.vector === 'air' ? 'AS' : 'GS'
    let x = trackPoint.x * this.w * 0.5,
      y = -trackPoint.y * this.h * 0.5
    g.save()
    g.translate(this.w * 0.5, this.h * 0.5)
    if (state === 'behind') {
      this.rect(-38, this.h * 0.245 - 11, 76, 21, '#07151dd1')
      this.txt(label + ' · ' + tr('向后'), 0, this.h * 0.245, 11, cyan, 'center', 'system-ui', 650)
    } else if (state === 'edge') {
      const f = Math.min(
        (this.w * 0.386) / Math.max(Math.abs(x), 0.001),
        (this.h * 0.305) / Math.max(Math.abs(y), 0.001),
      )
      g.translate(x * f, y * f)
      g.rotate(Math.atan2(y, x))
      this.line(-12, -6, 0, 0, cyan, 2)
      this.line(-12, 6, 0, 0, cyan, 2)
      this.line(-22, 0, -6, 0, cyan, 2)
    } else {
      g.translate(x, y)
      for (const [color, width] of [
        ['#041720db', 4.25],
        [cyan, 2],
      ] as const) {
        this.circle(0, 0, r, color, width)
        this.line(0, -r, 0, -1.93 * r, color, width)
        for (const side of [-1, 1]) this.line(side * r, 0, side * r * 2.45, 0, color, width)
      }
      this.txt(label, 0, r + 9, this.small ? 9 : 10, cyan, 'center', mono, 650)
    }
    g.restore()
  }
  private tape(value: number, unit: string, caption: string, side: -1 | 1) {
    const g = this.g
    const cx = side < 0 ? (this.small ? 43 : 76) : this.w - (this.small ? 43 : 76),
      cy = this.h * 0.5
    const span = this.small ? 45 : 96
    const tick = unit === 'm' ? (value > 80 ? 5 : 1) : 5
    const width = this.small ? 65 : 88
    const decimals = unit === 'm' && value < 99 ? 1 : 0
    g.save()
    g.translate(cx, cy)
    if (!this.small) {
      for (let j = -8; j < 10; j++) {
        const m = (Math.floor(value / tick) + j) * tick,
          dy = ((value - m) * 14) / tick
        if (m < 0 || Math.abs(dy) > span || Math.abs(dy) < 22) continue
        this.line(-36 * side, dy, (m % (5 * tick) === 0 ? -18 : -28) * side, dy, '#ffffffcc', 1.3)
        if (m % (5 * tick) === 0) this.txt(String(m), side * 4, dy, 11)
      }
    }
    this.rect(-width * 0.5, -18, width, 36, card, 5)
    this.txt(value.toFixed(decimals), 0, 0, this.small ? 25 : 29, white, 'center', sport, 700)
    this.txt(
      caption + ' ' + unit,
      0,
      this.small ? 29 : span + 16,
      this.small ? 11 : 13,
      white,
      'center',
      'system-ui',
      650,
    )
    g.restore()
  }
  private tag(
    camera: PerspectiveCamera,
    pos: Vector3,
    label: string,
    colour: string,
    radius: number,
    highlight = true,
    guide?: Flight,
  ) {
    const g = this.g
    local.copy(pos).applyMatrix4(camera.matrixWorldInverse)
    const behind = local.z >= 0
    const projected = marker.copy(pos).project(camera)
    const angularScale = sensorScale(
      diagonalRadius(projected.x, projected.y, camera.aspect),
      (camera as LensCamera).lensAngle ?? 0,
    )
    const m = projected
    m.x *= angularScale
    m.y *= angularScale
    const w = this.w,
      h = this.h
    let x = m.x * w * 0.5,
      y = -m.y * h * 0.5
    if (!Number.isFinite(x + y)) return
    const onScreen = !behind && Math.abs(x) < w * 0.42 && Math.abs(y) < h * 0.37
    if (!onScreen && !highlight) return
    if (behind) {
      x = -x
      y = -y
      if (Math.abs(x) + Math.abs(y) < 2) x = 1
    }
    g.save()
    g.translate(w / 2, h / 2)
    if (!onScreen) {
      const verticalLimit = y < 0 ? Math.max(h * 0.115, Math.min(h * 0.319, h / 2 - 185)) : h * 0.319
      const factor = Math.min((w * 0.382) / Math.max(1, Math.abs(x)), verticalLimit / Math.max(1, Math.abs(y)))
      g.translate(x * factor, y * factor)
      g.rotate(Math.atan2(y, x))
      g.fillStyle = colour
      g.beginPath()
      g.moveTo(11, 0)
      g.lineTo(-7, -8)
      g.lineTo(-3, 0)
      g.lineTo(-7, 8)
      g.closePath()
      g.fill()
    } else {
      g.translate(x, y)
      const px = clamp(
        (radius * h * angularScale) / (Math.max(0.02, -local.z) * Math.tan(0.5 * camera.fov * DEG) * 2),
        9,
        68,
      )
      if (guide && prefs.camera !== 'fpv' && prefs.hud) {
        // The canvas origin is now the bead. Start just outside its rim
        // and stop before the projected fuselage. Use the aircraft's real
        // centre, which moves off the crosshair in chase and ground views.
        const q = trackPoint.copy(guide.pos).applyMatrix4(camera.matrixWorldInverse)
        if (q.z < -camera.near) {
          const size = (guide.f.span * h * camera.projectionMatrix.elements[5]) / (-4 * q.z)
          q.applyMatrix4(camera.projectionMatrix)
          const dx = q.x * w * 0.5 - x,
            dy = -q.y * h * 0.5 - y
          const span = Math.hypot(dx, dy)
          const start = px + 4,
            end = span - clamp(size, 9, 122)
          if (end > start + 14 && Math.abs(q.x) < 1 && Math.abs(q.y) < 1) {
            g.save()
            g.rotate(Math.atan2(dy, dx))
            g.setLineDash([6, 5])
            this.line(start, 0, end, 0, '#04111ecc', 3.5)
            this.line(start, 0, end, 0, colour, 1.55)
            g.restore()
          }
        }
      }
      if (highlight) {
        this.line(-5, -px - 23, 0, -px - 16, colour, 2.6)
        this.line(5, -px - 23, 0, -px - 16, colour, 2.6)
        const width = label.length * 7.3 + 22
        // Keep the range readout clear of the reticle on final approach.
        const offset = Math.abs(x) < width * 0.58 && Math.abs(y - px - 36) < 30 ? -y - 45 : -px - 36
        // Just after lift-off the target can sit below the lesson panel.
        // Move its tag to the side instead of hiding it behind the panel.
        const side = guide && Math.abs(x) < 243 && h * 0.5 + y + offset < 176 && w > 340
        const leftPanel = h > 480 && h <= 810 && w > 770
        const tx = side ? (!leftPanel && x - px - width - 12 > -w * 0.44 ? -1 : 1) * (px + width * 0.5 + 12) : 0
        const ty = side ? 0 : offset
        this.rect(tx - width * 0.5, ty - 10, width, 20, '#081216ce', 4)
        this.txt(label, tx, ty, 12, colour)
      } else {
        this.circle(0, 0, px, colour, 1.4)
        this.txt(label, 0, -px - 12, 11, colour)
      }
    }
    g.restore()
  }
  private liftInstrument(a: Flight) {
    const glider = a.f.kind === 'wing' && a.f.sailplane
    if (Math.abs(a.time - this.describedAt) > 0.25) {
      this.describedAt = a.time
      this.canvas.setAttribute(
        'aria-description',
        (glider ? 'TE ' + climbText(a.vario.rate) + ' · ' : '') +
          tr('气流') +
          ' ' +
          climbText(a.wind.y) +
          ' · ' +
          tr('离地') +
          ' ' +
          Math.round(a.agl) +
          ' m',
      )
    }
    const energy = glider ? a.vario.rate : a.vel.y
    const x = this.small ? 14 : 30
    const y = this.small ? (this.h < 480 ? 100 : 128) : 105
    const g = this.g
    g.save()
    g.shadowColor = 'transparent'
    if (this.small) {
      this.rect(x, y, 147, 23, card, 4)
      this.txt((glider ? 'TE ' : 'V/S ') + climbText(energy).split(' ')[0], x + 7, y + 12, 11, tint(energy), 'left')
      this.txt('AIR ' + climbText(a.wind.y).split(' ')[0], x + 75, y + 12, 11, tint(a.wind.y), 'left')
    } else {
      const mid = x + 90
      this.rect(x, y, 181, 68, '#08131bd6', 7)
      this.txt(glider ? 'TE' : 'V/S', x + 10, y + 16, 12, white, 'left')
      this.txt(climbText(energy), x + 170, y + 16, 16, tint(energy), 'right')
      this.line(x + 10, y + 34, x + 171, y + 34, '#a1bcc844', 4)
      const end = mid + clamp(energy / 5, -1, 1) * 80
      this.line(mid, y + 34, end, y + 34, tint(energy), 4)
      for (let j = -5; j <= 5; j++) {
        const dx = mid + j * 16
        this.line(dx, y + 30, dx, y + (j ? 38 : 40), j ? '#dfefff85' : white, 0.9)
      }
      this.txt(tr('气流') + ' ↑', x + 10, y + 52, 12, white, 'left', 'system-ui')
      this.txt(climbText(a.wind.y), x + 170, y + 52, 13, tint(a.wind.y), 'right')
    }
    g.restore()
  }
  private radar(s: HudFrame, heading: number) {
    const g = this.g,
      a = s.ship
    const r = this.small ? 31 : 61,
      x = this.w - r - (this.small ? 15 : 33),
      y = this.small ? (this.w < 640 ? 193 : s.mission?.mode === 'school' ? 153 : 103) : r + 94
    if (this.small && (s.controls.device === 'touch' || this.h <= 480)) return
    const school =
      s.mission?.mode === 'school' &&
      s.mission.task &&
      (a.f.kind !== 'wing' || s.mission.task.stage === 'rise' || s.mission.task.stage === 'settle')
        ? s.mission.task
        : undefined
    if (school) {
      // Top-down plot in the aircraft's heading frame. The goal and the
      // capture circle are at the same scale, even at the first vertical climb.
      const dx = school.goal.x - a.pos.x,
        dz = school.goal.z - a.pos.z
      const e = toBodyHorizontal(dx, dz, heading)
      const metres = Math.max(school.radius * 2.6, Math.ceil(Math.hypot(dx, dz) + school.radius + 0.4))
      const scale = r / metres
      g.save()
      g.translate(x, y)
      this.circle(0, 0, r, '#8eb3c690', 1)
      g.fillStyle = '#09171fde'
      g.fill()
      this.line(-r, 0, r, 0, '#accada42', 1)
      this.line(0, -r, 0, r, '#accada42', 1)
      this.circle(0, 0, r * 0.54, '#accada45', 0.9)
      const gx = e.right * scale,
        gy = -e.forward * scale
      this.circle(gx, gy, school.radius * scale, cyan, 1.6)
      g.fillStyle = '#45dafe30'
      g.fill()
      this.circle(gx, gy, 2.4, cyan, 2)
      if (Math.hypot(gx, gy) > 9) {
        g.setLineDash([3, 4])
        this.line(0, 0, gx, gy, cyan, 1.1)
        g.setLineDash([])
      }
      this.line(-5, 5, 0, -6, lime, 2.6)
      this.line(5, 5, 0, -6, lime, 2.6)
      if (!this.small) this.txt('±' + metres.toFixed(1) + ' m', 0, r - 12, 10, white)
      g.restore()
      return
    }
    const scale = r / (this.site.indoor ? 57 : a.f.kind === 'wing' ? 640 : 173)
    g.save()
    g.translate(x, y)
    g.shadowColor = 'transparent'
    this.circle(0, 0, r, '#edf6ff83', 1)
    g.fillStyle = '#08151580'
    g.fill()
    g.clip()
    this.circle(0, 0, r * 0.5, '#ffffff50', 0.7)
    this.line(-r, 0, r, 0, '#ffffff29', 1)
    this.line(0, -r, 0, r, '#ffffff29', 1)
    g.save()
    g.rotate(-heading)
    if (prefs.airflow && !this.site.stillAir) this.flow.radar(g, this.site, a, r, scale)
    this.txt('N', 0, -r + 8, 10, white)
    g.translate(-a.pos.x * scale, -a.pos.z * scale)
    if (this.site.indoor) {
      g.strokeStyle = '#b0d1dcab'
      g.lineWidth = 1.6
      g.strokeRect(
        -this.site.place.half * scale,
        -this.site.place.depth * scale,
        2 * this.site.place.half * scale,
        2 * this.site.place.depth * scale,
      )
    } else {
      const [width, length] = this.site.place.id === 'meadow' ? [22, 480] : [16, 310]
      this.rect(-width * 0.5 * scale, -length * 0.5 * scale, scale * width, scale * length, '#c1d6e14d', 0)
    }
    if (this.site.activeCourse) {
      const gates = this.site.gates,
        i = s.mission?.index ?? s.net?.me?.next
      for (const [j, t] of gates.entries()) {
        const b = gates[(j + 1) % gates.length].center
        this.line(t.center.x * scale, t.center.z * scale, b.x * scale, b.z * scale, '#ffffff75', 1)
        this.circle(t.center.x * scale, t.center.z * scale, j === i ? 3.6 : 1.5, j === i ? lime : cyan, 1.8)
      }
    }
    if (s.mission?.mode === 'school' && s.mission.objective) {
      const p = s.mission.objective
      this.circle(p.x * scale, p.z * scale, 4, cyan, 2.7)
    }
    if (s.mission?.mode === 'target')
      for (const t of s.mission.targets) if (!t.done) this.circle(t.p.x * scale, t.p.z * scale, 2.1, '#ffa03e', 1.8)
    for (const p of s.net?.state?.players ?? []) {
      if (p.id === s.net!.id || p.respawn > 0) continue
      this.circle(p.pose.p[0] * scale, p.pose.p[2] * scale, 3, colours[p.slot], 3)
    }
    g.restore()
    g.fillStyle = lime
    g.beginPath()
    g.moveTo(0, -7)
    g.lineTo(5, 6)
    g.lineTo(0, 4)
    g.lineTo(-5, 6)
    g.fill()
    g.restore()
  }
  private sticks(s: HudFrame) {
    const controls = s.controls.stick
    const y = this.h - 67
    for (const side of [-1, 1]) {
      const x = this.w / 2 + side * 35
      const a = side < 0 ? controls.yaw : controls.roll
      const b = side < 0 ? 1 - 2 * controls.throttle : controls.pitch
      this.rect(x - 28, y - 28, 56, 56, '#06121659', 7)
      this.line(x, y - 23, x, y + 23, '#ffffff66', 1)
      this.line(x - 23, y, x + 23, y, '#ffffff66', 1)
      this.circle(x + a * 21, y + b * 21, 3.6, lime, 3)
    }
  }
  draw(s: HudFrame) {
    const g = this.g,
      a = s.ship,
      p = a.pos,
      cam = s.camera,
      d = a.dyn
    const w = this.w,
      h = this.h,
      small = this.small,
      net = s.net,
      me = net?.me
    const fpv = prefs.camera === 'fpv'
    g.clearRect(0, 0, w, h)
    if (s.damage > 0) {
      const flare = g.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, Math.hypot(w, h) * 0.54)
      flare.addColorStop(0, '#ff000000')
      flare.addColorStop(1, 'rgba(255,48,22,' + Math.min(0.9, s.damage * 1.7) + ')')
      g.fillStyle = flare
      g.fillRect(0, 0, w, h)
    }
    g.save()
    g.shadowColor = '#000b'
    g.shadowOffsetY = 1
    g.shadowBlur = 3
    const attitudeNow = attitude(a.q)
    if (prefs.hud) {
      if (!this.site.indoor && !me?.respawn) {
        const flow = prefs.airflow && !this.site.stillAir
        if (flow) this.flow.plot(g, this.site, a, cam, w, h, prefs.camera !== 'pilot')
        if ((flow || (a.f.kind === 'wing' && a.f.sailplane)) && s.mission?.mode === 'free') this.liftInstrument(a)
      }
      this.compass(attitudeNow.heading / DEG)
      if (fpv) {
        const angles = attitude(cam.quaternion)
        if (!s.aiming) this.horizon(angles.roll, angles.pitch, cam)
        this.flightPath(s)
      }
      this.tape(d.bodyAir.length() * 3.6, 'km/h', tr('空速'), -1)
      this.tape(Math.max(0, a.agl), 'm', tr('离地'), 1)
      if (!small || s.controls.device !== 'touch') {
        const left = small ? 14 : 34,
          base = h - (small ? 19 : 33)
        const pct = Math.round(s.controls.stick.throttle * 100)
        if (!small) {
          g.save()
          g.shadowColor = 'transparent'
          this.rect(left - 13, base - 74, 244, 82, '#0813198c', 7)
          this.rect(w - left - 231, base - 74, 244, 82, '#0813198c', 7)
          g.restore()
          this.txt(
            'GS ' + (Math.hypot(a.vel.x, a.vel.z) * 3.6).toFixed(0) + ' km/h',
            left,
            base - 57,
            13,
            white,
            'left',
          )
          const wind = Math.hypot(a.wind.x, a.wind.z)
          if (wind > 0.1) {
            const angle = Math.atan2(a.wind.x, -a.wind.z) - attitudeNow.heading
            g.save()
            g.translate(left + 128, base - 57)
            g.rotate(angle)
            this.line(0, -6, 0, 6, cyan, 1.6)
            this.line(-3, -2, 0, -6, cyan)
            this.line(3, -2, 0, -6, cyan)
            g.restore()
            this.txt(wind.toFixed(1) + ' m/s', left + 142, base - 57, 13, cyan, 'left')
          } else this.txt(d.load.toFixed(1) + ' G', left + 121, base - 57, 13, white, 'left')
        }
        this.txt(a.f.kind === 'heli' ? 'COL' : 'THR', left, base - (small ? 26 : 32), 12, white, 'left')
        this.txt(pct + '%', left + 37, base - (small ? 26 : 32), small ? 17 : 22, lime, 'left', sport, 700)
        g.save()
        g.shadowColor = 'transparent'
        for (let i = 0; i < 20; i++) {
          g.fillStyle = i < pct / 5 ? lime : '#ffffff55'
          g.fillRect(left + 5 * i, base - 12, 3.6, 10)
        }
        g.restore()
        if (!small) {
          this.txt(rpmFormat.format(d.rotor * a.f.maxRPM) + ' rpm', left + 121, base - 31, 14, white, 'left')
          this.txt(
            a.f.kind === 'wing'
              ? isTiltrotor(a.f) && d.nacelle < 0.999
                ? 'TILT ' + Math.round(d.nacelle * 90) + '°'
                : 'AoA ' + (d.alpha / DEG).toFixed(1) + '°'
              : a.f.kind === 'heli'
                ? 'COL ' + Math.round(d.collective * 100) + '%'
                : Math.round(d.power) + ' W',
            left + 121,
            base - 6,
            13,
            white,
            'left',
          )
          this.sticks(s)
        }
        const right = w - left
        this.txt(
          (a.f.cells ? 'BAT ' : 'FUEL ') + Math.round(d.energy * 100) + '%',
          right,
          base - 32,
          small ? 13 : 15,
          d.energy > 0.2 ? lime : danger,
          'right',
        )
        this.txt(climbText(a.vel.y), right, base - 6, small ? 12 : 14, white, 'right')
        if (!small) {
          const pack = packReading(a.f, d.energy, d.power, a.phase !== 'off')
          if (pack) {
            this.txt(pack.voltage.toFixed(1) + ' V', right, base - 57, 14, white, 'right')
            this.txt(pack.current.toFixed(1) + ' A', right - 117, base - 57, 14, white, 'right')
          } else {
            this.txt(Math.round(d.fuelFlow) + ' mL/min', right, base - 57, 14, white, 'right')
            this.txt('EGT ' + Math.round(d.egt) + '°C', right - 117, base - 57, 14, white, 'right')
          }
          this.txt(fmtTime(s.seconds), right - 117, base - 32, 15, white, 'right')
          this.txt(
            'HOME ' +
              Math.round(
                Math.hypot(
                  p.x,
                  p.z - (this.site.indoor ? this.site.place.depth - 5 : a.f.kind === 'wing' ? 127 : 32),
                ),
              ) +
              ' m',
            right - 117,
            base - 6,
            13,
            white,
            'right',
          )
        }
      }
      if (a.flown || s.aiming || this.site.activeCourse) this.radar(s, attitudeNow.heading)
    }
    const goal =
      s.mission?.objective ?? (net?.state?.mode === 'race' && me ? this.site.gates[me.next]?.center : undefined)
    if (goal) {
      const school = s.mission?.mode === 'school'
      const hover = s.mission?.hoverTarget
      const n = s.mission?.index ?? me?.next ?? 0
      const dist = school ? p.distanceTo(goal).toFixed(1) : Math.round(p.distanceTo(goal))
      this.tag(
        cam,
        goal,
        (n + 1).toString().padStart(2, '0') + '  ·  ' + dist + ' m',
        school && !(hover && s.mission!.hold > 0) ? cyan : lime,
        hover
          ? beadRadius
          : school
            ? s.mission!.task.radius
            : s.mission?.mode === 'target'
              ? 1
              : (this.site.gates[n]?.radius ?? 1),
        true,
        hover ? a : undefined,
      )
    }
    for (const player of net?.state?.players ?? []) {
      if (player.id === net!.id || player.respawn > 0) continue
      const location = other.fromArray(player.pose.p)
      this.tag(
        cam,
        location,
        player.alias + '  ' + Math.round(p.distanceTo(location)) + ' m',
        colours[player.slot],
        a.f.span,
        false,
      )
    }
    if (s.aiming || (fpv && prefs.hud)) {
      const aim = forward.set(0, 0, -1).applyQuaternion(a.q)
      const point = sensorPoint(aim.multiplyScalar(100).add(p).project(cam), cam)
      const cx = s.aiming ? (point.x + 1) * 0.5 * w : w * 0.5,
        cy = s.aiming ? (1 - point.y) * 0.5 * h : h * 0.5
      if (s.aiming) this.circle(cx, cy, 12, s.hit > 0 ? danger : white)
      for (let i = 0; i < 4; i++) {
        const a1 = (i * Math.PI) / 2 + (s.hit > 0 ? 0.785 : 0)
        const len = s.aiming ? 18 : 10
        this.line(
          cx + Math.cos(a1) * 4,
          cy + Math.sin(a1) * 4,
          cx + Math.cos(a1) * len,
          cy + Math.sin(a1) * len,
          s.hit > 0 ? danger : white,
          1.65,
        )
      }
      this.circle(cx, cy, 0.9, lime, 2)
    }
    const warnGear = d.gear < 1 && a.agl < 5 && !d.onGround && a.vel.y < -0.44
    if (stall(a) || d.energy < 0.12 || warnGear) {
      const y = h * 0.275
      this.rect(w / 2 - 77, y - 17, 154, 34, '#9c2712d9')
      this.txt(
        stall(a)
          ? tr('失速警告 · 压低机头')
          : warnGear
            ? tr('起落架未锁定')
            : a.f.cells
              ? tr('低电量')
              : tr('燃油不足'),
        w / 2,
        y,
        14,
        white,
        'center',
        'system-ui',
        700,
      )
    }
    if (s.gateFx > 0) {
      // The range and flight path marker live above the reticle. Confirm
      // passes below it, leaving the next gate readable during rapid turns.
      const confirmY = h * (small ? 0.655 : 0.674)
      g.globalAlpha = clamp(s.gateFx * 2.5)
      this.rect(w * 0.5 - 49, confirmY - 15, 98, 30, '#081319b8', 6)
      this.txt(
        '✓  ' + (s.mission?.mode === 'target' ? tr('命中') : tr('通过')),
        w * 0.5,
        confirmY,
        small ? 14 : 17,
        lime,
        'center',
        'system-ui',
        700,
      )
      g.globalAlpha = 1
    }
    if (prefs.fps && s.timing.fps > 0) this.frameTime(s.timing)
    g.restore()
  }
}
