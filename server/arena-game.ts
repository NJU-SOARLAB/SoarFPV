import { sameWeather, still, validWeather, type Weather } from '../src/world/weather'
import { MAX_PLAYERS, ROUND_RULES, SNAPSHOT_HZ } from '../src/net/protocol'
import type { ArenaEvent, Phase, PlayerState, RoomOptions, RoomState } from '../src/net/protocol'
import type { Arena, CourseGate, Quat, Ship, Sticks, Vec } from '../src/sim/arena'

export const HZ = 120
const COUNTDOWN = 3 * HZ
const RESPAWN = 2 * HZ
const PROTECTION = 2 * HZ
const INPUT_TIMEOUT = 0.35 * HZ
const SHOT_INTERVAL = HZ / 8
const RANGE = 160

type Pilot = {
  state: PlayerState
  ship: Ship
  sticks: Sticks
  inputAt: number
  fire: boolean
  trigger: boolean
  reset: boolean
  readyAt: number
  spawnAt: number
  shieldUntil: number
  lapStart: number
  lastHit?: { by: string; tick: number }
}

function distanceSquared(a: Vec, b: Vec) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
}

function along(p: Vec, direction: Vec, distance: number): Vec {
  return [p[0] + direction[0] * distance, p[1] + direction[1] * distance, p[2] + direction[2] * distance]
}

function projection(a: Vec, b: Vec, direction: Vec) {
  return (a[0] - b[0]) * direction[0] + (a[1] - b[1]) * direction[1] + (a[2] - b[2]) * direction[2]
}

/** Quaternion * (0, 0, -1). */
function forward([x, y, z, w]: Quat): Vec {
  return [-2 * (x * z + w * y), 2 * (w * x - y * z), 2 * (x * x + y * y) - 1]
}

/** Fraction of the step at which the plane was crossed through the aperture. */
function crossing(a: Vec, b: Vec, gate: CourseGate): number | undefined {
  const before = projection(a, gate.p, gate.forward)
  const after = projection(b, gate.p, gate.forward)
  // Use the same open side and rim convention as solo course passage.
  if (before > 0 || after <= 0) return
  const t = before / (before - after)
  const point: Vec = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  if (distanceSquared(point, gate.p) < gate.radius ** 2) return t
}

/** One deterministic room. All deadlines and cooldowns use integer simulation ticks. */
export class ArenaRoom {
  private readonly pilots = new Map<string, Pilot>()
  private readonly target: number
  private events: ArenaEvent[] = []
  private weather: Weather
  private host = ''
  private round = 0
  private phase: Phase = 'lobby'
  private tick = 0
  private deadline = 0
  private winner: string | null = null

  constructor(
    readonly code: string,
    private readonly options: RoomOptions,
    private readonly arena: Arena,
  ) {
    this.target = ROUND_RULES[options.mode].target
    this.weather = arena.applyWeather?.(options.weather ?? still) ?? { ...still }
  }

  private spawn(id: string, alias: string, slot: number): Pilot {
    const ship = this.arena.spawn(slot, 0, this.options.mode)
    return {
      state: {
        id,
        alias,
        slot,
        ready: true,
        pose: ship.pose(),
        health: 100,
        score: 0,
        deaths: 0,
        respawn: 0,
        shield: 0,
        laps: 0,
        next: 0,
        lastLap: null,
        bestLap: null,
        finish: null,
      },
      ship,
      sticks: this.arena.neutral,
      inputAt: 0,
      fire: false,
      trigger: false,
      reset: false,
      readyAt: 0,
      spawnAt: 0,
      shieldUntil: 0,
      lapStart: 0,
    }
  }

  private prepare(phase: 'lobby' | 'countdown') {
    this.tick = 0
    this.deadline = phase === 'countdown' ? COUNTDOWN : 0
    this.phase = phase
    this.winner = null
    this.events = []
    for (const pilot of this.pilots.values()) {
      const { id, alias, slot } = pilot.state
      this.pilots.set(id, this.spawn(id, alias, slot))
    }
  }

  add(id: string, alias: string, loading = false): string | undefined {
    if (this.phase === 'countdown' || this.phase === 'play') return '本局已经开始，请等结算后加入'
    if (this.pilots.size >= MAX_PLAYERS) return '房间已满'
    if (this.phase === 'result') this.prepare('lobby')
    const slots = new Set([...this.pilots.values()].map((pilot) => pilot.state.slot))
    let slot = 0
    while (slots.has(slot)) slot++
    const pilot = this.spawn(id, alias, slot)
    pilot.state.ready = !loading
    this.pilots.set(id, pilot)
    if (!this.host) this.host = id
  }

  remove(id: string) {
    this.pilots.delete(id)
    if (this.host === id) this.host = this.pilots.keys().next().value ?? ''
    if (this.phase === 'result' || (this.pilots.size < 2 && this.phase !== 'lobby')) this.prepare('lobby')
  }

