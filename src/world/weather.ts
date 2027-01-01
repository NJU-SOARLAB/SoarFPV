import { Windbreaks } from './shelter'
import type { Prop } from './objects'
import { meadowCrest, meadowThermals } from './meadow'
import { clamp, DEG, mix, random, smooth } from '../sim/math'
import type { Vector3 } from 'three'
import type { Locale } from './terrain'

// Horizontal vectors point DOWNWIND. 0 degrees points north (-Z), 90 east (+X).
// wind and turbulence are in m/s at the 10 m reference height. The two
// cloud-layer heights share the field datum, not the changing ground altitude.
export type Weather = {
  wind: number
  windDirection: number
  turbulence: number
  shear: number
  thermals: number
  mixingHeight: number
  cloudBase: number
  terrainLift: number
  mountainWave: number
}
export const still: Weather = {
  wind: 0,
  windDirection: 65,
  turbulence: 0,
  shear: 100,
  thermals: 0,
  mixingHeight: 920,
  cloudBase: 700,
  terrainLift: 100,
  mountainWave: 0,
}
export const forecasts = {
  calm: { ...still },
  circuit: { ...still, wind: 2.5, windDirection: 170, turbulence: 0.22 },
  cumulus: {
    ...still,
    wind: 1,
    windDirection: 90,
    turbulence: 0.21,
    thermals: 3.6,
    mixingHeight: 975,
    cloudBase: 675,
  },
  blue: {
    ...still,
    wind: 2.5,
    windDirection: 115,
    turbulence: 0.46,
    thermals: 4.5,
    mixingHeight: 1125,
    cloudBase: 1575,
  },
  ridge: { ...still, wind: 6.7, windDirection: 90, turbulence: 0.47, shear: 75, terrainLift: 115 },
  wave: { ...still, wind: 9.5, windDirection: 90, turbulence: 0.48, shear: 80, mountainWave: 100 },
} as const
export type Forecast = keyof typeof forecasts
// Lower limits and representative 10 m winds for the Beaufort buttons.
export const windBands = [0, 0.3, 1.6, 3.4, 5.5, 8, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7]
export const windChoices = [0, 1, 2.5, 4.4, 6.7, 9.4, 12.3]
export function beaufort(speed: number) {
  let n = 0
  while (n < windBands.length - 1 && speed >= windBands[n + 1]) n++
  return n
}
export function conditions(input: Partial<Weather> = {}): Weather {
  const valid = (k: keyof Weather, min: number, max: number) => {
    const x = input[k]
    return typeof x === 'number' && Number.isFinite(x) ? clamp(x, min, max) : still[k]
  }
  return {
    wind: valid('wind', 0, 16),
    windDirection: valid('windDirection', 0, 360) % 360,
    turbulence: valid('turbulence', 0, 3),
    shear: valid('shear', 0, 150),
    thermals: valid('thermals', 0, 6),
    mixingHeight: valid('mixingHeight', 300, 2100),
    cloudBase: valid('cloudBase', 200, 2400),
    terrainLift: valid('terrainLift', 0, 150),
    mountainWave: valid('mountainWave', 0, 150),
  }
}

const fields = Object.keys(still) as (keyof Weather)[]
export function sameWeather(a: Readonly<Weather>, b: Readonly<Weather>) {
  return a === b || fields.every((key) => a[key] === b[key])
}

// Wire values must already be complete, bounded and canonical. Local
// preferences may instead be partial or come from an older release.
export function validWeather(input: unknown): input is Weather {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== fields.length)
    return false
  const w = input as Weather
  return fields.every((key) => Object.hasOwn(input, key) && Number.isFinite(w[key])) && sameWeather(w, conditions(w))
}

export function siteWeather(place: Pick<Locale, 'indoor' | 'night'>, input: Partial<Weather>): Weather {
  if (place.indoor) return { ...still }
  const weather = conditions(input)
  if (place.night) weather.thermals = 0
  return weather
}

export type WeatherProbe = { background: number; thermal: number; slope: number; wave: number; gust: number }
export type Thermal = {
  x: number
  z: number
  base: number
  seed: number
  factor: number
  phase: number
  period: number
  width: number
}
export type Plume = { x: number; z: number; radius: number; lift: number }
export const plume = (): Plume => ({ x: 0, z: 0, radius: 0, lift: 0 })

// Thermal profile inspired by Allen's convective boundary layer model.
// The two Gaussians have equal integrals over a horizontal plane. A wide
// compensating ring therefore surrounds each core even on windless days.
export function thermalProfile(r2: number) {
  return r2 > 40 ? 0 : (Math.exp(-r2) - 0.25 * Math.exp(-0.25 * r2)) * (4 / 3)
}
export function layerStrength(level: number) {
  return level <= 0 || level >= 1 ? 0 : 2.13 * Math.cbrt(level) * (1 - 0.88 * level) * (1 - smooth(0.79, 1, level))
}

