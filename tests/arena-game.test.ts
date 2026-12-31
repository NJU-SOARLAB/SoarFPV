import assert from 'node:assert/strict'
import test from 'node:test'
import { ArenaRoom, HZ } from '../server/arena-game'
import { MAX_PLAYERS, SNAPSHOT_HZ } from '../src/net/protocol'
import type { Mode } from '../src/net/protocol'
import type { Arena, CourseGate, Pose, Sticks, Vec } from '../src/sim/arena'

const neutral: Sticks = { throttle: 0.5, yaw: 0, pitch: 0, roll: 0, assist: true }

class TestShip {
  last = neutral
  steps = 0
  destination?: Vec
  current: Pose

  constructor(p: Vec, turn: boolean) {
    this.current = {
      p,
      q: turn ? [0, 1, 0, 0] : [0, 0, 0, 1],
      v: [0, 0, 0],
      w: [0, 0, 0],
      rpm: 1000,
      energy: 1,
      crashed: false,
    }
  }

  pose() {
    return this.current
  }

  step(sticks: Sticks, dt: number) {
    assert.equal(dt, 1 / 120)
    this.last = sticks
    this.steps++
    if (this.destination) {
      // Reuse the pose buffer to exercise the pre-step gate sample.
      this.current.p.splice(0, 3, ...this.destination)
      this.destination = undefined
    }
  }
}

class Fixture implements Arena {
  gates: CourseGate[] = [
    { p: [0, 20, -5], forward: [0, 0, -1], radius: 2 },
    { p: [0, 20, -10], forward: [0, 0, -1], radius: 2 },
  ]
  ships: TestShip[] = []
  neutral = neutral
  hitRadius = 1
  wall = false

  spawn(slot: number, next: number, mode: Mode) {
    const p: Vec = mode === 'race' ? [0, 20, -5 * next] : [0, 20, 0 - 10 * slot]
    return (this.ships[slot] = new TestShip(p, mode === 'battle' && slot === 1))
  }

  obstructed(from: Vec, to: Vec) {
    return this.wall && (from[2] + 4) * (to[2] + 4) <= 0
  }
}

function run(room: ArenaRoom, ticks: number) {
  let snapshots = 0
  for (let i = 0; i < ticks; i++) if (room.advance()) snapshots++
  return snapshots
}

function playing(mode: Mode, count = 2) {
  const arena = new Fixture()
  const room = new ArenaRoom('ABCDEF', { mode, map: 'test', airframe: 'quad' }, arena)
  for (let i = 0; i < count; i++) assert.equal(room.add(String(i), '玩家' + i), undefined)
  assert.equal(room.start('0'), undefined)
  assert.equal(run(room, 3 * HZ), 3 * SNAPSHOT_HZ)
  assert.equal(room.snapshot().phase, 'play')
  const player = (slot: number) => room.snapshot().players.find((p) => p.slot === slot)!
  function fly(slot: number, z: number, x = 0) {
    arena.ships[slot].destination = [x, 20, z]
    room.advance()
  }
  return { arena, room, player, fly }
}

test('host permissions, capacity, countdown freeze, host migration and reusable slots', () => {
  const arena = new Fixture()
  const room = new ArenaRoom('ABCDEF', { mode: 'race', map: 'test', airframe: 'quad' }, arena)
  room.add('0', '房主')
  assert.ok(room.start('0'))
  for (let i = 1; i < MAX_PLAYERS; i++) assert.equal(room.add(String(i), '飞手'), undefined)
  assert.ok(room.add('extra', '飞手'))
  assert.ok(room.start('1'))
  assert.equal(room.start('0'), undefined)
  room.remove('0')
  assert.equal(room.snapshot().host, '1')
  assert.ok(room.add('late', '飞手'))
  assert.ok(room.start('1'))
  room.input('1', { ...neutral, throttle: 1 }, true)
  run(room, 2 * HZ)
  assert.equal(room.snapshot().remaining, 1)
  assert.equal(arena.ships[1].steps, 0)
  run(room, HZ + 1)
  assert.deepEqual(arena.ships[1].last, neutral)
  for (let i = 2; i < MAX_PLAYERS; i++) room.remove(String(i))
  assert.equal(room.snapshot().phase, 'lobby')
  assert.equal(room.add('new', '飞手'), undefined)
  assert.equal(room.snapshot().players.find((p) => p.id === 'new')?.slot, 0)
  assert.equal(room.start('1'), undefined)
  room.remove('1')
  assert.equal(room.snapshot().phase, 'lobby')
  assert.equal(room.snapshot().host, 'new')
})

