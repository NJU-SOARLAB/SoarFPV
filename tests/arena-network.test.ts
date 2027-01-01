import { forecasts, still } from '../src/world/weather'
import { makeArena } from '../src/world/site'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import type { TestContext } from 'node:test'
import { WebSocket } from 'ws'
import { attachArena } from '../server/arena'
import { ArenaRoom, HZ } from '../server/arena-game'
import { ArenaClient } from '../src/net/client'
import { ARENA_PATH, CODE_LENGTH } from '../src/net/protocol'
import type { ArenaEvent, RoomState, ServerPacket } from '../src/net/protocol'
import type { Arena, Pose, Sticks } from '../src/sim/arena'

const neutral: Sticks = { throttle: 0.5, yaw: 0, pitch: 0, roll: 0, assist: true }
const options = { map: 'valley', airframe: 'quad', mode: 'battle', alias: '飞手一' } as const

function fakeArena(): Arena {
  return {
    gates: [{ p: [0, 10, -10], forward: [0, 0, -1], radius: 2 }],
    hitRadius: 1,
    neutral,
    obstructed: () => false,
    spawn(slot) {
      const pose: Pose = {
        p: [0, 10, -20 * slot],
        q: [0, 0, 0, 1],
        v: [0, 0, -3],
        w: [0, 0, 0],
        rpm: 100,
        energy: 1,
        crashed: false,
      }
      return {
        pose: () => pose,
        step(controls, dt) {
          pose.p[2] += pose.v[2] * dt
          pose.rpm = controls.throttle * 200
        },
      }
    },
  }
}