  ready(id: string) {
    const pilot = this.pilots.get(id)
    if (!pilot || this.phase !== 'lobby' || pilot.state.ready) return false
    pilot.state.ready = true
    return true
  }

  setWeather(id: string, weather: Weather): string | undefined {
    if (!this.pilots.has(id) || id !== this.host) return '只有房主可以修改风场'
    if (!validWeather(weather)) return '无效的联机指令'
    if (this.arena.indoor || !this.arena.applyWeather) return '室内场地无风'
    if (sameWeather(this.weather, weather)) return
    this.weather = this.arena.applyWeather(weather)
    // An air start prescribes airspeed. Only refresh unlaunched aircraft.
    // During a match a wind change must never teleport pilots, change
    // momentum, clear scores, cancel a respawn or replay a countdown.
    if (this.phase === 'lobby' || this.phase === 'countdown') {
      for (const p of this.pilots.values()) {
        p.ship = this.arena.spawn(p.state.slot, 0, this.options.mode, 0)
        p.state.pose = p.ship.pose()
      }
    } else if (this.phase === 'play') {
      for (const p of this.pilots.values())
        if (!p.spawnAt && p.state.finish === null) {
          p.ship.resetAirData?.()
          p.state.pose = p.ship.pose()
        }
    }
  }

  start(id: string): string | undefined {
    if (id !== this.host) return '只有房主可以开始'
    if (this.phase === 'countdown' || this.phase === 'play') return '本局已经开始'
    if (this.pilots.size < 2) return '至少需要两名玩家'
    for (const p of this.pilots.values()) if (!p.state.ready) return '等待其他飞手加载场景'
    this.prepare('countdown')
    this.round++
  }

  input(id: string, sticks: Sticks, fire: boolean) {
    const pilot = this.pilots.get(id)
    if (!pilot || this.phase !== 'play' || pilot.spawnAt || pilot.state.finish !== null) return
    pilot.sticks = sticks
    pilot.inputAt = this.tick
    // Preserve a short click even when both edges arrive in one physics step.
    pilot.trigger ||= fire && !pilot.fire
    pilot.fire = fire
  }

  reset(id: string) {
    const pilot = this.pilots.get(id)
    if (pilot && this.phase === 'play' && !pilot.spawnAt && pilot.state.finish === null) pilot.reset = true
  }

  private down(pilot: Pilot) {
    const s = pilot.state
    const hit = pilot.lastHit
    const attacker = hit && this.tick - hit.tick <= 5 * HZ ? this.pilots.get(hit.by) : undefined
    if (attacker) attacker.state.score++
    s.deaths++
    s.health = 0
    s.pose = { ...s.pose, crashed: true }
    s.respawn = RESPAWN / HZ
    s.shield = 0
    pilot.spawnAt = this.tick + RESPAWN
    pilot.reset = pilot.fire = pilot.trigger = false
    pilot.sticks = this.arena.neutral
    pilot.lastHit = undefined
    this.events.push({ type: 'down', id: s.id, p: [...s.pose.p], by: attacker?.state.id ?? null })
  }

  private respawn(pilot: Pilot) {
    const s = pilot.state
    pilot.ship = this.arena.spawn(s.slot, s.next, this.options.mode, this.tick / HZ)
    pilot.spawnAt = 0
    pilot.shieldUntil = this.options.mode === 'battle' ? this.tick + PROTECTION : 0
    s.shield = Math.max(0, pilot.shieldUntil - this.tick) / HZ
    s.health = 100
    s.pose = pilot.ship.pose()
    this.events.push({ type: 'respawn', id: s.id, p: [...s.pose.p] })
  }

  private race(pilot: Pilot, previous: Vec) {
    const s = pilot.state
    const gates = this.arena.gates
    // Even on a very fast step, gates have to occur in course AND travel order.
    let last = -1
    for (let i = 0; i < gates.length; i++) {
      const gate = s.next
      const t = crossing(previous, s.pose.p, gates[gate])
      if (t === undefined || t <= last) break
      last = t
      s.score++
      s.next = (gate + 1) % gates.length
      if (s.next === 0) {
        s.laps++
        const now = (this.tick - 1 + t) / HZ
        s.lastLap = now - pilot.lapStart
        s.bestLap = Math.min(s.bestLap ?? Infinity, s.lastLap)
        pilot.lapStart = now
        if (s.laps === this.target) {
          s.finish = now
          this.deadline = Math.min(this.deadline, this.tick + 30 * HZ)
        }
      }
      this.events.push({ type: 'gate', id: s.id, gate, laps: s.laps })
      if (s.finish !== null) break
    }
  }

