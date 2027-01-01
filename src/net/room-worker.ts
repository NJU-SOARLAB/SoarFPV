// On the public static site one worker on the host owns the entire room.
// Never trust a guest's identity, clock, aircraft position or score.
import { ArenaRoom, HZ } from '../../server/arena-game'
import { makeArena } from '../world/site'
import { loadElevation } from '../world/load'
import { placeById } from '../world/terrain'
import type { ClientPacket, ServerPacket } from './protocol'

export type HostRequest =
  | { type: 'open'; root: string; code: string; options: Extract<ClientPacket, { type: 'create' }> }
  | { type: 'command'; id: string; packet: ClientPacket }
  | { type: 'drop'; id: string }
export type HostReply =
  { type: 'deliver'; id: string; data: string; welcome?: boolean } | { type: 'fatal'; reason: string }

const send = (packet: HostReply) => self.postMessage(packet)
const notify = (id: string, packet: ServerPacket) =>
  send({ type: 'deliver', id, data: JSON.stringify(packet), welcome: packet.type === 'welcome' })
let game: ArenaRoom
let updated = 0
const members = new Set<string>()
const step = 1000 / HZ

function broadcast() {
  const packet: ServerPacket = { type: 'state', state: game.snapshot(), events: game.takeEvents() }
  const data = JSON.stringify(packet)
  for (const id of members) send({ type: 'deliver', id, data })
  updated = performance.now()
}
function add(id: string, alias: string) {
  const error = game.add(id, alias, true)
  if (error) return error
  members.add(id)
  notify(id, { type: 'welcome', id })
  broadcast()
}

function input(id: string, packet: ClientPacket) {
  if (packet.type === 'create') return '无效的联机指令'
  if (packet.type === 'join') {
    if (members.has(id)) return '已经在房间中'
    if (packet.code !== game.code) return '房间不存在或已关闭'
    return add(id, packet.alias)
  }
  if (!members.has(id)) return '请先进入房间'
  switch (packet.type) {
    case 'ready':
      if (game.ready(id)) broadcast()
      break
    case 'weather': {
      const error = game.setWeather(id, packet.weather)
      if (error) return error
      broadcast()
      break
    }
    case 'start': {
      const error = game.start(id)
      if (error) return error
      broadcast()
      break
    }
    case 'input':
      game.input(id, packet.sticks, packet.fire)
      break
    case 'reset':
      game.reset(id)
      break
  }
}
async function start({ options, root, code }: Extract<HostRequest, { type: 'open' }>) {
  const { map, airframe, mode, alias, weather } = options
  const place = placeById(map)
  if (!place) throw new Error('Unknown map')
  await loadElevation(place, root)
  const arena = makeArena(map, airframe)
  if (!arena) throw new Error('Invalid aircraft or map')
  game = new ArenaRoom(code, { map, airframe, mode, weather }, arena)
  if (add('1', alias)) throw new Error('Could not create a room')
  let last = performance.now(),
    carry = 0
  setInterval(() => {
    const now = performance.now()
    if (now - updated > 600000) {
      send({ type: 'fatal', reason: '房间空闲超时' })
      return
    }
    carry += Math.min(100, now - last)
    last = now
    const steps = Math.floor(carry / step)
    carry -= steps * step
    let due = false
    for (let i = 0; i < steps; i++) if (game.advance()) due = true
    if (due) broadcast()
  }, Math.floor(step))
}

self.onmessage = ({ data }: MessageEvent<HostRequest>) => {
  if (data.type === 'open') {
    void start(data).catch(() => send({ type: 'fatal', reason: '场地载入失败，请重试' }))
  } else if (data.type === 'drop') {
    if (members.delete(data.id)) {
      game.remove(data.id)
      broadcast()
    }
  } else {
    const error = input(data.id, data.packet)
    if (error) notify(data.id, { type: 'error', message: error })
  }
}