async function fixture(t: TestContext, real = false) {
  const server = createServer()
  const stop = attachArena(
    server,
    real
      ? makeArena
      : (map, airframe) => (map === options.map && airframe === options.airframe ? fakeArena() : undefined),
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const host = '127.0.0.1:' + address.port
  const url = 'ws://' + host + ARENA_PATH
  const origin = 'http://' + host
  const socket = () => new WebSocket(url, { origin })
  const client = () => new ArenaClient(() => socket() as unknown as globalThis.WebSocket)
  t.after(async () => {
    stop()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })
  return { server, stop, client, socket, origin, url }
}

function until(client: ArenaClient, check: (state: RoomState) => boolean): Promise<RoomState> {
  if (client.state && check(client.state)) return Promise.resolve(client.state)
  return new Promise((resolve) => {
    client.onState = (state) => {
      if (!check(state)) return
      client.onState = undefined
      resolve(state)
    }
  })
}

test(
  'two real WebSocket clients create, join by code, fly, fight and transfer ownership',
  { timeout: 10_000 },
  async (t) => {
    const { client } = await fixture(t)
    const host = client()
    const guest = client()
    const events: ArenaEvent[] = []
    guest.onEvent = (event) => events.push(event)
    const created = await host.create(options)
    assert.equal(created.phase, 'lobby')
    assert.equal(created.host, host.id)
    assert.equal(created.code.length, CODE_LENGTH)
    const joined = await guest.join(' ' + created.code.toLowerCase() + ' ', '  飞手二  ')
    await until(host, (state) => state.players.length === 2)
    assert.equal(joined.code, created.code)
    assert.equal(joined.airframe, options.airframe)
    assert.equal(joined.map, options.map)
    assert.equal(joined.mode, options.mode)
    assert.equal(guest.me?.alias, '飞手二')
    assert.notEqual(host.id, guest.id)
    assert.equal(host.sample('missing'), undefined)

    const denied = new Promise<string>((resolve) => {
      guest.onError = resolve
    })
    guest.start()
    assert.match(await denied, /房主/)
    assert.equal(guest.state?.phase, 'lobby')
    host.start()
    const countdown = await until(guest, (s) => s.phase === 'countdown')
    assert.equal(countdown.round, 1)
    assert.ok(countdown.remaining > 0)
    await assert.rejects(client().join(created.code, '迟到'), /已经开始/)
    await until(host, (s) => s.phase === 'play')
    host.input({ ...neutral, throttle: 0.85 }, true)
    const live = await until(guest, (s) => s.players.some((p) => p.health < 100))
    assert.equal(live.players.find((p) => p.id === host.id)?.pose.rpm, 170)
    assert.ok(events.some((e) => e.type === 'shot' && e.hit === guest.id && e.id === host.id))
    assert.ok(guest.sample(host.id))
    assert.equal(guest.sample(guest.id)?.crashed, false)
    guest.reset()
    await until(host, (s) => s.players.some((p) => p.respawn > 0))
    assert.equal(host.me?.score, 1)
    await until(guest, (s) => s.players.some((p) => p.respawn > 0))
    assert.ok(events.some((e) => e.type === 'down' && e.id === guest.id && e.by === host.id))
    assert.equal(guest.sample(guest.id)?.crashed, true)

    let unexpected = false
    host.onClose = () => {
      unexpected = true
    }
    host.leave()
    const lobby = await until(guest, (s) => s.phase === 'lobby')
    assert.equal(lobby.host, guest.id)
    assert.equal(lobby.players.length, 1)
    assert.equal(lobby.players[0].health, 100)
    assert.equal(host.state, null)
    assert.equal(unexpected, false)
    const again = await host.join(lobby.code, '重连')
    assert.equal(again.host, guest.id)
    assert.equal(again.players.length, 2)
    assert.equal(host.me?.slot, 0)
  },
)

test(
  'failed joins release the socket, client retries, shutdown resets state exactly once',
  { timeout: 4000 },
  async (t) => {
    const { client, stop, server } = await fixture(t)
    const pilot = client()
    const errors: string[] = []
    pilot.onError = (error) => errors.push(error)
    await assert.rejects(pilot.join('ABCDEF', '飞手'), /不存在/)
    await assert.rejects(pilot.create({ ...options, airframe: 'unavailable' }), /不可用/)
    await assert.rejects(pilot.create({ ...options, alias: '<b>script' }), /昵称/)
    assert.equal(errors.length, 3)
    assert.equal(pilot.state, null)
    await pilot.create(options)
    assert.equal(pilot.me?.alias, options.alias)
    const disconnected = new Promise<void>((resolve) => {
      pilot.onClose = resolve
    })
    stop()
    stop()
    await disconnected
    assert.equal(pilot.state, null)
    assert.equal(pilot.id, '')
    assert.equal(errors.length, 4)
    assert.equal(server.listenerCount('upgrade'), 0)
  },
)

test(
  'only same-origin browser upgrades are accepted and other WebSocket paths stay available',
  { timeout: 4000 },
  async (t) => {
    const { server, origin, url } = await fixture(t)
    for (const value of [
      undefined,
      'null',
      'http://example.org',
      origin + '.invalid',
      origin.replace('http', 'https'),
    ]) {
      const socket = new WebSocket(url, { origin: value })
      await assert.rejects(once(socket, 'open'), /403/)
    }
    server.on('upgrade', (req, socket) => {
      if (req.url === '/hmr') socket.end('HTTP/1.1 418 Other service\r\nConnection: close\r\n\r\n')
    })
    const other = new WebSocket(url.replace(ARENA_PATH, '/hmr'))
    await assert.rejects(once(other, 'open'), /418/)
    const proxied = new WebSocket(url, {
      origin: origin.replace('http', 'https'),
      headers: { 'X-Forwarded-Proto': 'https' },
    })
    await once(proxied, 'open')
    proxied.close()
    await once(proxied, 'close')
  },
)

test(
  'malformed, binary, oversized and excessive messages are contained to the offending connection',
  { timeout: 4000 },
  async (t) => {
    const { socket, client } = await fixture(t)
    const healthy = client()
    const room = await healthy.create(options)
    for (const [data, expected] of [
      ['{', 1007],
      [Buffer.from('hello'), 1003],
      ['x'.repeat(1025), 1009],
    ] as const) {
      const peer = socket()
      await once(peer, 'open')
      peer.send(data)
      const [code] = await once(peer, 'close')
      assert.equal(code, expected)
    }
    const spam = socket()
    await once(spam, 'open')
    for (let i = 0; i < 30; i++) spam.send('{"type":"reset"}')
    const [code] = await once(spam, 'close')
    assert.equal(code, 1008)
    assert.equal((await client().join(room.code, '二号')).players.length, 2)
  },
)

test('commands cannot inject a pose, score, identity, timer or invalid control', { timeout: 4000 }, async (t) => {
  const { socket } = await fixture(t)
  const input = { type: 'input', sticks: neutral, fire: false }
  for (const packet of [
    { ...input, pose: [1, 2, 3] },
    { ...input, sticks: { ...neutral, yaw: 2 } },
    { ...input, sticks: { ...neutral, flaps: 2 } },
    { ...input, sticks: { ...neutral, brake: 'yes' } },
    { ...input, sticks: { ...neutral, gearUp: 1 } },
    { ...input, sticks: { ...neutral, extra: false } },
    { ...input, sticks: { ...neutral, throttle: -0.1 } },
    { ...input, sticks: { ...neutral, pitch: null } },
    { ...input, fire: 1 },
    { type: 'create', ...options, score: 100 },
    { type: 'start', id: '1' },
    { type: 'reset', elapsed: 1 },
  ]) {
    // One fresh protocol session per malformed request isolates input
    // validation from the separate request-rate test.
    const peer = socket()
    await once(peer, 'open')
    peer.send(JSON.stringify(packet))
    const [data] = await once(peer, 'message')
    assert.deepEqual(JSON.parse(data.toString()), { type: 'error', message: '无效的联机指令' })
    peer.close()
    await once(peer, 'close')
  }
})

test('client interpolates remotes, bounds camera prediction and snaps immediately on reset', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const sent: string[] = []
  const socket = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 0,
    close() {},
    send(data: string) {
      sent.push(data)
    },
  } as unknown as globalThis.WebSocket
  const client = new ArenaClient(() => socket)
  const deliver = (packet: ServerPacket) =>
    socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(packet) }))
  const game = new ArenaRoom('ABCDEF', { map: options.map, airframe: options.airframe, mode: 'battle' }, fakeArena())
  game.add('a', 'A')
  game.add('b', 'B')
  game.start('a')
  for (let i = 0; i < HZ * 3; i++) game.advance()
  const connected = client.create(options)
  socket.onopen?.(new Event('open'))
  deliver({ type: 'welcome', id: 'a' })
  deliver({ type: 'state', state: game.snapshot(), events: [] })
  await connected
  for (let i = 0; i < 6; i++) game.advance()
  now += 50
  const frame = game.snapshot()
  frame.players[0].pose.w = [0, 1, 0]
  frame.players[1].pose.q = [0, 1, 0, 0]
  deliver({ type: 'state', state: frame, events: [] })
  now += 25
  const local = client.sample('a')!
  const remote = client.sample('b')!
  assert.ok(Math.abs(local.p[2] + 0.225) < 1e-9)
  assert.ok(Math.abs(local.q[1] - Math.sin(0.025 / 2)) < 1e-9)
  assert.ok(Math.abs(remote.p[2] + 20.075) < 1e-9)
  assert.ok(Math.abs(remote.q[1] - Math.SQRT1_2) < 1e-9)
  assert.ok(Math.abs(client.me!.pose.p[2] + 0.15) < 1e-9)
  now += 1000
  assert.ok(Math.abs(client.sample('a')!.p[2] + 0.375) < 1e-9)
  client.input(neutral)
  client.input(neutral)
  client.input(neutral, true)
  client.input(neutral, false)
  assert.deepEqual(
    sent.map((s) => JSON.parse(s).type),
    ['create', 'input', 'input', 'input'],
  )
  game.reset('a')
  game.advance()
  deliver({ type: 'state', state: game.snapshot(), events: game.takeEvents() })
  assert.ok(client.sample('a')!.crashed)
  assert.deepEqual(client.sample('a'), client.me?.pose)
  client.leave()
})

