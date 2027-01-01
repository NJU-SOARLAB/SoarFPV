import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArenaRoom } from '../server/arena-game'
import { makeArena } from '../src/world/site'
import { peerReceiver } from '../src/net/peer-messages'
import { ArenaClient, type Dial } from '../src/net/client'

const code = '8H5GP9'
const options = { map: 'hangar', airframe: 'whoop3', mode: 'race' as const }
const welcome = JSON.stringify({ type: 'welcome', id: '2' })
function room() {
  const r = new ArenaRoom(code, options, makeArena(options.map, options.airframe)!)
  for (let i = 1; i <= 8; i++) assert.equal(r.add(String(i), 'Pilot-' + i), undefined)
  return r
}

test('the public client accepts a full room and all simulated packet types', () => {
  const accept = peerReceiver(code),
    r = room()
  assert.ok(accept(welcome))
  assert.equal(r.start('1'), undefined)
  for (let step = 0; step < 600; step++) {
    if (step === 400) r.reset('2')
    if (r.advance()) {
      assert.ok(accept(JSON.stringify({ type: 'state', state: r.snapshot(), events: r.takeEvents() })))
    }
  }
  const state = r.snapshot()
  assert.ok(
    accept(
      JSON.stringify({
        type: 'state',
        state,
        events: [
          { type: 'down', id: '2', by: '3', p: [0, 1, 2] },
          { type: 'respawn', id: '3', p: [1, 2, 3] },
          { type: 'gate', id: '1', gate: 1, laps: 2 },
          { type: 'shot', id: '1', from: [1, 1, 2], to: [1, 1, 3], hit: null },
        ],
      }),
    ),
  )
})

test('a guest rejects inconsistent room, telemetry, score and event data before rendering', () => {
  const r = room(),
    state = r.snapshot()
  const accept = peerReceiver(code)
  const data = { type: 'state', state, events: [] }
  assert.ok(!accept(JSON.stringify(data)))
  assert.ok(accept(welcome))
  assert.ok(!accept(welcome))
  assert.ok(accept(JSON.stringify(data)))
  for (const patch of [
    { host: '2' },
    { code: 'ABCDEF' },
    { mode: 'battle' },
    { map: 'garage' },
    { airframe: 'spark5' },
    { players: [] },
    { players: [state.players[0], state.players[0]] },
    { players: state.players.slice(1) },
    { round: [] },
    { remaining: 'bad' },
    { winner: 42 },
  ]) {
    assert.ok(!accept(JSON.stringify({ ...data, state: { ...state, ...patch } })))
  }
  for (const patch of [
    { slot: 8 },
    { slot: 1 },
    { score: '<span>' },
    { next: [] },
    { shield: null },
    { pose: { ...state.players[0].pose, p: [0, 1] } },
    { pose: { ...state.players[0].pose, motors: [1, 2, 3, '4'] } },
  ]) {
    const players = [{ ...state.players[0], ...patch }, ...state.players.slice(1)]
    assert.ok(!accept(JSON.stringify({ ...data, state: { ...state, players } })))
  }
  for (const message of [
    null,
    42,
    '____',
    'x'.repeat(70000),
    JSON.stringify({ ...data, events: [{ type: 'shot', id: '1', from: [], to: [1, 2, 3] }] }),
  ])
    assert.ok(!accept(message))
})

test('cancelling a peer launch closes its transport and late replies cannot enter a new room', async () => {
  const r = room(),
    client = new ArenaClient()
  let closed = 0
  const replies: ((data: string) => void)[] = []
  const connect: Dial = (_, onmessage) => {
    replies.push(onmessage)
    return {
      readyState: 1,
      bufferedAmount: 0,
      send() {},
      close() {
        closed++
      },
    }
  }
  const a = client.join(code, 'A', connect)
  client.leave()
  await assert.rejects(a, /已取消连接/)
  const b = client.join(code, 'B', connect)
  const update = JSON.stringify({ type: 'state', state: r.snapshot(), events: [] })
  replies[0](welcome)
  replies[0](update)
  assert.equal(client.id, '')
  replies[1](welcome)
  replies[1](update)
  assert.equal((await b).players.length, 8)
  client.leave()
  assert.equal(closed, 2)
})

// Use the same room and validation path as the static site's WebRTC worker.
for (const airframe of ['zmo', 'rift580', 'aura3s', 'omninxt']) {
  test('public match carries independent aircraft actuators · ' + airframe, () => {
    const map = airframe === 'omninxt' ? 'hangar' : 'field'
    const r = new ArenaRoom(code, { map, mode: 'race', airframe }, makeArena(map, airframe)!)
    r.add('1', 'One')
    r.add('2', 'Two')
    assert.equal(r.start('1'), undefined)
    const receive = peerReceiver(code)
    assert.ok(receive(welcome))
    for (let i = 0; i < 360; i++) r.advance()
    const stick = { throttle: 0.5, pitch: 0, roll: 0, yaw: 0, assist: true }
    let blended = false
    const ticks = airframe === 'zmo' ? 365 : 32
    for (let i = 0; i < ticks; i++) {
      for (const id of ['1', '2']) {
        r.input(
          id,
          airframe === 'zmo'
            ? { ...stick, cruise: id === '1' }
            : airframe === 'rift580'
              ? { ...stick, assist: false, collective: id === '1' ? 0.32 : -0.32 }
              : { ...stick, roll: id === '1' ? 0.32 : -0.32 },
          false,
        )
      }
      if (r.advance()) {
        const state = r.snapshot()
        assert.ok(receive(JSON.stringify({ type: 'state', state, events: r.takeEvents() })))
        const tilt = state.players.find((p) => p.id === '2')!.pose.nacelle
        if (tilt !== undefined && tilt > 0 && tilt < 1) blended = true
      }
    }
    const [a, b] = ['1', '2'].map((id) => r.snapshot().players.find((p) => p.id === id)!.pose)
    assert.ok(!a.crashed && !b.crashed)
    if (airframe === 'zmo') {
      assert.ok(blended)
      assert.equal(a.nacelle, 1)
      assert.equal(a.cruise, true)
      assert.equal(b.nacelle, 0)
      assert.equal(b.cruise, false)
      assert.ok(a.motors![2] < 0.01 && b.motors![2] > 0.1)
    } else if (airframe === 'rift580') {
      assert.ok(a.collective! > 0.3 && b.collective! < -0.3)
    } else {
      assert.ok(a.motors!.length === 4 && b.motors!.length === 4)
      assert.ok(a.q[2] * b.q[2] < 0)
    }
  })
}
