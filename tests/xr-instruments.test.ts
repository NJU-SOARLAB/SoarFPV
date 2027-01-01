import { still } from '../src/world/weather'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { PlayerState, RoomState } from '../src/net/protocol'
import { cold, neutral } from '../src/sim/aero'
import { fleet, frameById } from '../src/sim/fleet'
import { Flight, level, type Airspace } from '../src/sim/flight'
import { defaultKeys, keyText } from '../src/sim/keys'
import { Mission } from '../src/sim/mission'
import { Site } from '../src/world/site'
import { placeById } from '../src/world/terrain'
import {
  drawXRHUD,
  drawXRMenu,
  hitXRMenu,
  XR_HUD_HEIGHT,
  XR_HUD_WIDTH,
  XR_MENU_HEIGHT,
  XR_MENU_WIDTH,
  type XRInstrumentState,
} from '../src/view/xr/instruments'

const flat: Airspace = {
  elevation: 0,
  indoor: false,
  height: () => 0,
  collision: () => null,
  windAt: (_p, _t, v) => v.setScalar(0),
}
function state(id = 'spark5', air = true): XRInstrumentState {
  const f = frameById(id)!
  const ship = new Flight(f, flat)
  const stick = air ? neutral(f) : cold()
  if (air) ship.launch(30, f.cruise).step(stick)
  return {
    ship,
    controls: { device: 'keyboard', hint: (k) => keyText(defaultKeys[k]), stick, armPosition: undefined },
    xr: true,
    english: true,
  }
}

// Record Canvas draw calls without a browser, GPU or DOM.
function recording() {
  const lines: string[] = []
  const rotations: number[] = []
  const outlines: { color: string; weight: number }[] = []
  let depth = 0,
    width = 0,
    height = 0
  const noop = () => {}
  const ctx = {
    font: '',
    strokeStyle: '',
    lineWidth: 0,
    save() {
      depth++
    },
    restore() {
      depth--
      assert.ok(depth >= 0)
    },
    setTransform: noop,
    clearRect(x: number, y: number, w: number, h: number) {
      assert.deepEqual([x, y], [0, 0])
      width = w
      height = h
      lines.length = rotations.length = outlines.length = 0
    },
    fillText(value: string, x: number, y: number, maxWidth: number) {
      assert.ok(x >= 0 && x <= width && y >= 0 && y <= height && maxWidth > 0)
      assert.ok(!/NaN|Infinity|undefined/.test(value))
      lines.push(value)
    },
    fill: noop,
    stroke() {
      outlines.push({ color: this.strokeStyle, weight: this.lineWidth })
    },
    measureText: (value: string) => ({ width: value.length * 17 }),
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    fillRect: noop,
    roundRect: noop,
    arc: noop,
    translate: noop,
    rotate: (r: number) => rotations.push(r),
  }
  return {
    g: ctx as unknown as CanvasRenderingContext2D,
    lines,
    rotations,
    outlines,
    get text() {
      assert.equal(depth, 0)
      return lines.join(' ')
    },
    get size() {
      return [width, height]
    },
  }
}

test('XR menu uses top-left UV, excluding gaps, rounded corners and invalid coordinates', () => {
  const hit = (x: number, y: number) => hitXRMenu(x / XR_MENU_WIDTH, y / XR_MENU_HEIGHT)
  assert.equal(hit(512, 234), 'resume')
  assert.equal(hit(512, 348), 'recenter')
  assert.equal(hit(512, 462), 'exit')
  for (const [x, y] of [
    [95, 240],
    [96, 186],
    [927, 187],
    [512, 291],
    [512, 405],
    [512, 512],
    [NaN, 240],
    [512, Infinity],
    [-20, 200],
    [1030, 230],
  ]) {
    assert.equal(hit(x, y), undefined)
  }
  assert.equal(hit(104, 194), 'resume')
})

test('XR HUD repaints one surface across the fleet, switching aircraft-specific values and languages', () => {
  const canvas = recording()
  for (const frame of fleet) {
    const s = state(frame.id)
    drawXRHUD(canvas.g, s)
    assert.deepEqual(canvas.size, [XR_HUD_WIDTH, XR_HUD_HEIGHT])
    assert.ok(canvas.text.includes(frame.name))
    assert.match(canvas.text, /ARM.*AGL.*km\/h.*V\/S/)
    if (frame.kind === 'heli') assert.match(canvas.text, /rpm.*COL/)
    if (frame.kind === 'wing' && frame.tiltrotor) assert.match(canvas.text, /CRUISE.*TILT 90°/)
    if (frame.kind === 'wing' && frame.engine === 'jet') assert.match(canvas.text, /N1.*°C.*GEAR UP.*FUEL.*mL\/min/)
    drawXRHUD(canvas.g, { ...s, english: false })
    assert.match(canvas.text, /自稳.*离地.*空速.*升降/)
  }
})