test('room capacity is reclaimed after the last member disconnects', { timeout: 5000 }, async (t) => {
  const { client, socket } = await fixture(t)
  const last = socket()
  const creator = new ArenaClient(() => last as unknown as globalThis.WebSocket)
  const first = await creator.create(options)
  const others = await Promise.all(Array.from({ length: 23 }, () => client().create(options)))
  assert.equal(new Set([first, ...others].map((s) => s.code)).size, 24)
  await assert.rejects(client().create(options), /房间数/)
  const closed = once(last, 'close')
  creator.leave()
  await closed
  await assert.rejects(client().join(first.code, '迟到'), /不存在/)
  assert.equal((await client().create(options)).phase, 'lobby')
})

test(
  'idle timeouts reclaim both unjoined sockets and responsive but inactive rooms',
  { timeout: 4000 },
  async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] })
    let now = 0
    t.mock.method(performance, 'now', () => now)
    const { socket, client } = await fixture(t)
    const waiting = socket()
    await once(waiting, 'open')
    now = 10_001
    const idle = once(waiting, 'close')
    t.mock.timers.tick(10_000)
    const [status, reason] = await idle
    assert.equal(status, 1008)
    assert.equal(reason.toString(), 'Idle timeout')

    const member = socket()
    const host = new ArenaClient(() => member as unknown as globalThis.WebSocket)
    const room = await host.create(options)
    now += 600_001
    // Confirm the server has processed a fresh pong. A rejected start must not extend the room timer.
    member.pong()
    const denied = new Promise<string>((resolve) => {
      host.onError = resolve
    })
    host.start()
    assert.match(await denied, /至少/)
    const closed = once(member, 'close')
    t.mock.timers.tick(10_000)
    const [code, message] = await closed
    assert.equal(code, 1008)
    assert.equal(message.toString(), 'Idle timeout')
    await assert.rejects(client().join(room.code, '迟到'), /不存在/)
  },
)

