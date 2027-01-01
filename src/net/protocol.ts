import type { Weather } from '../world/weather'
import type { Pose, Sticks, Vec } from '../sim/arena'

export const ARENA_PATH = '/soarfpv/ws'
export const MAX_PLAYERS = 8
export const MAX_ALIAS = 16
export const CODE_LENGTH = 6
export const SNAPSHOT_HZ = 20
export const ROUND_RULES = {
  race: { target: 3, seconds: 600 },
  battle: { target: 10, seconds: 180 },
} as const

export type Mode = 'race' | 'battle'
export type Phase = 'lobby' | 'countdown' | 'play' | 'result'
export type RoomOptions = { map: string; airframe: string; mode: Mode; weather?: Weather }
export type CreateRoom = RoomOptions & { alias: string }

/** Times are seconds. "next" is a zero-based gate index. */
export type PlayerState = {
  id: string
  alias: string
  slot: number
  ready?: boolean
  pose: Pose
  health: number
  score: number
  deaths: number
  respawn: number
  shield: number
  laps: number
  next: number
  lastLap: number | null
  bestLap: number | null
  finish: number | null
}

export type RoomState = RoomOptions & {
  /** Effective forecast. Its simulation clock is elapsed, including after a respawn. */
  weather: Weather
  code: string
  host: string
  round: number
  phase: Phase
  elapsed: number
  remaining: number
  target: number
  winner: string | null
  /** Standings, leader first. Use slot for stable colours. */
  players: PlayerState[]
}

export type ArenaEvent =
  | { type: 'shot'; id: string; from: Vec; to: Vec; hit: string | null }
  | { type: 'down'; id: string; p: Vec; by: string | null }
  | { type: 'respawn'; id: string; p: Vec }
  | { type: 'gate'; id: string; gate: number; laps: number }

/** Clients have no control over identity, the simulation clock, poses or scores. */
export type ClientPacket =
  | ({ type: 'create'; loading?: true } & CreateRoom)
  | { type: 'ready' }
  | { type: 'join'; loading?: true; code: string; alias: string }
  | { type: 'start' }
  | { type: 'weather'; weather: Weather }
  | { type: 'input'; sticks: Sticks; fire: boolean }
  | { type: 'reset' }

export type ServerPacket =
  | { type: 'welcome'; id: string }
  | { type: 'state'; state: RoomState; events: ArenaEvent[] }
  | { type: 'error'; message: string }