test('XR hidden HUD clears stale numbers and keeps cold start, switch, disconnect and safety cues', () => {
  const canvas = recording(),
    s = state('turbine', false)
  s.hidden = true
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /left stick.*press A/)
  s.xr = false
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /E arm.*B cold start/)
  s.controls = { ...s.controls, armPosition: true }
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /DISARM.*ARM/)
  s.ship.power()
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /ECU self-test/)
  s.ship.launch(40, 48).step(neutral(s.ship.f))
  drawXRHUD(canvas.g, s)
  assert.equal(canvas.lines.length, 0)
  drawXRHUD(canvas.g, { ...s, xr: true, connected: false })
  assert.match(canvas.text, /Reconnect/)
  s.ship.dyn.separation = 0.8
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /STALL/)
  s.ship.dyn.separation = 0
  s.ship.agl = 3
  s.ship.vel.y = -0.8
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /Landing gear/)
  s.ship.dyn.gear = 1
  s.ship.dyn.energy = 0.06
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /Low fuel.*6%/)
  const heli = state('zen550')
  heli.ship.disarm()
  heli.ship.vel.y = -3
  heli.ship.agl = 1.5
  drawXRHUD(canvas.g, { ...heli, hidden: true })
  assert.match(canvas.text, /Raise collective/)
})

test('XR flight school shows the live guidance distance, hold time and aircraft-relative bearing', () => {
  const canvas = recording(),
    s = state()
  const site = new Site(placeById('field')!, s.ship.f)
  const ship = (s.ship = site.cold().launch(3, 0))
  const m = (s.mission = new Mission(site, 'school', ship))
  m.step(0.6)
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /1\/5.*Hold position.*1.4 s/)
  ship.pos.x = -4
  ship.q.copy(level(Math.PI / 2))
  m.step(0.1)
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /1\/5.*blue ring.*4.0 m/)
  assert.ok(Math.abs(canvas.rotations[0]) < 1e-6)
  ship.q.copy(level())
  drawXRHUD(canvas.g, s)
  assert.ok(Math.abs(canvas.rotations[0] - Math.PI / 2) < 1e-6)
  s.mission = new Mission(site, 'target', ship)
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /HITS 0\/10.*Right trigger/)
  s.mission = new Mission(site, 'trial', ship)
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /GATE 1\//)
})

test('XR multiplayer strip distinguishes countdown, progress, health and respawn', () => {
  const canvas = recording(),
    s = state()
  const me: PlayerState = {
    id: '1',
    alias: 'pilot',
    slot: 0,
    pose: s.ship.pose(),
    health: 67,
    score: 3,
    deaths: 1,
    respawn: 0,
    shield: 0,
    laps: 1,
    next: 3,
    lastLap: null,
    bestLap: null,
    finish: null,
  }
  const room: RoomState = {
    weather: { ...still },
    map: 'field',
    airframe: s.ship.f.id,
    mode: 'race',
    code: 'ABCDEF',
    host: '1',
    round: 1,
    phase: 'countdown',
    elapsed: 0,
    remaining: 2.2,
    target: 3,
    winner: null,
    players: [me],
  }
  s.net = { state: room, me }
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /Get ready.*3 s/)
  room.phase = 'play'
  room.remaining = 125
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /LAP 2\/3.*Gate 4.*02:05/)
  room.mode = 'battle'
  room.target = 10
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /PTS 3\/10.*Shield 67%/)
  me.respawn = 1.4
  drawXRHUD(canvas.g, s)
  assert.match(canvas.text, /Respawning.*2 s/)
})

test('XR menu highlights only the selected action, shows frame times and localizes retry', () => {
  const canvas = recording(),
    s = state('zmo')
  s.timing = { fps: 89.8, p95: 11.21, gpuMs: 5 }
  drawXRMenu(canvas.g, s, 'recenter')
  assert.deepEqual(canvas.size, [XR_MENU_WIDTH, XR_MENU_HEIGHT])
  assert.match(canvas.text, /90 FPS.*P95 11.2 ms.*trigger.*Resume.*Recenter view.*Exit VR/)
  assert.match(canvas.text, /Y Transition/)
  assert.equal(canvas.outlines.filter((o) => o.weight === 5).length, 1)
  s.ship.crash('触水')
  drawXRMenu(canvas.g, s)
  assert.match(canvas.text, /Water impact.*Fly again/)
  assert.equal(canvas.outlines.filter((o) => o.weight === 5).length, 0)
  drawXRMenu(canvas.g, { ...s, xr: false, english: false }, 'resume')
  assert.match(canvas.text, /触水.*扳机.*重新飞行.*视角复位.*退出 VR.*键盘.*T 倾转切换.*N 视角复位/)
})
