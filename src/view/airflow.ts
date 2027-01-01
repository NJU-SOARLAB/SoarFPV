import { Vector3, type PerspectiveCamera } from 'three'
import { clamp, random } from '../sim/math'
import type { Flight } from '../sim/flight'
import type { Site } from '../world/site'
import { sensorPoint } from './lens'

// Training tracers are wind parcels, not velocities relative to the craft.
// Follow fixed world positions and only reproject them as the pilot rolls.
const warming = '#ffad49',
  sinking = '#5fcaff',
  flow = '#bfeeff'
export const tint = (value: number) => (value > 0.17 ? warming : value < -0.17 ? sinking : flow)
const parcels = 128,
  trailSamples = 180
type Particle = { anchor: Vector3; wind: Vector3; time: number; born: number; life: number }
const v = new Vector3(),
  start = new Vector3(),
  end = new Vector3()

function screen(p: Vector3, camera: PerspectiveCamera, w: number, h: number) {
  p.applyMatrix4(camera.matrixWorldInverse)
  if (p.z > -0.5) return false
  sensorPoint(p.applyMatrix4(camera.projectionMatrix), camera)
  if (Math.abs(p.x) > 0.94 || Math.abs(p.y) > 0.88) return false
  p.x = (1 + p.x) * w * 0.5
  p.y = (1 - p.y) * h * 0.5
  return true
}

export class Airflow {
  private readonly marks: Particle[] = []
  private readonly rand = random(8741)
  private readonly history = new Float32Array(trailSamples * 3)
  private lastTrace = -1
  private count = 0
  private index = 0
  private readonly previous = new Vector3()
  private patch?: HTMLCanvasElement
  private lastTile = -10
  private lastPlane?: Flight
  private lastPlot = -1
  reset() {
    this.lastTrace = -1
    this.count = this.index = 0
    this.lastTile = -10
    this.marks.length = 0
  }
  plot(
    g: CanvasRenderingContext2D,
    site: Site,
    a: Flight,
    camera: PerspectiveCamera,
    w: number,
    h: number,
    world: boolean,
  ) {
    if (a !== this.lastPlane || a.time < this.lastTrace || a.time - this.lastPlot > 0.9) {
      this.reset()
      this.lastPlane = a
    }
    this.lastPlot = a.time
    if (a.time - this.lastTrace >= 0.25) {
      this.lastTrace = a.time
      const i = this.index * 3
      this.history[i] = a.pos.x
      this.history[i + 1] = a.pos.z
      this.history[i + 2] = a.wind.y
      this.index = (this.index + 1) % trailSamples
      this.count = Math.min(trailSamples, this.count + 1)
    }
    if (!world || site.stillAir) return
    const radius = a.f.kind === 'wing' ? 210 : clamp(29 + 3 * a.vel.length(), 34, 112)
    g.save()
    g.shadowColor = 'transparent'
    g.lineCap = 'round'
    g.lineJoin = 'round'
    for (let i = 0; i < parcels; i++) {
      const m = (this.marks[i] ??= { anchor: new Vector3(), wind: new Vector3(), time: -1, born: 0, life: 0 })
      const p = m.anchor,
        wind = m.wind,
        t = a.time
      if (t - m.born >= m.life || p.distanceToSquared(camera.position) > radius ** 2 * 1.2) {
        p.set((this.rand() - 0.5) * 1.82, (this.rand() - 0.5) * 0.77, (this.rand() - 0.5) * 1.82)
          .multiplyScalar(radius)
          .add(camera.position)
        m.life = 3 + this.rand() * 3.5
        m.born = t - this.rand() * m.life
        m.time = t
        site.windAt(p, t, wind)
      }
      if (t - m.time > 0.16) {
        p.addScaledVector(wind, t - m.time)
        site.windAt(p, t, wind)
        m.time = t
      }
      start.copy(p).addScaledVector(wind, t - m.time)
      const magnitude = wind.length()
      if (magnitude < 0.12 || start.y < Math.max(site.height(start.x, start.z), site.water ?? -Infinity) + 0.1)
        continue
      // The interval is a visualization scale. Direction and colour are
      // taken directly from the three-component atmosphere sample.
      end.copy(start).addScaledVector(wind, clamp((radius * 0.056) / magnitude, 0.12, 3.5))
      if (!screen(start, camera, w, h) || !screen(end, camera, w, h)) continue
      const dx = end.x - start.x,
        dy = end.y - start.y
      const n = Math.hypot(dx, dy)
      if (n < 2) continue
      const length = clamp(n, 5, 19)
      const ux = dx / n,
        uy = dy / n
      const x = start.x + length * ux,
        y = start.y + length * uy
      const tip = Math.min(4, length * 0.34)
      const fade = Math.sin(((t - m.born) / m.life) * Math.PI)
      g.globalAlpha = fade * clamp(0.32 + Math.abs(wind.y) * 0.24, 0.32, 0.89)
      g.strokeStyle = tint(wind.y)
      g.lineWidth = Math.abs(wind.y) > 0.5 ? 1.95 : 1.3
      g.beginPath()
      g.moveTo(start.x, start.y)
      g.lineTo(x, y)
      g.lineTo(x - ux * tip - uy * tip * 0.66, y - uy * tip + ux * tip * 0.66)
      g.moveTo(x, y)
      g.lineTo(x - ux * tip + uy * tip * 0.66, y - uy * tip - ux * tip * 0.66)
      g.stroke()
    }
    g.restore()
  }

  radar(g: CanvasRenderingContext2D, site: Site, a: Flight, r: number, scale: number) {
    const n = 25,
      step = (r * 2.36) / (scale * n)
    if (!this.patch) {
      this.patch = document.createElement('canvas')
      this.patch.width = this.patch.height = n
    }
    if (a.time - this.lastTile > 0.5 || this.previous.distanceToSquared(a.pos) > step * step) {
      this.lastTile = a.time
      this.previous.copy(a.pos)
      // Keep the tiny ImageData tile in CPU memory. A GPU-backed source
      // forces a synchronous read for every draw into the 4K software HUD.
      const ctx = this.patch.getContext('2d', { willReadFrequently: true })!
      const image = ctx.createImageData(n, n),
        d = image.data
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const x = a.pos.x + (i - (n >> 1)) * step,
            z = a.pos.z + (j - (n >> 1)) * step
          if (
            Math.abs(x) > site.place.half ||
            Math.abs(z) > site.place.depth ||
            a.pos.y <= Math.max(site.height(x, z), site.water ?? -Infinity)
          )
            continue
          const up = site.air.sample(x, a.pos.y, z, a.time, v).y
          const k = 4 * (j * n + i)
          d[k] = up > 0 ? 255 : 44
          d[k + 1] = up > 0 ? 146 : 159
          d[k + 2] = up > 0 ? 41 : 255
          d[k + 3] = clamp((Math.abs(up) - 0.1) * 0.44) * 177
        }
      ctx.putImageData(image, 0, 0)
    }
    const size = step * scale * n
    g.drawImage(
      this.patch,
      (this.previous.x - a.pos.x) * scale - size * 0.5,
      (this.previous.z - a.pos.z) * scale - size * 0.5,
      size,
      size,
    )
    for (let j = 0; j < this.count; j++) {
      const i = ((this.index + trailSamples - 1 - j) % trailSamples) * 3
      g.globalAlpha = 1 - (0.82 * j) / trailSamples
      g.fillStyle = tint(this.history[i + 2])
      g.fillRect((this.history[i] - a.pos.x) * scale - 1, (this.history[i + 1] - a.pos.z) * scale - 1, 2, 2)
    }
    g.globalAlpha = 1
  }
}
