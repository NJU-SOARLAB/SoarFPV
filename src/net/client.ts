import { validWeather, type Weather } from '../world/weather'
import { Quaternion, Vector3 } from 'three'
import type { Pose, Sticks } from '../sim/arena'
import { ARENA_PATH } from './protocol'
import type { ArenaEvent, ClientPacket, CreateRoom, RoomState, ServerPacket } from './protocol'

export type { ArenaEvent, Mode, Phase, PlayerState, RoomState } from './protocol'

export type ConnectionRequest = Extract<ClientPacket, { type: 'create' | 'join' }>
export type Link = {
  readonly readyState: number
  readonly bufferedAmount: number
  send(text: string): void
  close(): void
}
export type Dial = (
  request: ConnectionRequest,
  receive: (data: string) => void,
  fail: (message: string) => void,
) => Link

function openSocket() {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
  return new WebSocket(`${scheme}://${location.host}${ARENA_PATH}`)
}

function blend(a: Pose, b: Pose, t: number): Pose {
  if (t >= 1) return b
  return {
    ...b,
    p: new Vector3(...a.p).lerp(new Vector3(...b.p), t).toArray(),
    q: new Quaternion(...a.q).slerp(new Quaternion(...b.q), t).toArray(),
  }
}

// Short visual prediction only. The server never accepts a client pose.
function project(pose: Pose, seconds: number): Pose {
  const rate = new Vector3(...pose.w)
  const angle = rate.length() * seconds
  const q = new Quaternion(...pose.q)
  if (angle > 0) q.multiply(new Quaternion().setFromAxisAngle(rate.normalize(), angle))
  return {
    ...pose,
    p: new Vector3(...pose.p).addScaledVector(new Vector3(...pose.v), seconds).toArray(),
    q: q.toArray(),
  }
}

export class ArenaClient {
  id = ''
  state: RoomState | null = null
  onState?: (room: RoomState) => void
  onEvent?: (event: ArenaEvent) => void
  onError?: (message: string) => void
  onClose?: () => void

  private socket?: Link
  private pending?: { resolve: (room: RoomState) => void; reject: (error: Error) => void }
  private timeout?: ReturnType<typeof setTimeout>
  private previous: RoomState | null = null
  private received = 0
  private sent = -Infinity
  private firing = false

  constructor(
    private readonly open: () => WebSocket = openSocket,
    private readonly loadBeforeMatch = false,
  ) {}

  get me() {
    return this.state?.players.find((p) => p.id === this.id)
  }

  create(options: CreateRoom, dial?: Dial) {
    const { alias, map, airframe, mode, weather } = options
    return this.connect(
      { type: 'create', alias, map, airframe, mode, weather, loading: this.loadBeforeMatch || undefined },
      dial,
    )
  }

  join(code: string, alias: string, dial?: Dial) {
    return this.connect({ type: 'join', code, alias, loading: this.loadBeforeMatch || undefined }, dial)
  }

  ready() {
    this.send({ type: 'ready' })
  }

  setWeather(weather: Weather) {
    this.send({ type: 'weather', weather })
  }

  start() {
    this.send({ type: 'start' })
  }
  reset() {
    this.send({ type: 'reset' })
  }
  leave() {
    this.disconnect()
  }

  input(sticks: Sticks, fire = false) {
    if (this.state?.phase !== 'play' || !this.socket || this.socket.bufferedAmount > 4096) return
    const now = performance.now()
    if (now - this.sent < 16 && this.firing === fire) return
    this.sent = now
    this.firing = fire
    const { throttle, yaw, pitch, roll, assist, flaps, brake, gearUp, horizon, rates, collective, cruise } = sticks
    this.send({
      type: 'input',
      sticks: { throttle, yaw, pitch, roll, assist, flaps, brake, gearUp, horizon, rates, collective, cruise },
      fire,
    })
  }

