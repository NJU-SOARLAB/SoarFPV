import { validWeather } from '../world/weather'
import { rateLimit } from '../sim/rates'
import { CODE_LENGTH, MAX_ALIAS, type ClientPacket } from './protocol'
export const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function axis(value: unknown, min = -1): value is number {
  return typeof value === 'number' && value >= min && value <= 1
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && !/\s/u.test(value)
}

export function parseCommand(packet: unknown): ClientPacket | string {
  const invalid = '无效的联机指令'
  if (!object(packet)) return invalid
  const { type, sticks, fire, mode, map, airframe } = packet
  const size = Object.keys(packet).length
  if ((type === 'start' || type === 'reset' || type === 'ready') && size === 1) return { type }
  if (type === 'weather' && size === 2 && validWeather(packet.weather)) return { type, weather: packet.weather }
  if (type === 'input' && size === 3 && object(sticks)) {
    const { throttle, yaw, pitch, roll, assist, flaps, brake, gearUp, horizon, rates, collective, cruise } = sticks
    if (
      Object.keys(sticks).length !==
      5 +
        Number(flaps !== undefined) +
        Number(brake !== undefined) +
        Number(gearUp !== undefined) +
        Number(collective !== undefined) +
        Number(cruise !== undefined) +
        Number(horizon !== undefined) +
        Number(rates !== undefined)
    )
      return invalid
    if (
      (collective !== undefined && !axis(collective)) ||
      (cruise !== undefined && typeof cruise !== 'boolean') ||
      (horizon !== undefined && (typeof horizon !== 'boolean' || (horizon && assist))) ||
      (rates !== undefined &&
        (!Array.isArray(rates) ||
          rates.length !== 3 ||
          !rates.every((v) => Number.isFinite(v) && Math.abs(v) <= rateLimit))) ||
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
      return {
        type,
        sticks: {
          throttle,
          yaw,
          pitch,
          roll,
          assist,
          flaps,
          brake,
          gearUp,
          collective,
          cruise,
          horizon,
          rates: rates as [number, number, number] | undefined,
        },
        fire,
      }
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
    fields === (packet.weather === undefined ? 5 : 6) &&
    (packet.weather === undefined || validWeather(packet.weather)) &&
    identifier(map) &&
    identifier(airframe) &&
    (mode === 'battle' || mode === 'race')
  )
    return { type, map, airframe, mode, alias, loading, weather: packet.weather }
  return invalid
}
