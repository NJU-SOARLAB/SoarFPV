import { frameById } from './fleet'
import { Quaternion, Vector3 } from 'three'
import { surfaceHeight, type Flight } from './flight'
import { attitude } from './aero'
import { type Gate, passage } from '../world/course'
import type { Site } from '../world/site'
import { clamp, DEG } from './math'

export type Solo = 'free' | 'school' | 'trial' | 'target'
export type Activity = Solo | 'race' | 'battle'
export type Result = { time: number; stars: number; best: boolean; slots: number }
export const modes: Record<Activity, { title: string; desc: string; icon: string }> = {
  free: { title: '自由飞行', desc: '探索地图，练起降和特技', icon: 'wind' },
  school: { title: '飞行练习', desc: '从起飞到返场，分步引导', icon: 'graduationCap' },
  trial: { title: '穿门计时', desc: '按顺序穿越赛门，刷新纪录', icon: 'timer' },
  target: { title: '定向打靶', desc: '瞄准空中浮标，限时连击', icon: 'crosshair' },
  race: { title: '联网竞速', desc: '房间赛 · 三圈决胜', icon: 'flag' },
  battle: { title: '空中对战', desc: '房间赛 · 追逐射击', icon: 'swords' },
}
export type Recording = number[][]
export type RecordBook = { best: number; stars: number; ghost?: Recording }
export function saved<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem('soar.fpv.' + key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
export function save(key: string, value: unknown) {
  try {
    localStorage.setItem('soar.fpv.' + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
export function fmtTime(v: number) {
  const ticks = Math.max(0, Math.round(v * 100))
  return String(Math.floor(ticks / 6000)).padStart(2, '0') + ':' + ((ticks % 6000) / 100).toFixed(2).padStart(5, '0')
}
export const scoreKey = (mode: Solo, loc: string, frame: string, custom = false) => {
  // Don't race an old ghost at a different first gate height.
  const newFinal = frame === 'turbine' && ['field', 'islands', 'docks', 'metro'].includes(loc)
  const revision =
    mode === 'school'
      ? 'result'
      : newFinal
        ? 'result.course3'
        : ['field', 'garage', 'hangar'].includes(loc)
          ? 'result'
          : 'result.course2'
  return [revision, mode, loc, frame].join('.') + (custom ? '.custom' : '')
}
export type Task = {
  label: string
  goal: Vector3
  radius: number
  hold: number
  land?: boolean
  stage?: 'rise' | 'cruise' | 'brake' | 'settle'
}
type Target = { p: Vector3; r: number; done: boolean }

export function lesson(site: Site): Task[] {
  const wing = site.frame.kind === 'wing'
  const z0 = site.cold().pos.z
  const pad = site.indoor ? 1.8 : 3
  if (site.frame.kind === 'wing' && site.frame.tiltrotor) {
    // Use the unobstructed runway axis throughout, including deceleration.
    return [
      { label: '垂直爬升至 12 m，松杆悬停', goal: new Vector3(0, 12, z0), radius: 2.8, hold: 1.2, stage: 'rise' },
      {
        label: '切至固定翼，沿跑道穿越航点',
        goal: new Vector3(0, 12, z0 - 85),
        radius: 14,
        hold: 0,
        stage: 'cruise',
      },
      { label: '切回垂起并减速，保持高度', goal: new Vector3(0, 12, -42), radius: 38, hold: 1, stage: 'brake' },
      {
        label: '向落点平移，稳住后垂直降落',
        goal: new Vector3(0, 0, -45),
        radius: 9,
        hold: 1,
        land: true,
        stage: 'settle',
      },
    ]
  }
  if (wing) {
    const speed = site.frame.cruise
    const distance = speed > 37 ? 450 : speed > 24 ? 310 : 215
    const h = speed > 37 ? 90 : speed > 24 ? 62 : 37
    // Waypoint volumes let the pilot choose a bank radius on the downwind leg.
    const tasks: Task[] = [
      { label: '加油门滑跑，拉杆爬升至蓝色航点', goal: new Vector3(0, h * 0.45, -65), radius: h * 0.45, hold: 0 },
      { label: '保持爬升，沿跑道方向飞出', goal: new Vector3(0, h, -distance), radius: h * 0.77, hold: 0 },
      {
        label: '完成转弯，进入返航边',
        goal: new Vector3(
          site.place.id === 'metro' ? Math.round((distance * 0.64) / 58 - 0.5) * 58 + 29 : distance * 0.64,
          h,
          0,
        ),
        radius: h,
        hold: 0,
      },
      { label: '飞抵进近航点，减小油门', goal: new Vector3(0, h * 0.57, distance), radius: h * 0.62, hold: 0 },
      { label: '对正跑道，拉平轻放，在跑道内刹停', goal: new Vector3(0, 0, 62), radius: 10, hold: 1, land: true },
    ]
    for (const t of tasks) if (!t.land) t.goal.y += Math.max(0, site.height(t.goal.x, t.goal.z))
    return tasks
  }
  const span = site.indoor ? 3 : 6
  return [
    {
      label: '解锁起飞，在蓝色圆环内悬停 2 秒',
      goal: new Vector3(0, pad, z0),
      radius: site.indoor ? 1 : 1.7,
      hold: 2,
    },
    { label: '轻推俯仰杆前进，回中减速', goal: new Vector3(0, pad, z0 - span * 2), radius: 1.55, hold: 1.5 },
    { label: '向右侧移，保持高度', goal: new Vector3(span, pad, z0 - span * 2), radius: 1.55, hold: 1.5 },
    { label: '向左侧移，练习定点', goal: new Vector3(-span, pad, z0 - span * 2), radius: 1.55, hold: 1.5 },
    {
      label: '返回起飞点，缓慢下降并停稳',
      goal: new Vector3(0, 0, z0),
      radius: site.indoor ? 2 : 3,
      hold: 1,
      land: true,
    },
  ]
}
function targets(site: Site): Target[] {
  const wing = site.frame.kind === 'wing'
  const gs = site.gates
  return gs.slice(0, 10).map((g, i) => {
    const p = g.center.clone()
    p.y = site.indoor
      ? Math.min(2.9, p.y)
      : wing
        ? p.y
        : clamp(p.y, surfaceHeight(site, p.x, p.z) + 4, surfaceHeight(site, p.x, p.z) + 42)
    if (i === 0) p.y = site.indoor ? 2.1 : wing ? 42 : 6
    return { p, r: site.indoor ? 0.61 : wing ? 6.8 : 1.35, done: false }
  })
}
export class Mission {
  index = 0
  elapsed = 0
  hold = 0
  finished: Result | null = null
  timedOut = false
  readonly tasks: Task[]
  readonly targets: Target[]
  shots = 0
  lastFire = -1
  readonly record: RecordBook | null
  readonly key: string
  readonly path: Recording = []
  readonly par: number
  readonly limit: number
  private previous = new Vector3()
  private dir = new Vector3()
  private delta = new Vector3()
  constructor(
    readonly site: Site,
    readonly mode: Solo,
    readonly ship: Flight,
  ) {
    this.tasks = lesson(site)
    this.targets = targets(site)
    this.previous.copy(ship.pos)
    // Custom airframes race their own ghosts and leave stock best times intact.
    this.key = scoreKey(mode, site.place.id, site.frame.id, site.frame !== frameById(site.frame.id))
    this.record = saved<RecordBook | null>(this.key, null)
    const gates = site.gates
    const length = gates.reduce((sum, g, i) => sum + g.center.distanceTo(gates[(i + 1) % gates.length].center), 0)
    this.par =
      mode === 'school'
        ? site.frame.kind === 'wing'
          ? 142
          : 70
        : mode === 'target'
          ? site.indoor
            ? 78
            : 142
          : length /
            (site.frame.kind === 'wing'
              ? site.frame.cruise * 0.78
              : site.indoor
                ? 4.4
                : site.frame.kind === 'heli'
                  ? 11
                  : site.frame.id === 'whoop3'
                    ? 7
                    : site.frame.id === 'atlas7'
                      ? 17
                      : 12.5)
    this.limit = this.par * 2.4
    site.activeCourse = mode === 'trial'
  }
  get task() {
    return this.tasks[this.index]
  }
  get hoverTarget() {
    const task = this.task
    if (this.mode !== 'school' || !task || task.land) return
    if (this.site.frame.kind !== 'wing' || task.stage === 'rise') return task
  }
  get guidance() {
    const task = this.task
    if (!task || this.mode !== 'school') return
    const a = this.ship,
      wing = a.f.kind === 'wing' && (!a.f.tiltrotor || task.stage === 'cruise')
    const horizontal = Math.hypot(a.pos.x - task.goal.x, a.pos.z - task.goal.z)
    const vertical = task.land ? -a.agl : task.goal.y - a.pos.y
    const distance = Math.hypot(horizontal, vertical)
    const inside = task.land
      ? wing
        ? Math.abs(a.pos.x) < 8 && Math.abs(a.pos.z) < 155
        : horizontal < task.radius
      : distance < task.radius
    const speed = a.vel.length()
    const configuration = task.stage === 'cruise' ? a.dyn.nacelle > 0.995 : !task.stage || a.dyn.nacelle < 0.005
    const stable =
      configuration &&
      (task.land
        ? a.flown && a.dyn.onGround && speed < 1.5
        : wing
          ? a.flown
          : a.flown && speed < (task.stage === 'brake' ? 2.2 : 1.15) && Math.abs(attitude(a.q).roll) < 12 * DEG)
    return { distance, horizontal, vertical, inside, stable, speed, accepted: inside && stable }
  }
  get gate(): Gate | undefined {
    return this.site.gates[this.index]
  }
  get total() {
    return this.mode === 'school'
      ? this.tasks.length
      : this.mode === 'target'
        ? this.targets.length
        : this.site.gates.length
  }
  get objective() {
    if (this.mode === 'school') return this.task?.goal
    if (this.mode === 'trial') return this.gate?.center
    if (this.mode === 'target') return this.targets.find((t) => !t.done)?.p
    return undefined
  }
  get hint() {
    if (this.finished) return '挑战完成'
    if (this.mode === 'trial') return '沿箭头穿越亮起的赛门'
    if (this.mode === 'school') return this.task?.label
    if (this.mode === 'target') return '对准橙色浮标，按空格发射'
    return ''
  }
  step(dt: number) {
    const a = this.ship
    if (this.finished || this.timedOut || a.phase === 'crashed') return
    if (a.phase === 'live' || a.flown) this.elapsed += dt
    if (this.mode === 'trial') {
      if (this.path.length < 4800 && this.path.length <= this.elapsed * 8)
        this.path.push([...a.pos.toArray(), ...a.q.toArray()].map((x) => Math.round(x * 10000) / 10000))
      if (this.gate && passage(this.gate, this.previous, a.pos)) this.index++
      this.previous.copy(a.pos)
    }
    if (this.mode === 'target' && this.elapsed > this.limit) this.timedOut = true
    if (this.mode === 'school') {
      const task = this.task
      const ok = this.guidance!.accepted
      this.hold = ok ? this.hold + dt : 0
      if (ok && this.hold >= task.hold) {
        this.index++
        this.hold = 0
      }
    }
    if (this.mode !== 'free' && this.index >= this.total) this.complete()
  }
  fire() {
    if (this.mode !== 'target' || this.elapsed - this.lastFire < 0.14 || this.finished || this.timedOut) return
    this.lastFire = this.elapsed
    this.shots++
    this.dir.set(0, 0, -1).applyQuaternion(this.ship.q)
    let target: Target | undefined,
      distance = this.site.indoor ? 55 : 500
    for (const t of this.targets) {
      if (t.done) continue
      const delta = this.delta.subVectors(t.p, this.ship.pos)
      const along = delta.dot(this.dir)
      if (along <= 0 || along >= distance || delta.lengthSq() - along * along > t.r * t.r) continue
      if (this.site.obstructed(this.ship.pos.toArray(), t.p.toArray())) continue
      target = t
      distance = along
    }
    const point = this.ship.pos.clone().addScaledVector(this.dir, distance)
    if (target) {
      target.done = true
      this.index++
    }
    return { point, hit: !!target }
  }
  private complete() {
    const stars = this.elapsed < this.par ? 3 : this.elapsed < this.par * 1.53 ? 2 : 1
    const best = !this.record || this.elapsed < this.record.best
    if (best) {
      const record = { best: this.elapsed, stars }
      if (!this.path.length || !save(this.key, { ...record, ghost: this.path })) save(this.key, record)
    }
    this.finished = { time: this.elapsed, stars, best, slots: this.total }
  }
  ghost(pos: Vector3, q: Quaternion) {
    const g = this.record?.ghost
    if (!g?.length || this.mode !== 'trial' || this.elapsed * 8 >= g.length - 1) return false
    const i = Math.floor(this.elapsed * 8),
      t = clamp(this.elapsed * 8 - i)
    pos.fromArray(g[i]).lerp(this.delta.fromArray(g[i + 1]), t)
    q.fromArray(g[i], 3).slerp(ghostQ.fromArray(g[i + 1], 3), t)
    return true
  }
}
const ghostQ = new Quaternion()
