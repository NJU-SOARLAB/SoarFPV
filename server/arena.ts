import { randomInt } from 'node:crypto'
import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import { ARENA_PATH, CODE_LENGTH, MAX_ALIAS } from '../src/net/protocol'
import type { ClientPacket, ServerPacket } from '../src/net/protocol'
import type { ArenaFactory } from '../src/sim/arena'
import { ArenaRoom, HZ } from './arena-game'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_ROOMS = 24
const MAX_PEERS = 128
const BURST = 120
const STEP_MS = 1000 / HZ

type Room = { game: ArenaRoom; peers: Set<Peer>; updated: number }
type Peer = {
  id: string
  socket: WebSocket
  room?: Room
  opened: number
  pong: number
  last: number
  tokens: number
}

function roomCode() {
  return Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
}

function sameOrigin(req: IncomingMessage) {
  const { host, origin } = req.headers
  if (!host || !origin || /[\s\\/@?#]/.test(host)) return false
  const tls = 'encrypted' in req.socket && req.socket.encrypted
  const scheme = tls || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
  try {
    return new URL(`${scheme}://${host}`).origin === origin
  } catch {
    return false
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function axis(value: unknown, min = -1): value is number {
  return typeof value === 'number' && value >= min && value <= 1
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && !/\s/u.test(value)
}

function parse(packet: unknown): ClientPacket | string {
  const invalid = '无效的联机指令'
  if (!object(packet)) return invalid
  const { type, sticks, fire, mode, map, airframe } = packet
  const size = Object.keys(packet).length
  if ((type === 'start' || type === 'reset' || type === 'ready') && size === 1) return { type }
  if (type === 'input' && size === 3 && object(sticks)) {
    const { throttle, yaw, pitch, roll, assist, flaps, brake, gearUp } = sticks
    if (
      Object.keys(sticks).length !==
      5 + Number(flaps !== undefined) + Number(brake !== undefined) + Number(gearUp !== undefined)
    )
      return invalid
    if (
      (flaps !== undefined && typeof flaps !== 'boolean') ||
      (brake !== undefined && typeof brake !== 'boolean') ||
      (gearUp !== undefined && typeof gearUp !== 'boolean')
    )
      return invalid
    if (
      axis(throttle, 0) &&
      axis(yaw) &&
      axis(pitch) &&
      axis(roll) &&
      typeof assist === 'boolean' &&
      typeof fire === 'boolean'
    ) {
      return { type, sticks: { throttle, yaw, pitch, roll, assist, flaps, brake, gearUp }, fire }
    }
    return invalid
  }
  if ((type !== 'create' && type !== 'join') || typeof packet.alias !== 'string') return invalid
  if (packet.loading !== undefined && packet.loading !== true) return invalid
  const loading = packet.loading
  const fields = size - Number(loading === true)
  const alias = packet.alias.normalize('NFC').trim()
  if ([...alias].length > MAX_ALIAS || !/^[\p{L}\p{N}_.-][\p{L}\p{N}\p{M} ._-]*$/u.test(alias)) {
    return `昵称需为 1 至 ${MAX_ALIAS} 个字符，可用中英文、数字、空格、点、下划线和连字符`
  }
  if (type === 'join' && fields === 3 && typeof packet.code === 'string') {
    const code = packet.code.trim().toUpperCase()
    if (code.length !== CODE_LENGTH || [...code].some((c) => !ALPHABET.includes(c))) return '房间码格式错误'
    return { type, code, alias, loading }
  }
  if (
    type === 'create' &&
    fields === 5 &&
    identifier(map) &&
    identifier(airframe) &&
    (mode === 'battle' || mode === 'race')
  )
    return { type, map, airframe, mode, alias, loading }
  return invalid
}

function send(socket: WebSocket, data: string) {
  if (socket.readyState !== WebSocket.OPEN) return
  if (socket.bufferedAmount > 128 * 1024) socket.terminate()
  else socket.send(data)
}

function reply(peer: Peer, packet: ServerPacket) {
  send(peer.socket, JSON.stringify(packet))
}

function broadcast(room: Room) {
  const packet: ServerPacket = { type: 'state', state: room.game.snapshot(), events: room.game.takeEvents() }
  const data = JSON.stringify(packet)
  for (const peer of room.peers) send(peer.socket, data)
  room.updated = performance.now()
}

/** Mount on a shared HTTP(S) server. Call the returned function before server.close(). */
export function attachArena(server: Server, factory: ArenaFactory): () => void {
  const sockets = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    perMessageDeflate: false,
    maxPayload: 1024,
    maxFragments: 16,
    maxBufferedChunks: 64,
  })
  const rooms = new Map<string, Room>()
  const peers = new Set<Peer>()
  let serial = 0
  let stopped = false

  function fail(room: Room, error: unknown) {
    console.error('Arena simulation failed', error)
    rooms.delete(room.game.code)
    for (const peer of room.peers) {
      peer.room = undefined
      peer.socket.close(1011, 'Arena unavailable')
    }
  }

  function join(peer: Peer, packet: Extract<ClientPacket, { type: 'create' | 'join' }>) {
    if (peer.room) return '已经在房间中'
    let room: Room | undefined
    if (packet.type === 'create') {
      if (rooms.size >= MAX_ROOMS) return '房间数已达上限，请稍后再试'
      const { map, airframe, mode } = packet
      const arena = factory(map, airframe)
      if (!arena || (mode === 'race' && !arena.gates.length)) return '地图或机型不可用'
      let code = roomCode()
      while (rooms.has(code)) code = roomCode()
      room = { game: new ArenaRoom(code, { map, airframe, mode }, arena), peers: new Set(), updated: 0 }
    } else {
      room = rooms.get(packet.code)
      if (!room) return '房间不存在或已关闭'
    }
    const error = room.game.add(peer.id, packet.alias, packet.loading)
    if (error) return error
    peer.room = room
    room.peers.add(peer)
    rooms.set(room.game.code, room)
    reply(peer, { type: 'welcome', id: peer.id })
    broadcast(room)
  }

  function handle(peer: Peer, packet: ClientPacket) {
    if (packet.type === 'create' || packet.type === 'join') return join(peer, packet)
    const room = peer.room
    if (!room) return '请先进入房间'
    switch (packet.type) {
      case 'ready':
        if (room.game.ready(peer.id)) broadcast(room)
        break
      case 'start': {
        const error = room.game.start(peer.id)
        if (error) return error
        broadcast(room)
        break
      }
      case 'input':
        room.game.input(peer.id, packet.sticks, packet.fire)
        break
      case 'reset':
        room.game.reset(peer.id)
        break
    }
  }

  function connected(socket: WebSocket) {
    const now = performance.now()
    const peer: Peer = { id: String(++serial), socket, opened: now, pong: now, last: now, tokens: BURST }
    peers.add(peer)

    // One token per input, higher cost for commands that can create work or fan out.
    function spend(cost: number) {
      const time = performance.now()
      peer.tokens = Math.min(BURST, peer.tokens + ((time - peer.last) * BURST) / 1000) - cost
      peer.last = time
      if (peer.tokens < 0) socket.close(1008, 'Rate limit')
      return peer.tokens >= 0
    }

    socket.on('error', () => socket.terminate())
    socket.on('pong', () => {
      if (spend(1)) peer.pong = performance.now()
    })
    socket.on('ping', () => spend(1))
    socket.on('message', (data, binary) => {
      if (socket.readyState !== WebSocket.OPEN || !spend(1)) return
      if (binary) return socket.close(1003, 'Text only')
      let packet: ClientPacket | string
      try {
        packet = parse(JSON.parse(data.toString()))
      } catch {
        return socket.close(1007, 'Invalid JSON')
      }
      if ((typeof packet === 'string' || packet.type !== 'input') && !spend(11)) return
      try {
        const message = typeof packet === 'string' ? packet : handle(peer, packet)
        if (message) reply(peer, { type: 'error', message })
      } catch (error) {
        if (peer.room) fail(peer.room, error)
        else socket.close(1011, 'Arena unavailable')
      }
    })
    socket.on('close', () => {
      peers.delete(peer)
      const room = peer.room
      if (!room || stopped) return
      room.peers.delete(peer)
      if (!room.peers.size) {
        rooms.delete(room.game.code)
        return
      }
      try {
        room.game.remove(peer.id)
        broadcast(room)
      } catch (error) {
        fail(room, error)
      }
    })
  }

  function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (req.url?.split('?', 1)[0] !== ARENA_PATH) return
    const status = !sameOrigin(req) ? '403 Forbidden' : peers.size >= MAX_PEERS ? '503 Service Unavailable' : null
    if (status) {
      socket.on('error', () => socket.destroy())
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
      return
    }
    sockets.handleUpgrade(req, socket, head, connected)
  }

  let last = performance.now()
  let accumulated = 0
  const simulation = setInterval(() => {
    const now = performance.now()
    // Bound work after a long event-loop stall. Never stretch the physics timestep.
    accumulated += Math.min(100, now - last)
    last = now
    const steps = Math.floor(accumulated / STEP_MS)
    accumulated -= steps * STEP_MS
    for (const room of rooms.values()) {
      try {
        let due = false
        for (let i = 0; i < steps; i++) if (room.game.advance()) due = true
        if (due) broadcast(room)
      } catch (error) {
        fail(room, error)
      }
    }
  }, Math.floor(STEP_MS)).unref()

  const heartbeat = setInterval(() => {
    const now = performance.now()
    for (const peer of peers) {
      const socket = peer.socket
      if (socket.readyState !== WebSocket.OPEN || now - peer.pong > 30_000) socket.terminate()
      else if (peer.room ? now - peer.room.updated > 600_000 : now - peer.opened > 10_000) {
        socket.close(1008, 'Idle timeout')
      } else socket.ping()
    }
  }, 10_000).unref()

  function stop() {
    if (stopped) return
    stopped = true
    clearInterval(simulation)
    clearInterval(heartbeat)
    server.off('upgrade', upgrade)
    server.off('close', stop)
    for (const peer of peers) peer.socket.terminate()
    rooms.clear()
    sockets.close()
  }

  server.on('upgrade', upgrade)
  server.once('close', stop)
  return stop
}