  // Project weather on the same bounded clock as the local camera.
  // Interpolation is visual only. Respawning never restarts this clock.
  renderTime(now = performance.now()) {
    const room = this.state
    if (!room || room.phase !== 'play') return room?.elapsed ?? 0
    return room.elapsed + Math.min(Math.max(0, now - this.received) / 1000, 0.075)
  }

  /** Call every render frame. Never smooth across a spawn, a finish or a new round. */
  sample(id: string, now = performance.now()): Pose | undefined {
    const room = this.state
    const player = room?.players.find((p) => p.id === id)
    if (!room || !player) return
    const pose = player.pose
    if (room.phase !== 'play' || player.respawn || player.finish !== null) return pose

    const prior = this.previous
    const old = prior?.players.find((p) => p.id === id)
    const span = room.elapsed - (prior?.elapsed ?? 0)
    if (
      !old ||
      prior?.phase !== 'play' ||
      room.round !== prior.round ||
      old.respawn ||
      old.deaths !== player.deaths ||
      span <= 0 ||
      span > 0.15
    )
      return pose

    const age = Math.max(0, now - this.received) / 1000
    if (id !== this.id) return blend(old.pose, pose, age / span)

    // Carry the local camera forward between snapshots, correcting over 25 ms.
    const predicted = project(pose, Math.min(age, 0.075))
    return age >= 0.025 ? predicted : blend(project(old.pose, span + age), predicted, age / 0.025)
  }

  private connect(request: ConnectionRequest, dial?: Dial) {
    this.leave()
    return new Promise<RoomState>((resolve, reject) => {
      this.pending = { resolve, reject }
      let socket: Link
      const fail = (message: string) => {
        if (socket === this.socket) this.disconnect(message)
      }
      const receive = (data: string) => {
        if (socket !== this.socket) return
        let packet: ServerPacket
        try {
          packet = JSON.parse(data)
        } catch {
          this.disconnect('联机数据格式错误')
          return
        }
        if (packet?.type === 'welcome') this.id = packet.id
        else if (packet?.type === 'error') {
          if (this.pending) this.disconnect(packet.message)
          else this.onError?.(packet.message)
        } else if (
          packet?.type === 'state' &&
          this.id &&
          Array.isArray(packet.events) &&
          validWeather(packet.state?.weather) &&
          Array.isArray(packet.state?.players) &&
          packet.state.players.some((p) => p.id === this.id)
        ) {
          this.previous = this.state
          this.state = packet.state
          this.received = performance.now()
          clearTimeout(this.timeout)
          this.pending?.resolve(packet.state)
          this.pending = undefined
          this.onState?.(packet.state)
          for (const effect of packet.events) this.onEvent?.(effect)
        } else this.disconnect('联机协议不匹配')
      }
      try {
        if (dial) socket = dial(request, receive, fail)
        else {
          const ws = this.open()
          socket = ws
          ws.onopen = () => {
            if (ws === this.socket) this.send(request)
          }
          ws.onclose = (event) => fail(event.reason === 'Idle timeout' ? '房间空闲超时' : '与联机服务器的连接已断开')
          ws.onerror = () => fail('无法连接联机服务器')
          ws.onmessage = (event) => receive(event.data)
        }
        this.socket = socket
        this.timeout = setTimeout(
          () => fail(dial ? '无法建立直连，请检查网络并重试' : '连接超时'),
          dial ? 30000 : 8000,
        )
      } catch {
        this.disconnect('无法建立联机连接')
      }
    })
  }

  private send(packet: ClientPacket) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(packet))
  }

  private disconnect(error?: string) {
    const joined = !!this.state
    const socket = this.socket
    this.socket = undefined
    clearTimeout(this.timeout)
    this.id = ''
    this.state = this.previous = null
    this.sent = -Infinity
    this.firing = false
    this.pending?.reject(new Error(error ?? '已取消连接'))
    this.pending = undefined
    socket?.close()
    if (error) {
      this.onError?.(error)
      if (joined) this.onClose?.()
    }
  }
}
