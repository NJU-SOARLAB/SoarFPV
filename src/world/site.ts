import { AircraftHull } from './aircraft-hull'
import { BridgeStays } from './stays'
import { Vector3 } from 'three'
import { neutral } from '../sim/aero'
import { clamp } from '../sim/math'
import type { ArenaFactory, Vec } from '../sim/arena'
import { Flight, surfaceHeight, type Airspace, type SweepPose } from '../sim/flight'
import { frameById, supported, type Frame } from '../sim/fleet'
import { course, launchLead, touchesGate, type Gate } from './course'
import { Grid, objects, type Prop } from './objects'
import { placeById, terrain, type Locale } from './terrain'
import { WindField } from './weather'

export class Site implements Airspace {
  readonly height: (x: number, z: number) => number
  readonly gates: Gate[]
  readonly props: Prop[]
  readonly grid: Grid
  private readonly hull: AircraftHull
  readonly stays: BridgeStays
  readonly indoor: boolean
  readonly elevation: number
  readonly water: number | undefined
  activeCourse = false
  readonly air: WindField
  get windSpeed() {
    return this.air.weather.wind
  }
  set windSpeed(wind: number) {
    this.air.configure({ ...this.air.weather, wind })
  }
  get windDirection() {
    return this.air.weather.windDirection
  }
  set windDirection(windDirection: number) {
    this.air.configure({ ...this.air.weather, windDirection })
  }
  get stillAir() {
    return this.air.calm
  }

  constructor(
    readonly place: Locale,
    readonly frame: Frame,
  ) {
    this.hull = new AircraftHull(frame)
    this.indoor = place.indoor
    this.elevation = place.elevation
    this.water = place.water
    this.height = terrain(place)
    this.stays = new BridgeStays(place)
    this.gates = course(place, frame, this.height)
    const { props, solids } = objects(place, this.height, this.gates, frame)
    this.props = props
    this.air = new WindField(place, this.height, undefined, props)
    this.grid = new Grid(solids, this.indoor ? 4 : 24)
  }
  windAt(p: Vector3, t: number, out: Vector3) {
    this.air.sample(p.x, p.y, p.z, t, out)
  }
  collision(a: Vector3, b: Vector3, r: number, pose?: SweepPose) {
    if (!pose) return this.contact(a, b, r)
    if (!this.contact(a, b, this.hull.radius)) return null
    return this.hull.sweep(a, b, pose, this.contact)
  }
  private readonly contact = (a: Vector3, b: Vector3, r: number) => {
    if (Math.abs(b.x) + r > this.place.half || Math.abs(b.z) + r > this.place.depth || b.y + r > this.place.ceiling)
      return this.indoor ? '触碰墙面或天花板' : '飞出空域'
    if (this.grid.test(a, b, r) || this.stays.touches(a, b, r)) return '碰撞障碍物'
    if (this.activeCourse) for (const g of this.gates) if (touchesGate(g, a, b, r)) return '碰到赛门'
    return null
  }
  obstructed(from: Vec, to: Vec) {
    const a = new Vector3(...from),
      b = new Vector3(...to)
    if (this.grid.test(a, b, 0) || this.stays.touches(a, b, 0)) return true
    const n = Math.min(1800, Math.ceil(b.distanceTo(a) / 1.8))
    const p = new Vector3()
    for (let i = 1; i < n; i++) {
      p.lerpVectors(a, b, i / n)
      if (p.y < Math.max(this.height(p.x, p.z), this.water ?? -Infinity)) return true
    }
    return false
  }
  cold() {
    return new Flight(this.frame, this).place(
      0,
      this.indoor ? this.place.depth - 5 : this.frame.kind === 'wing' ? 127 : 32,
      0,
    )
  }
  race(slot = 0, next = 0, elapsed = 0) {
    const gate = this.gates[next % this.gates.length]
    const f = this.frame
    const distance = launchLead(this.place, f, gate)
    const offset = (slot ? ((slot + 1) >> 1) * (slot % 2 ? 1 : -1) : 0) * gate.radius * 0.17
    const dir = gate.axis
    const point = gate.center.clone().addScaledVector(dir, -distance)
    point.x -= dir.z * offset
    point.z += dir.x * offset
    const h = Math.max(point.y, surfaceHeight(this, point.x, point.z) + gate.radius)
    let heading = Math.atan2(dir.x, -dir.z)
    if (f.kind === 'wing' && !this.stillAir) {
      // A race launch is defined by the gate's ground track. Aim the nose
      // into the local crosswind, retaining a forward component in winds
      // beyond the model's cruise envelope. There is no steering after release.
      const wind = this.air.sample(point.x, h, point.z, elapsed, new Vector3())
      const crosswind = -dir.z * wind.x + dir.x * wind.z
      heading -= Math.asin(clamp(crosswind / f.cruise, -0.85, 0.85))
    }
    return new Flight(f, this)
      .place(point.x, point.z, heading)
      .launch(h, f.kind === 'wing' ? f.cruise : this.indoor ? 1.8 : 4, false, elapsed)
  }
  battle(slot: number, elapsed = 0) {
    const f = this.frame
    const side = slot % 2 ? -1 : 1
    const row = slot >> 1
    const spread = this.indoor ? 0.75 : f.kind === 'wing' ? 7 : 2
    const x = (row % 2 ? 1 : -1) * Math.ceil(row / 2) * spread
    const z = (this.indoor ? 9 : f.kind === 'wing' ? 112 : 31) * side
    return new Flight(f, this)
      .place(x, z, side > 0 ? 0 : Math.PI)
      .launch(this.indoor ? 2.2 : f.kind === 'wing' ? 55 : 9, f.kind === 'wing' ? f.cruise : 0, false, elapsed)
  }
  airborne(soaring = false) {
    const f = this.frame
    if (soaring && f.kind === 'wing' && f.sailplane) {
      // A winch-height release, with no sustained external force. The
      // electric motor remains armed and is available for a climb-out.
      const { x, y: altitude, z, ridge, agl, eastward } = this.air.sailplaneRelease()
      const speed = ridge
        ? Math.max(f.cruise, this.air.speed(agl) * 1.32)
        : 7.85 * Math.exp((this.elevation + altitude) / 18000)
      const heading = ridge ? -Math.asin(Math.min(0.78, (eastward * this.air.speed(agl)) / speed)) : 0
      return new Flight(f, this).place(x, z, heading).launch(altitude, speed, true)
    }
    return this.cold().launch(this.indoor ? 2.1 : f.kind === 'wing' ? 42 : 6, f.kind === 'wing' ? f.cruise : 0)
  }
}

export const makeArena: ArenaFactory = (map, id) => {
  const place = placeById(map),
    f = frameById(id)
  if (!place || !f || !supported(f, place.indoor)) return
  const site = new Site(place, f)
  return {
    gates: site.gates.map(({ p, forward, radius }) => ({ p, forward, radius })),
    neutral: neutral(f),
    hitRadius: place.indoor ? 0.55 : f.kind === 'wing' ? 3.2 : 1.35,
    indoor: site.indoor,
    applyWeather(weather) {
      site.air.configure(weather)
      return { ...site.air.weather }
    },
    spawn(slot, next, mode, elapsed) {
      site.activeCourse = mode === 'race'
      return mode === 'race' ? site.race(slot, next, elapsed) : site.battle(slot, elapsed)
    },
    obstructed: (a, b) => site.obstructed(a, b),
  }
}
