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