test('120 Hz flight, 20 Hz snapshots, neutral controls and fire cut-off on input loss', () => {
  const { room, arena } = playing('battle')
  const ship = arena.ships[0]
  const command = { ...neutral, yaw: 1 }
  room.input('0', command, true)
  room.advance()
  assert.deepEqual(ship.last, command)
  assert.equal(run(room, HZ - 1), 20)
  assert.equal(ship.steps, 120)
  assert.deepEqual(ship.last, neutral)
  assert.equal(room.takeEvents().filter((e) => e.type === 'shot').length, 3)
  assert.equal(room.takeEvents().length, 0)
  room.input('0', neutral, true)
  room.input('0', neutral, false)
  room.advance()
  assert.equal(room.takeEvents().filter((e) => e.type === 'shot').length, 1)
})

test('race requires a directed crossing inside the next aperture, even after a reset', () => {
  const { room, player, fly, arena } = playing('race')
  fly(0, -7, 4) // misses the first circle
  fly(0, -12) // crosses the second gate out of order
  fly(0, -3) // wrong direction
  assert.equal(player(0).score, 0)
  fly(0, -7)
  assert.equal(player(0).next, 1)
  assert.equal(room.snapshot().players[0].id, '0')
  assert.deepEqual(room.takeEvents(), [{ type: 'gate', id: '0', gate: 0, laps: 0 }])
  room.reset('0')
  room.advance()
  assert.equal(player(0).respawn, 2)
  room.reset('0')
  run(room, 2 * HZ)
  assert.equal(player(0).next, 1)
  assert.equal(player(0).deaths, 1)
  assert.equal(player(0).shield, 0)
  assert.equal(arena.ships[0].current.p[2], -5)
  fly(0, -15)
  assert.equal(player(0).laps, 1)
  assert.equal(player(0).lastLap, (5 + 2 * HZ + 0.5) / HZ)
  assert.equal(player(0).next, 0)
  assert.equal(player(0).score, 2)
})

test('race interpolates crossing times, scores multiple gates per step and restarts cleanly', () => {
  const { room, player, fly } = playing('race')
  assert.equal(room.snapshot().target, 3)
  for (let slot = 0; slot < 2; slot++) {
    for (let lap = 0; lap < 3; lap++) {
      if (lap) fly(slot, 0)
      fly(slot, -20)
    }
    if (!slot) {
      assert.equal(room.snapshot().remaining, 30)
      assert.equal(room.snapshot().phase, 'play')
      assert.equal(player(0).finish, 4.5 / HZ)
      assert.equal(player(0).bestLap, 0.5 / HZ)
      assert.ok(Math.abs(player(0).lastLap! - 2 / HZ) < 1e-12)
      room.reset('0')
    }
  }
  const result = room.snapshot()
  assert.equal(result.phase, 'result')
  assert.equal(result.winner, '0')
  assert.equal(result.players[0].score, 6)
  assert.equal(result.players[1].finish, 9.5 / HZ)
  assert.equal(run(room, HZ), 0)
  assert.equal(room.snapshot().elapsed, result.elapsed)
  assert.ok(room.start('1'))
  assert.equal(room.start('0'), undefined)
  assert.equal(room.snapshot().round, 2)
  assert.equal(room.snapshot().winner, null)
  assert.equal(player(0).laps, 0)
  assert.equal(player(0).bestLap, null)
  assert.equal(player(1).finish, null)
  assert.deepEqual(room.takeEvents(), [])
})

test('race rejects a skipped gate behind the current one, then ends after the finish grace period', () => {
  const { room, arena, player, fly } = playing('race')
  arena.gates.reverse()
  fly(0, -20)
  assert.equal(player(0).score, 1)
  assert.equal(player(0).next, 1)
  arena.gates.reverse()
  for (let lap = 0; lap < 3; lap++) {
    fly(0, 0)
    fly(0, -20)
  }
  run(room, 30 * HZ - 1)
  assert.equal(room.snapshot().phase, 'play')
  room.advance()
  assert.equal(room.snapshot().winner, '0')
  assert.equal(player(1).finish, null)
})

test('touching the gate plane or rim alone does not score a pass', () => {
  const { player, fly } = playing('race')
  fly(0, -5)
  fly(0, 0, 2)
  fly(0, -8, 2)
  assert.equal(player(0).score, 0)
  fly(0, -5)
  fly(0, -6)
  assert.equal(player(0).score, 1)
})