// A frozen, advected 3D spectrum with a slow independent evolution per mode.
// The amplitude per logarithmic wavelength band scales as length^(1/3).
// Polarizations are perpendicular to the wave vectors. No mutable random
// generator or per-frame filters, so the wings and an instrument can sample
// the same parcel in any order, at any frame rate.
function eddySpectrum() {
  const rnd = random(0x10761d)
  let variance = 0
  const modes = Array.from({ length: 24 }, (_, i) => {
    const wavelength = 154 * 2 ** (-i / 3.4)
    const k = (2 * Math.PI) / wavelength
    const a = rnd() * Math.PI * 2,
      b = (rnd() - 0.5) * 2.08,
      c = rnd() * Math.PI * 2
    const u = Math.cos(a),
      v = Math.sin(a),
      h = Math.cos(b),
      l = Math.sin(b)
    const horizontal = Math.cos(c),
      vertical = Math.sin(c) * 0.85
    const amp = Math.cbrt(wavelength)
    const x = amp * (-v * horizontal - u * l * vertical)
    const z = amp * (u * horizontal - v * l * vertical)
    const y = amp * h * vertical
    variance += (x * x + y * y + z * z) / 2
    return {
      x,
      y,
      z,
      kx: k * u * h,
      ky: k * l,
      kz: k * v * h,
      phase: rnd() * 2 * Math.PI,
      omega: ((rnd() - 0.5) * 4) / Math.cbrt(wavelength),
    }
  })
  const normal = 1 / Math.sqrt(variance)
  for (const m of modes) {
    m.x *= normal
    m.y *= normal
    m.z *= normal
  }
  return modes
}
const eddies = eddySpectrum()

// A low-pass terrain surface for the airflow. A small ditch, one DEM cell
// or a runway seam must not launch an aircraft. The collision surface stays
// full resolution. Cache vertices lazily so calm, indoor and server flights
// don't pay for a wind map.
class Relief {
  private data?: Float32Array
  private readonly nx: number
  private readonly nz: number
  constructor(
    private readonly place: Locale,
    readonly height: (x: number, z: number) => number,
  ) {
    this.nx = Math.ceil(place.half / 24) * 2 + 3
    this.nz = Math.ceil(place.depth / 24) * 2 + 3
  }
  private at(i: number, j: number) {
    const k = j * this.nx + i
    const data = (this.data ??= new Float32Array(this.nx * this.nz).fill(NaN))
    if (!Number.isNaN(data[k])) return data[k]
    const h = this.height((i - (this.nx >> 1)) * 24, (j - (this.nz >> 1)) * 24)
    // The first visitor and every later sample must see the same rounding.
    // A viewer may have visited the cell on its map before the host flies it.
    data[k] = Math.max(this.place.water ?? -Infinity, h)
    return data[k]
  }
  sample(x: number, z: number) {
    const X = clamp(x / 24 + (this.nx >> 1), 0, this.nx - 1.00001)
    const Z = clamp(z / 24 + (this.nz >> 1), 0, this.nz - 1.00001)
    const i = X | 0,
      j = Z | 0
    return mix(
      mix(this.at(i, j), this.at(i + 1, j), X - i),
      mix(this.at(i, j + 1), this.at(i + 1, j + 1), X - i),
      Z - j,
    )
  }
}