test(
  'eight pilots race the real EDF model with independent gear state and host transfer',
  { timeout: 20000 },
  async (t) => {
    const { socket } = await fixture(t, true)
    const enter = () => new ArenaClient(() => socket() as unknown as globalThis.WebSocket, true)
    const pilots = Array.from({ length: 8 }, enter)
    const [host, ...others] = pilots
    const room = await host.create({ mode: 'race', airframe: 'vector', map: 'field', alias: 'Pilot 1' })
    await Promise.all(others.map((pilot, i) => pilot.join(room.code, 'Pilot ' + (i + 2))))
    const lobby = await until(host, (state) => state.players.length === 8)
    assert.equal(new Set(lobby.players.map((x) => x.slot)).size, 8)
    assert.ok(lobby.players.every((p) => p.ready === false))
    await assert.rejects(enter().join(room.code, 'Overflow'), /房间已满/)
    for (const pilot of pilots) pilot.ready()
    await until(host, (s) => s.players.every((p) => p.ready))
    host.start()
    await Promise.all(pilots.map((pilot) => until(pilot, (s) => s.phase === 'play')))
    const extend = new Set(pilots.slice(0, 4).map((p) => p.id))
    for (const pilot of pilots) pilot.input({ ...neutral, throttle: 0.63, gearUp: !extend.has(pilot.id) })
    const states = await Promise.all(pilots.map((pilot) => until(pilot, (s) => s.elapsed > 1.94)))
    for (const state of states) {
      for (const p of state.players) {
        assert.equal(p.pose.gear, extend.has(p.id) ? 1 : 0)
        assert.ok(!p.respawn && !p.pose.crashed)
        assert.equal(p.next, 1)
        assert.ok(p.pose.v.every((v) => Number.isFinite(v)))
      }
    }
    host.leave()
    const migrated = await until(others[0], (s) => s.players.length === 7)
    assert.ok(others.some((p) => p.id === migrated.host))
    assert.equal(migrated.phase, 'play')
    for (const pilot of others) pilot.leave()
  },
)

test(
  'WebSocket weather is host-only during flight, late lobby guests inherit it and ownership really moves',
  { timeout: 15000 },
  async (t) => {
    const { client } = await fixture(t, true)
    const host = client(),
      guest = client(),
      late = client()
    const opts = {
      map: 'meadow',
      airframe: 'spark5',
      mode: 'battle' as const,
      alias: 'Pilot',
      weather: forecasts.ridge,
    }
    const start = await host.create(opts)
    assert.deepEqual(start.weather, forecasts.ridge)
    const joined = await guest.join(start.code, 'Guest')
    assert.deepEqual(joined.weather, forecasts.ridge)
    const denied = () =>
      new Promise<string>((resolve) => {
        guest.onError = resolve
        guest.setWeather(forecasts.calm)
      })
    assert.match(await denied(), /房主/)
    host.setWeather(forecasts.cumulus)
    await until(guest, (s) => s.weather.thermals === forecasts.cumulus.thermals)
    const third = await late.join(start.code, 'Late')
    assert.deepEqual(third.weather, forecasts.cumulus)
    await until(host, (s) => s.players.length === 3)
    host.start()
    await until(guest, (s) => s.phase === 'play' && s.elapsed > 0.35)
    assert.match(await denied(), /房主/)
    assert.deepEqual(guest.state!.weather, forecasts.cumulus)
    const boundary = guest.state!.elapsed
    host.setWeather(forecasts.wave)
    const wind = await until(guest, (s) => s.weather.mountainWave === 100)
    assert.ok(wind.elapsed >= boundary)
    assert.equal(wind.phase, 'play')
    assert.deepEqual(wind.weather, forecasts.wave)
    host.leave()
    const handover = await until(guest, (s) => s.host === guest.id)
    assert.equal(handover.phase, 'play')
    assert.deepEqual(handover.weather, forecasts.wave)
    guest.setWeather(still)
    const reset = await until(late, (s) => s.weather.wind === 0)
    assert.equal(reset.phase, 'play')
    assert.equal(reset.round, start.round + 1)
    assert.deepEqual(reset.weather, still)
    guest.leave()
    const solo = await until(late, (s) => s.players.length === 1)
    assert.equal(solo.phase, 'lobby')
    assert.equal(solo.host, late.id)
    late.setWeather(forecasts.circuit)
    await until(late, (s) => s.weather.wind === forecasts.circuit.wind)
    late.leave()
  },
)