  private shoot(shooter: Pilot) {
    const { id, pose } = shooter.state
    const from: Vec = [...pose.p]
    const direction = forward(pose.q)
    const radius2 = this.arena.hitRadius ** 2
    let distance = RANGE
    let target: Pilot | undefined
    for (const other of this.pilots.values()) {
      if (other === shooter || other.spawnAt || other.state.shield > 0) continue
      const center = other.state.pose.p
      const depth = projection(center, from, direction)
      if (depth <= 0) continue
      const offset2 = distanceSquared(center, from) - depth * depth
      if (offset2 > radius2) continue
      const entry = Math.max(0, depth - Math.sqrt(radius2 - offset2))
      if (entry < distance) {
        distance = entry
        target = other
      }
    }
    let to = along(from, direction, distance)
    if (this.arena.obstructed(from, to)) {
      target = undefined
      // The arena exposes a visibility query only. Clip tracers to the first obstruction.
      let clear = 0
      for (let i = 0; i < 10; i++) {
        const mid = (clear + distance) / 2
        if (this.arena.obstructed(from, along(from, direction, mid))) distance = mid
        else clear = mid
      }
      to = along(from, direction, clear)
    }
    this.events.push({ type: 'shot', id, from, to, hit: target?.state.id ?? null })
    return target
  }

  private step() {
    const firing: Pilot[] = []
    let allFinished = true
    for (const pilot of this.pilots.values()) {
      const s = pilot.state
      if (s.finish !== null) continue
      if (pilot.spawnAt) {
        s.respawn = (pilot.spawnAt - this.tick) / HZ
        if (!s.respawn) this.respawn(pilot)
        allFinished = false
        continue
      }
      if (this.tick - pilot.inputAt > INPUT_TIMEOUT) {
        pilot.sticks = this.arena.neutral
        pilot.fire = pilot.trigger = false
      }
      const previous: Vec = [...s.pose.p]
      if (!pilot.reset) {
        pilot.ship.step(pilot.sticks, 1 / HZ, this.tick / HZ)
        s.pose = pilot.ship.pose()
      }
      if (pilot.reset || s.pose.crashed) this.down(pilot)
      else if (this.options.mode === 'race') this.race(pilot, previous)
      else {
        if ((pilot.fire || pilot.trigger) && this.tick >= pilot.readyAt) {
          pilot.shieldUntil = 0
          pilot.readyAt = this.tick + SHOT_INTERVAL
          firing.push(pilot)
        }
        pilot.trigger = false
        s.shield = Math.max(0, pilot.shieldUntil - this.tick) / HZ
      }
      if (s.finish === null) allFinished = false
    }

    // All shooters aim at the same post-step poses. Simultaneous knockouts are possible.
    const hits = firing.map((shooter) => this.shoot(shooter))
    hits.forEach((target, index) => {
      if (!target || target.spawnAt) return
      target.lastHit = { by: firing[index].state.id, tick: this.tick }
      target.state.health -= 25
      if (target.state.health === 0) this.down(target)
    })

    const won =
      this.options.mode === 'race'
        ? allFinished
        : [...this.pilots.values()].some((p) => p.state.score >= this.target)
    if (won || this.tick >= this.deadline) {
      this.phase = 'result'
      const [first, second] = this.standings()
      this.winner = this.compare(first, second) === 0 ? null : first.id
    }
  }

  /** Return true when a fresh snapshot is due. */
  advance(): boolean {
    if (this.phase === 'lobby' || this.phase === 'result') return false
    this.tick++
    if (this.phase === 'countdown') {
      if (this.tick === COUNTDOWN) {
        this.phase = 'play'
        this.tick = 0
        this.deadline = ROUND_RULES[this.options.mode].seconds * HZ
      }
    } else {
      this.step()
    }
    return this.tick % (HZ / SNAPSHOT_HZ) === 0 || this.ended
  }

  get ended() {
    return this.phase === 'result'
  }

  private compare(a: PlayerState, b: PlayerState) {
    if (this.phase === 'lobby' || this.phase === 'countdown') return a.slot - b.slot
    if (this.options.mode === 'battle') return b.score - a.score || a.deaths - b.deaths
    if (a.finish !== null || b.finish !== null) return (a.finish ?? Infinity) - (b.finish ?? Infinity)
    const gate = this.arena.gates[a.next]
    return b.score - a.score || distanceSquared(a.pose.p, gate.p) - distanceSquared(b.pose.p, gate.p)
  }

  private standings() {
    return [...this.pilots.values()].map((p) => p.state).sort((a, b) => this.compare(a, b) || a.slot - b.slot)
  }

  snapshot(): RoomState {
    return {
      ...this.options,
      weather: { ...this.weather },
      code: this.code,
      host: this.host,
      round: this.round,
      phase: this.phase,
      elapsed: this.phase === 'countdown' ? 0 : this.tick / HZ,
      remaining: this.ended ? 0 : (this.deadline - this.tick) / HZ,
      target: this.target,
      winner: this.winner,
      players: this.standings(),
    }
  }

  takeEvents() {
    const events = this.events
    this.events = []
    return events
  }
}