export class WindField {
  private readonly relief: Relief
  private readonly temp = plume()
  private windbreaks?: Windbreaks
  private readonly rough: number
  private readonly logRef: number
  private sources?: Thermal[]
  private dx = 0
  private dz = 0
  private value = still
  constructor(
    readonly place: Locale,
    height: (x: number, z: number) => number,
    input: Partial<Weather> = still,
    private readonly props?: readonly Prop[],
  ) {
    this.relief = new Relief(place, height)
    this.rough =
      place.id === 'metro'
        ? 0.65
        : place.id === 'islands' || place.id === 'docks'
          ? 0.012
          : place.id === 'field'
            ? 0.12
            : 0.045
    this.logRef = Math.log1p(10 / this.rough)
    this.configure(input)
  }
  get weather(): Readonly<Weather> {
    return this.value
  }
  configure(input: Partial<Weather>) {
    const w = (this.value = siteWeather(this.place, input))
    this.dx = Math.sin(w.windDirection * DEG)
    this.dz = -Math.cos(w.windDirection * DEG)
  }
  get calm() {
    const w = this.value
    return !w.wind && !w.turbulence && !w.thermals
  }
  // The preview marker and the aircraft must agree even when a pilot
  // changes the wind direction or the slope effect after choosing a preset.
  sailplaneRelease() {
    const w = this.value
    const ridge = this.place.id === 'meadow' && !w.thermals && w.wind * this.dx > 4 && w.terrainLift > 0
    const z = ridge ? 180 : -46
    const x = ridge ? meadowCrest(z) - 222 : 0
    const agl = ridge ? 135 : 160
    const y = Math.max(this.relief.height(x, z), this.place.water ?? -Infinity) + agl
    return { x, y, z, agl, ridge, eastward: this.dx }
  }
  get hasClouds() {
    const w = this.value
    return w.thermals > 0 && w.cloudBase < w.mixingHeight && w.cloudBase < this.place.ceiling
  }
  speed(agl: number) {
    const w = this.value
    const scale = Math.log1p(clamp(agl, 0.08, 380) / this.rough) / this.logRef
    return w.wind * Math.max(0.08, mix(1, scale, w.shear * 0.01))
  }
  get cells(): readonly Thermal[] {
    if (this.sources) return this.sources
    const p = this.place
    const cells: Thermal[] = []
    const rng = random(712172 + p.id.charCodeAt(0) * 824 + p.id.length * 272)
    const add = (x: number, z: number, priority = false) => {
      if (Math.abs(x) > p.half || Math.abs(z) > p.depth) return
      const base = this.relief.height(x, z)
      if (base < (p.water ?? -Infinity) + 0.4 || base > p.ceiling - 120) return
      if (cells.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < 320 ** 2)) return
      cells.push({
        x,
        z,
        base,
        seed: rng(),
        factor: priority ? 1 : 0.68 + 0.45 * rng(),
        phase: priority ? 0 : 2 * Math.PI * rng(),
        period: 250 + 200 * rng(),
        width: priority ? 1.16 : 0.82 + 0.34 * rng(),
      })
    }
    // Long-lived triggers by the runway give the soaring lesson a repeatable
    // first climb. The rest of the field is distributed over dry terrain.
    if (!p.indoor && !p.night) {
      add(-42, -150, true)
      if (p.id === 'meadow') for (const [x, z] of meadowThermals) add(x, z)
      for (let x = -Math.ceil(p.half / 520); x <= Math.ceil(p.half / 520); x++)
        for (let z = -Math.ceil(p.depth / 520); z <= Math.ceil(p.depth / 520); z++)
          add((x + rng() * 0.66 - 0.33) * 520, (z + rng() * 0.66 - 0.33) * 520)
    }
    return (this.sources = cells)
  }
  // Centre, e-folding radius and peak velocity at a single altitude. Aircraft,
  // cumulus bases and the forecast map all use this moving axis.
  column(c: Thermal, y: number, t: number, out: Plume) {
    const w = this.value
    const h = Math.max(0, y - c.base)
    const depth = Math.max(90, w.mixingHeight - c.base)
    const level = clamp(h / depth)
    const age = c.phase + (t * 2 * Math.PI) / c.period
    const activity = smooth(-0.98, 0.28, Math.cos(age))
    const riseTime = h / Math.max(1.4, w.thermals * 1.08)
    const drift =
      Math.min(1.45 * h, this.speed(h * 0.44) * riseTime * 0.69) +
      (Math.sin(age) - Math.sin(c.phase)) * Math.min(65, 24 * w.wind) * smooth(0, 520, h)
    const sway = (Math.sin(age * 1.6 + c.seed * 5) - Math.sin(c.phase * 1.6 + c.seed * 5)) * 26
    out.x = c.x + this.dx * drift - this.dz * sway
    out.z = c.z + this.dz * drift + this.dx * sway
    out.radius = Math.min(160, 16 + 0.129 * depth * Math.cbrt(level) * (1 - 0.54 * level)) * c.width
    out.lift = w.mixingHeight - c.base < 90 ? 0 : w.thermals * layerStrength(level) * c.factor * activity
    return out
  }
  // Terrain slope in the direction of the flow, with increasing look-ahead
  // at height. A separate lee oscillator handles stable mountain-wave days.
  private slope(x: number, z: number, width: number) {
    const a = width * this.dx,
      b = width * this.dz
    return (this.relief.sample(x + a, z + b) - this.relief.sample(x - a, z - b)) / (2 * width)
  }
  sample(x: number, y: number, z: number, t: number, out: Vector3, probe?: WeatherProbe) {
    if (this.calm) {
      if (probe) probe.background = probe.slope = probe.wave = probe.thermal = probe.gust = 0
      return out.setScalar(0)
    }
    const w = this.value
    const ground = this.relief.sample(x, z)
    const agl = Math.max(0, y - ground)
    const baseSpeed = this.speed(agl)
    let speed = baseSpeed,
      lift = 0,
      wave = 0,
      thermal = 0,
      gust = 0
    let sideX = 0,
      sideZ = 0,
      wake = 0
    const wall = smooth(0.02, 3.5, agl)
    if (w.wind && w.terrainLift > 0) {
      const scale = w.terrainLift * 0.01
      const width = 56 + Math.min(330, agl * 0.59)
      const gradient = this.slope(x, z, width)
      const up = this.relief.sample(x - 1.9 * width * this.dx, z - 1.9 * width * this.dz)
      const obstruction = clamp((up - ground - 0.33 * agl) / (width * 1.6))
      const fade = Math.exp(-agl / 395)
      wake = obstruction * fade
      // Streamlines accelerate over convex crests and decay in the lee.
      const curvature = clamp(
        (ground - (up + this.relief.sample(x + 1.9 * width * this.dx, z + 1.9 * width * this.dz)) * 0.5) / width,
        -1,
        1,
      )
      speed *= 1 + scale * fade * (0.19 * curvature - 0.35 * obstruction)
      lift = scale * baseSpeed * Math.tanh(gradient) * fade * (gradient > 0 ? 1 : 0.83)
      if (this.props && agl < 320) {
        const shelter = (this.windbreaks ??= new Windbreaks(this.place, this.props))
        shelter.sample(x, y, z, this.dx, this.dz)
        const factor = Math.min(1, scale)
        speed *= 1 - shelter.deficit * factor
        wake = Math.max(wake, shelter.deficit * factor)
        lift += shelter.up * factor * wall * baseSpeed
        sideX -= shelter.side * factor * this.dz * baseSpeed
        sideZ += shelter.side * factor * this.dx * baseSpeed
      }
    }
    if (w.mountainWave && w.wind > 3) {
      // Convolution of the upstream ridge profile with a damped standing wave.
      // Wavelength follows flow speed. A flat surface has zero response.
      const length = 360 + 67 * w.wind
      const spacing = length / 8
      let response = 0
      for (let i = 1; i <= 22; i++) {
        const distance = spacing * i
        const g = this.slope(x - this.dx * distance, z - this.dz * distance, spacing * 0.8)
        response += Math.tanh(g) * Math.cos((i * Math.PI) / 4) * Math.exp(-i * 0.066)
      }
      wave =
        0.105 *
        w.mountainWave *
        0.01 *
        baseSpeed *
        Math.tanh(response) *
        smooth(32, 280, agl) *
        Math.exp(-agl / 2300)
    }
    if (w.thermals && y < w.mixingHeight) {
      const p = this.temp
      for (const c of this.cells) {
        if (c.base >= y) continue
        const rx = x - c.x,
          rz = z - c.z
        // Crosswind distance is unaffected by advection. Cull distant cells
        // before evaluating the time-dependent centre and inversion cap.
        const bound = Math.min(160, 16 + 0.08 * Math.max(90, w.mixingHeight - c.base)) * c.width * 6.4 + 54
        if (Math.abs(rx * this.dz - rz * this.dx) > bound) continue
        const along = rx * this.dx + rz * this.dz
        if (along < -bound - 130 || along > bound + 130 + 1.45 * (y - c.base)) continue
        this.column(c, y, t, p)
        const u = (x - p.x) / p.radius,
          v = (z - p.z) / p.radius
        const r2 = u * u + v * v
        if (r2 > 40) continue
        thermal += p.lift * thermalProfile(r2)
        // Inflow below the core, divergent outflow near the cap.
        const flow = (0.58 - (y - c.base) / (w.mixingHeight - c.base)) * p.lift * Math.exp(-r2 * 0.51) * 0.7
        sideX -= flow * u
        sideZ -= flow * v
      }
    }
    if (w.turbulence) {
      const scale = (w.turbulence * (1 + 1.1 * wake)) / Math.sqrt(1 + agl / 430)
      const ax = x - w.wind * this.dx * t,
        az = z - w.wind * this.dz * t
      for (const m of eddies) {
        const n = scale * Math.sin(m.kx * ax + m.ky * y + m.kz * az + m.phase + m.omega * t)
        sideX += n * m.x
        sideZ += n * m.z
        gust += n * m.y
      }
    }
    thermal *= wall
    gust *= wall
    wave *= wall
    // The turbulent and buoyant vertical components vanish at the surface.
    // Terrain-following flow is allowed to slide up slopes at low altitude.
    if (probe) {
      probe.background = baseSpeed
      probe.slope = lift
      probe.wave = wave
      probe.thermal = thermal
      probe.gust = gust
    }
    return out.set(speed * this.dx + sideX, lift + wave + thermal + gust, speed * this.dz + sideZ)
  }
}