test('shots stop at cover, hit only the nearest hull and have finite range', () => {
  const { room, arena, player } = playing('battle', 3)
  arena.wall = true
  room.input('0', neutral, true)
  room.advance()
  const [blocked] = room.takeEvents()
  assert.ok(blocked.type === 'shot')
  assert.equal(blocked.hit, null)
  assert.ok(Math.abs(blocked.to[2] + 4) < 0.01)
  assert.equal(player(1).health, 100)
  arena.wall = false
  run(room, 15)
  assert.equal(player(1).health, 75)
  assert.equal(player(2).health, 100)
  assert.deepEqual(room.takeEvents(), [{ type: 'shot', id: '0', from: [0, 20, 0], to: [0, 20, -9], hit: '1' }])
  arena.ships[1].destination = [3, 20, -10]
  arena.ships[2].destination = [0, 20, -200]
  run(room, 15)
  assert.equal(player(1).health, 75)
  assert.equal(player(2).health, 100)
  assert.deepEqual(room.takeEvents(), [{ type: 'shot', id: '0', from: [0, 20, 0], to: [0, 20, -160], hit: null }])
})

test('same-tick return fire, health, respawn protection and early shield cancellation', () => {
  const { room, player } = playing('battle')
  for (let shot = 0; shot < 4; shot++) {
    room.input('0', neutral, true)
    room.input('1', neutral, true)
    run(room, shot ? 15 : 1)
  }
  for (let i = 0; i < 2; i++) {
    assert.equal(player(i).health, 0)
    assert.equal(player(i).score, 1)
    assert.equal(player(i).deaths, 1)
    assert.equal(player(i).respawn, 2)
    assert.ok(player(i).pose.crashed)
  }
  assert.equal(room.takeEvents().filter((e) => e.type === 'down').length, 2)
  run(room, 2 * HZ)
  assert.equal(room.takeEvents().filter((e) => e.type === 'respawn').length, 2)
  assert.equal(player(0).shield, 2)
  room.input('0', neutral, true)
  room.advance()
  assert.equal(player(0).shield, 0)
  assert.equal(player(1).health, 100)
  room.input('1', neutral, true)
  room.advance()
  assert.equal(player(1).shield, 0)
  assert.equal(player(0).health, 75)
})

test('battle credits recent damage on reset, clears the attacker on respawn and ends at ten kills', () => {
  const { room, arena, player } = playing('battle')
  arena.ships[1].current.crashed = true
  room.advance()
  assert.equal(player(0).score, 0)
  assert.equal(player(1).deaths, 1)
  for (let kill = 1; kill <= 10; kill++) {
    run(room, 4 * HZ)
    room.input('0', neutral, true)
    room.advance()
    assert.equal(player(1).health, 75)
    room.reset('1')
    room.advance()
    assert.equal(player(0).score, kill)
    const down = room.takeEvents().find((e) => e.type === 'down' && e.by)
    assert.ok(down && down.type === 'down' && down.by === '0' && down.id === '1')
  }
  assert.equal(room.snapshot().phase, 'result')
  assert.equal(room.snapshot().winner, '0')
  assert.equal(room.start('0'), undefined)
  assert.equal(player(0).score, 0)
  assert.equal(player(1).health, 100)
  assert.equal(player(1).deaths, 0)
})

test('time limits end a tied match without assigning a winner by slot', () => {
  for (const mode of ['race', 'battle'] as const) {
    const { room } = playing(mode)
    const seconds = mode === 'race' ? 600 : 180
    run(room, HZ * seconds)
    const state = room.snapshot()
    assert.equal(state.phase, 'result')
    assert.equal(state.elapsed, seconds)
    assert.equal(state.remaining, 0)
    assert.equal(state.winner, null)
  }
})

test('matches wait for every graphical client to load, including after host migration', () => {
  const room = new ArenaRoom('ABCDEF', { map: 'test', mode: 'battle', airframe: 'quad' }, new Fixture())
  room.add('1', 'First', true)
  room.add('2', 'Second', true)
  room.add('3', 'Third', true)
  assert.equal(room.start('1'), '等待其他飞手加载场景')
  assert.equal(room.ready('1'), true)
  assert.equal(room.ready('1'), false)
  room.remove('1')
  assert.equal(room.ready('2'), true)
  assert.equal(room.start('2'), '等待其他飞手加载场景')
  assert.equal(room.ready('3'), true)
  assert.equal(room.start('2'), undefined)
  assert.equal(room.snapshot().phase, 'countdown')
})
