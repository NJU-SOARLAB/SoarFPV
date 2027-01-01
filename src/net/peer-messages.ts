import { sameWeather, siteWeather, validWeather } from '../world/weather'
import { frameById, supported } from '../sim/fleet'
import { placeById } from '../world/terrain'
import { MAX_ALIAS, MAX_PLAYERS, ROUND_RULES, type RoomOptions } from './protocol'

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function number(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e7
}
function id(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9][0-9]{0,8}$/.test(value)
}
function vector(v: unknown, n = 3) {
  return Array.isArray(v) && v.length === n && v.every(number)
}
function player(value: unknown) {
  if (
    !record(value) ||
    !id(value.id) ||
    typeof value.alias !== 'string' ||
    [...value.alias].length > MAX_ALIAS ||
    !number(value.slot) ||
    !Number.isInteger(value.slot) ||
    value.slot < 0 ||
    value.slot >= MAX_PLAYERS ||
    typeof value.ready !== 'boolean'
  )
    return false
  for (const field of ['health', 'score', 'deaths', 'respawn', 'shield', 'laps', 'next'])
    if (!number(value[field])) return false
  for (const field of ['finish', 'lastLap', 'bestLap'])
    if (value[field] !== null && !number(value[field])) return false
  const p = value.pose
  if (
    !record(p) ||
    !vector(p.p) ||
    !vector(p.q, 4) ||
    !vector(p.v) ||
    !vector(p.w) ||
    !number(p.rpm) ||
    !number(p.energy) ||
    typeof p.crashed !== 'boolean'
  )
    return false
  for (const field of ['vario', 'gear', 'flap', 'separation', 'collective', 'load', 'power', 'egt', 'fuelFlow'])
    if (p[field] !== undefined && !number(p[field])) return false
  if (p.nacelle !== undefined && (!number(p.nacelle) || p.nacelle < 0 || p.nacelle > 1)) return false
  if (p.cruise !== undefined && typeof p.cruise !== 'boolean') return false
  return (p.motors === undefined || vector(p.motors, 4)) && (p.surfaces === undefined || vector(p.surfaces))
}
function effect(e: unknown) {
  if (!record(e) || !id(e.id)) return false
  switch (e.type) {
    case 'shot':
      return vector(e.from) && vector(e.to) && (e.hit === null || id(e.hit))
    case 'down':
      return vector(e.p) && (e.by === null || id(e.by))
    case 'respawn':
      return vector(e.p)
    case 'gate':
      return number(e.gate) && number(e.laps)
    default:
      return false
  }
}

// Validate the remote host's packet before it reaches DOM strings, allocation,
// physics interpolation or event handlers. The map and aircraft cannot change.
export function peerReceiver(code: string) {
  let me: string | undefined, room: RoomOptions | undefined
  return (line: unknown): line is string => {
    if (typeof line !== 'string' || line.length > 65536) return false
    let packet: unknown
    try {
      packet = JSON.parse(line)
    } catch {
      return false
    }
    if (!record(packet)) return false
    if (packet.type === 'welcome') {
      if (!id(packet.id) || packet.id === '1' || me) return false
      me = packet.id
      return true
    }
    if (packet.type === 'error') return typeof packet.message === 'string' && packet.message.length <= 160
    const s = packet.state
    if (
      !me ||
      packet.type !== 'state' ||
      !record(s) ||
      s.code !== code ||
      s.host !== '1' ||
      !validWeather(s.weather) ||
      (s.mode !== 'battle' && s.mode !== 'race') ||
      s.target !== ROUND_RULES[s.mode].target ||
      !number(s.round) ||
      !number(s.elapsed) ||
      !number(s.remaining) ||
      typeof s.phase !== 'string' ||
      !['lobby', 'countdown', 'play', 'result'].includes(s.phase) ||
      (s.winner !== null && !id(s.winner)) ||
      !Array.isArray(s.players) ||
      s.players.length < 2 ||
      s.players.length > MAX_PLAYERS ||
      !s.players.every(player) ||
      !Array.isArray(packet.events) ||
      packet.events.length > 128 ||
      !packet.events.every(effect)
    )
      return false
    const ids = new Set(s.players.map((p) => p.id))
    if (
      !ids.has('1') ||
      !ids.has(me) ||
      ids.size !== s.players.length ||
      new Set(s.players.map((p) => p.slot)).size !== s.players.length
    )
      return false
    if (!room) {
      if (typeof s.airframe !== 'string' || typeof s.map !== 'string') return false
      const f = frameById(s.airframe),
        place = placeById(s.map)
      if (!f || !place || !supported(f, place.indoor)) return false
      room = { mode: s.mode, map: s.map, airframe: s.airframe }
    }
    const place = placeById(room.map)!
    return (
      s.map === room.map &&
      s.airframe === room.airframe &&
      s.mode === room.mode &&
      sameWeather(s.weather, siteWeather(place, s.weather))
    )
  }
}
