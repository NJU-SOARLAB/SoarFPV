// Runs only in the test browser against the Vite development server.
// Exercise the same game loop with a reproducible virtual clock. The
// virtual timestep is independent of the measured wall clock and GPU.
import { GPUTimer, RenderTarget, UnsignedByteType } from 'three/webgpu'
import { readVisibility, checkTurns } from './visibility-check.mjs'
import { Game } from '../src/view/game.ts'
import { requestGpu } from '../src/view/gpu.ts'
import { Inputs } from '../src/sim/input.ts'
import { frameById, supported } from '../src/sim/fleet.ts'
import { STEP } from '../src/sim/flight.ts'
import { forecasts } from '../src/world/weather.ts'
import { Site } from '../src/world/site.ts'
import { loadTerrain } from '../src/world/load.ts'
import { placeById } from '../src/world/terrain.ts'
import { prefs } from '../src/ui/common.ts'

const quantile = (a, p) =>
  a.length
    ? +a
        .slice()
        .sort((a, b) => a - b)
        [Math.floor((a.length - 1) * p)].toFixed(3)
    : null
const summary = (a) => ({ p50: quantile(a, 0.5), p95: quantile(a, 0.95), max: quantile(a, 1) })
const raf = () => new Promise(requestAnimationFrame)

// Supplying a flight scenario opts out of the legacy scripted camera path.
// Set the weather before Game constructs the sky, flight and HUD.
export function benchmarkScenario({ siteId, frameId, forecastId, airflow = false, rollDps = 0 }) {
  const place = placeById(siteId)
  if (!place) throw Error('Unknown benchmark site ' + siteId)
  const frame = frameById(frameId ?? (place.indoor ? 'whoop3' : 'spark5'))
  if (!frame || !supported(frame, place.indoor)) throw Error('Invalid FRAME for ' + siteId)
  const live = !!(frameId || forecastId || airflow)
  if (live && rollDps !== 0) throw Error('ROLL_DPS requires the scripted benchmark path')
  const forecast = forecastId ?? 'calm'
  if (!Object.hasOwn(forecasts, forecast)) throw Error('Unknown FORECAST ' + forecast)
  const weather = forecasts[forecast]
  if (live && ((place.indoor && forecast !== 'calm') || (place.night && weather.thermals)))
    throw Error('Unavailable forecast on ' + siteId)
  return { place, frame, live, forecast, weather, airflow }
}

// Prime the previous timestamp once. The first interval carries one
// nanosecond of headroom for floating point subtraction at a STEP boundary.
export const liveTimestamp = (i) => 1000 + ((i + 1) * 1000) / 60 + 1e-6

export function observeFlight(game, scenario) {
  const { site, ship, hud, scene } = game
  const { forecast, airflow, frame, place } = scenario
  const runway = site.height(0, 0)
  const gliding = !!frame.sailplane
  const expectFlow = airflow && !site.stillAir
  const clouds = site.air.hasClouds
  const volume = scene.clouds?.volume
  if (clouds && !volume) throw Error('Missing cumulus volume')
  if (forecast === 'cumulus' && !clouds) throw Error('Cumulus forecast disabled')
  const point = () => ({
    seconds: ship.time,
    position: ship.pos.toArray(),
    aboveRunway: ship.pos.y - runway,
    clearance: ship.agl,
    airspeed: ship.vel.distanceTo(ship.wind),
    velocity: ship.vel.toArray(),
    wind: ship.wind.toArray(),
    distance: ship.distance,
  })
  const release = point()
  if (
    gliding &&
    place.id === 'meadow' &&
    ['calm', 'cumulus'].includes(forecast) &&
    Math.abs(release.aboveRunway - 160) > 0.001
  )
    throw Error('Unexpected glider release height')
  const saved = []
  const count = { flow: 0, radar: 0, lift: 0, volume: 0 }
  let sampling = false,
    cloudTime = 0
  function hook(owner, method, before) {
    const prior = owner[method]
    const original = Object.getOwnPropertyDescriptor(owner, method)
    owner[method] = function (...args) {
      if (sampling) before(...args)
      return prior.apply(this, args)
    }
    saved.push(() => {
      if (original) Object.defineProperty(owner, method, original)
      else delete owner[method]
    })
  }
  hook(hud.flow, 'plot', () => count.flow++)
  hook(hud.flow, 'radar', () => count.radar++)
  hook(hud, 'liftInstrument', () => count.lift++)
  if (volume) {
    hook(volume, 'onBeforeRender', () => {
      if (volume.visible && volume.count) count.volume++
    })
    hook(volume, 'advance', (_eye, _frustum, clock) => {
      cloudTime = clock
    })
  }
  let start,
    time = ship.time,
    priorCloudDraws = 0,
    frames = 0
  let minAltitude = Infinity,
    maxAltitude = -Infinity,
    minAirspeed = Infinity,
    maxAirspeed = 0
  let minClouds = Infinity,
    maxClouds = 0,
    maxWind = 0
  return {
    begin(tick) {
      sampling = tick >= 0
      priorCloudDraws = count.volume
      if (tick === 0) start = point()
    },
    sample() {
      const d = ship.dyn
      if (game.ship !== ship || ship.phase !== 'live' || d.onGround || !ship.flown || ship.fault)
        throw Error('Interrupted flight at ' + ship.time)
      if (!(Math.abs(ship.time - time - 2 * STEP) < 1e-7)) throw Error('Flight clock discontinuity at ' + ship.time)
      time = ship.time
      if (gliding && (ship.throttle !== 0 || d.thrust !== 0 || d.rotor !== 0 || d.power !== 0 || !(d.airspeed > 0)))
        throw Error('Glider is not coasting under aerodynamic forces')
      if (!sampling) return
      frames++
      const above = ship.pos.y - runway
      const speed = ship.vel.distanceTo(ship.wind)
      const n = volume?.visible ? volume.count : 0
      minAltitude = Math.min(minAltitude, above)
      maxAltitude = Math.max(maxAltitude, above)
      minAirspeed = Math.min(minAirspeed, speed)
      maxAirspeed = Math.max(maxAirspeed, speed)
      minClouds = Math.min(minClouds, n)
      maxClouds = Math.max(maxClouds, n)
      maxWind = Math.max(maxWind, ship.wind.length())
      if (clouds && (Math.abs(cloudTime - time) > 1e-7 || !n || count.volume === priorCloudDraws))
        throw Error('Missing or stale volumetric cloud draw at ' + time)
      if ((!clouds && n) || (!expectFlow && (count.flow || count.radar))) throw Error('Unexpected weather overlay')
      if (expectFlow && (count.flow !== frames || count.radar !== frames))
        throw Error('Missing airflow overlay at ' + time)
      if (gliding && count.lift !== frames) throw Error('Missing soaring instruments')
    },
    result() {
      const end = point()
      if (
        !start ||
        !frames ||
        !(end.distance > start.distance) ||
        (!site.stillAir && !maxWind) ||
        !(minAirspeed >= 0)
      )
        throw Error('No moving flight or wind sample')
      return {
        forecast,
        airflow,
        gliding,
        weather: { ...site.air.weather },
        release,
        start,
        end,
        frames,
        steps: 2 * frames,
        minAltitude,
        maxAltitude,
        minAirspeed,
        maxAirspeed,
        maxWind,
        minClouds,
        maxClouds,
        draws: { ...count },
      }
    },
    dispose() {
      for (const restore of saved) restore()
    },
  }
}

// Only the final display-referred colour changes destination. Keep the full
// scene pipeline and the separate HUD draw, but bypass browser presentation.
function textureOutput(game, width, height) {
  const { renderer, resize } = game
  const flight = document.querySelector('#flight')
  const display = flight.style.display
  const automatic = renderer.frameAutoUpdate
  const previous = renderer.getRenderTarget()
  const acquire = Object.getOwnPropertyDescriptor(renderer, 'acquireSurface')
  const target = new RenderTarget(width, height, { depthBuffer: false, type: UnsignedByteType })
  target.texture.name = 'Benchmark final colour (unpresented)'
  resize.disconnect()
  flight.style.display = 'none'
  renderer.frameAutoUpdate = false
  renderer.acquireSurface = () => {}
  renderer.setRenderTarget(target)
  return {
    target,
    restore() {
      renderer.setRenderTarget(previous)
      renderer.frameAutoUpdate = automatic
      if (acquire) Object.defineProperty(renderer, 'acquireSurface', acquire)
      else delete renderer.acquireSurface
      flight.style.display = display
      resize.observe(game.canvas)
      target.dispose()
    },
  }
}

// Three r188 normally resolves queries at the next animation frame. In
// manual mode the final frame has no successor. Only one readback can be in
// flight, and full query sets can be waiting behind it.
async function finishTimers(backend) {
  const pool = backend.timestampQueryPool
  if (!pool) return
  do {
    if (pool.pendingResolve) await pool.pendingResolve
    if (pool.isDisposed) return
    backend.resolveTimestamps()
  } while (pool.pendingResolve)
}

// A short scanline is enough to reject an untouched RGBA8 attachment.
// This readback is opt-in and happens after both timing endpoints.
async function verifyOutput(renderer, target) {
  const width = Math.min(64, target.width)
  const x = Math.floor((target.width - width) / 2)
  const pixels = await renderer.readRenderTargetPixelsAsync(target, x, Math.floor(target.height / 2), width, 1)
  let peak = 0
  for (let i = 0; i < pixels.length; i += 4)
    if (pixels[i + 3]) peak = Math.max(peak, pixels[i], pixels[i + 1], pixels[i + 2])
  if (!peak) throw Error('No visible colour in the benchmark output texture')
  return { sampledPixels: width, peak }
}

export async function benchmark({
  siteId,
  frameId,
  forecastId,
  airflow = false,
  frameTarget = 'canvas',
  fpv = false,
  rollDps = 0,
  upscale = 'native',
  shutter = 18,
  temporal = true,
  cycles,
  width,
  height,
  trace = false,
  sampleEvery = 6,
  profile = false,
  gpuPasses = false,
  verify = false,
  bundlePairs = 0,
}) {
  if (!['canvas', 'texture'].includes(frameTarget)) throw Error('Invalid frame target')
  const textureMode = frameTarget === 'texture'
  const { reconstruction, renderScales } = await import('../src/view/lens.ts')
  if (reconstruction(upscale) !== upscale) throw Error('Invalid reconstruction mode')
  const scenario = benchmarkScenario({ siteId, frameId, forecastId, airflow, rollDps })
  const { place, frame, live, weather } = scenario
  Object.assign(prefs, {
    ...weather,
    airflow,
    quality: 'high',
    upscale,
    shutter,
    temporal,
    air: true,
    assist: true,
    camera: fpv ? 'fpv' : 'chase',
    hud: true,
    mode: 'free',
    fps: false,
    frame: frame.id,
    place: siteId,
  })
  const controls = new Inputs()
  const device = await requestGpu()
  if (profile) performance.setResourceTimingBufferSize(4096)
  const loading = performance.now()
  await loadTerrain(place)
  const siteReady = performance.now()
  const site = new Site(place, frame)
  if (live) site.air.configure(weather)
  const game = new Game(device, site, controls, 'free')
  try {
    const built = performance.now()
    let assetsReady
    await game.launch((_, done, total) => {
      if (assetsReady === undefined && total && done === total) assetsReady = performance.now()
    })
    cancelAnimationFrame(game.frameHandle)
    const launched = performance.now()
    const startupMs = {
      terrain: +(siteReady - loading).toFixed(1),
      buildScene: +(built - siteReady).toFixed(1),
      assets: +(assetsReady - built).toFixed(1),
      firstFrame: +(launched - assetsReady).toFixed(1),
      total: +(launched - loading).toFixed(1),
    }
    const { renderer, canvas } = game
    if (canvas.width !== width || canvas.height !== height)
      throw Error('Unexpected render size ' + canvas.width + '×' + canvas.height)
    const pipeline = {
      backend: renderer.backend.isWebGPUBackend ? 'webgpu' : 'unknown',
      reversedDepth: renderer.reversedDepthBuffer,
      samples: game.lens.resolution.samples,
      outputSamples: renderer.samples,
      internal: game.lens.resolution,
      shutter,
      postProcessing: !!game.lens,
      hud: prefs.hud,
      shadowSize: game.scene.sun.shadow.mapSize.width,
      pixelRatio: renderer.getPixelRatio(),
    }
    if (
      pipeline.internal.width !== Math.floor(width * renderScales[upscale]) ||
      pipeline.internal.height !== Math.floor(height * renderScales[upscale]) ||
      pipeline.internal.temporal !== temporal ||
      pipeline.backend !== 'webgpu' ||
      !pipeline.reversedDepth ||
      !pipeline.postProcessing ||
      !pipeline.hud ||
      pipeline.shadowSize !== 2048 ||
      pipeline.pixelRatio !== 1
    )
      throw Error('Unexpected Ultra pipeline ' + JSON.stringify(pipeline))
    if (pipeline.samples !== 4) throw Error('Adapter did not provide 4x MSAA. This is not comparable to Ultra.')
    const timer = new GPUTimer(renderer)
    const jobs = [],
      gpu = [],
      cpu = [],
      intervals = [],
      calls = [],
      triangles = []
    // Nested measurement boundaries reuse the existing timestamp pairs.
    // No transfers or synchronization are inserted between the passes.
    const compactTimer = new GPUTimer(renderer),
      drawTimer = new GPUTimer(renderer)
    const compact = [],
      gpuDraw = []
    const visibility = game.scene.cull
    const instruments = game.hud.draw
    let measuring = false,
      culled = false,
      hudDrawn = false
    game.hud.draw = (frame) => {
      instruments.call(game.hud, frame)
      hudDrawn = true
    }
    game.scene.cull = (renderer) => {
      if (measuring) compactTimer.begin()
      visibility.call(game.scene, renderer)
      culled = true
      if (measuring) {
        jobs.push(
          compactTimer.end().then((r) => {
            if (r?.delta > 0) compact.push(r.delta)
          }),
        )
        drawTimer.begin()
      }
    }
    const details = profile ? (await import('./profile-flight.mjs')).profileFlight(game, summary) : null
    const passes = gpuPasses ? (await import('./profile-gpu.mjs')).profileGPU(game) : null
    let previous, first, last, drained, output, outputProbe, memoryMiB, profileResult, passResult
    renderer.info.autoReset = false
    const warmup = 60
    const flight = live ? observeFlight(game, scenario) : null
    try {
      if (textureMode) output = textureOutput(game, width, height)
      if (live) game.last = 1000
      for (let i = 0; i <= cycles + warmup; i++) {
        if (i === warmup) await device.queue.onSubmittedWorkDone()
        // Use the same two-frame queue as Game.loop. The texture diagnostic
        // needs no display callback after the initial layout change.
        if (game.frames.busy) await game.frames.next
        else if (textureMode && i && i % 8 === 0) await globalThis.scheduler?.yield?.()
        if (!textureMode || !i) await raf()
        const tick = i - warmup
        // Stop at the next available slot without advancing the flight,
        // clearing the last draw counts, or issuing an extra render.
        if (tick === cycles) {
          last = performance.now()
          intervals.push(last - previous)
          break
        }
        // Repeat a short smooth translation and bank that visits both sides
        // of the starting axis. No rendering or HUD passes are turned off.
        if (flight) flight.begin(tick)
        else {
          const t = tick / 60
          const s = game.ship
          const z = place.indoor ? 13 - 12 * Math.sin(t * 0.86) : 13 - 40 * Math.sin(t * 0.56)
          const x = (place.indoor ? 1.6 : 6) * Math.sin(t * 1.7)
          s.pos.set(x, place.indoor ? 2.7 + Math.sin(t) * 0.47 : 9 + 3 * Math.sin(t), z)
          s.q.setFromEuler(
            game.aircraft.rotation.set(
              0.035 * Math.sin(t * 2),
              -0.18 * Math.sin(t * 1.33),
              0.085 * Math.cos(2 * t) - (rollDps * t * Math.PI) / 180,
              'YXZ',
            ),
          )
          s.vel.set(0, 0, place.indoor ? -6 : -17)
          s.dyn.omega.set(0, 0, (-rollDps * Math.PI) / 180)
        }
        renderer.info.reset()
        const now = performance.now()
        if (tick === 0) {
          first = now
          details?.start()
        }
        if (tick > 0) intervals.push(now - previous)
        previous = now
        culled = hudDrawn = false
        // Advance frame-scoped nodes, including the scene pass and temporal
        // history, exactly once per submission even within one browser tick.
        if (textureMode) renderer.updateFrame(1 / 60)
        measuring = tick >= 0 && sampleEvery > 0 && tick % sampleEvery === 0
        if (measuring) timer.begin()
        if (measuring) passes?.begin()
        game.loop(flight ? liveTimestamp(i) : 1000 + i * (1000 / 60))
        if (measuring && passes) jobs.push(passes.end())
        cancelAnimationFrame(game.frameHandle)
        const end = performance.now()
        flight?.sample()
        details?.sample()
        const { drawCalls, triangles: drawn } = renderer.info.render
        if (!culled || !hudDrawn || !(drawCalls > 20) || !(drawn > 1))
          throw Error('Incomplete flight frame ' + i + ' ' + JSON.stringify({ drawCalls, drawn, culled, hudDrawn }))
        if (game.paused) throw Error('Unexpected scene pause at frame ' + i + ' ' + game.ship.phase)
        if (output && renderer.getRenderTarget() !== output.target) throw Error('Lost benchmark render target')
        if (tick >= 0) {
          if (measuring) {
            jobs.push(
              timer.end().then((r) => {
                if (r?.delta > 0) gpu.push(r.delta)
              }),
            )
            jobs.push(
              drawTimer.end().then((r) => {
                if (r?.delta > 0) gpuDraw.push(r.delta)
              }),
            )
          }
          calls.push(drawCalls)
          triangles.push(drawn)
          cpu.push(end - now)
        }
        measuring = false
      }
      await device.queue.onSubmittedWorkDone()
      drained = performance.now()
      if (textureMode && jobs.length) await finishTimers(renderer.backend)
      await Promise.all(jobs)
      passResult = passes?.result()
      profileResult = details?.result()
      memoryMiB = Math.round(renderer.info.memory.total / 1024 ** 2)
      if (verify && output) outputProbe = await verifyOutput(renderer, output.target)
    } finally {
      passes?.dispose()
      flight?.dispose()
      game.scene.cull = visibility
      game.hud.draw = instruments
      output?.restore()
    }
    if (!textureMode) {
      const display = canvas.getContext('webgpu')?.getConfiguration?.()
      if (display) pipeline.canvas = { alphaMode: display.alphaMode, usage: display.usage, format: display.format }
    }
    const { vendor, architecture, description, isFallbackAdapter } = device.adapterInfo
    // First-to-next-slot cadence and completed work (including queue drain)
    // have different endpoints. Neither texture metric measures display FPS.
    if (!(last > first && drained >= last)) throw Error('Invalid benchmark timing interval')
    const rate = (end) => +((cycles * 1000) / (end - first)).toFixed(2)
    const result = {
      site: siteId,
      frameTarget,
      pacing: textureMode ? 'queue-backpressure' : 'requestAnimationFrame',
      ...(outputProbe ? { outputProbe } : {}),
      camera: prefs.camera,
      rollDps,
      frame: frame.id,
      ...(flight ? { flight: flight.result() } : {}),
      width,
      height,
      quality: prefs.quality,
      cycles,
      sampleEvery,
      pipeline,
      startupMs,
      adapter: { vendor, architecture, description, isFallbackAdapter },
      ...(textureMode
        ? { framesPerSecond: rate(last), completedPerSecond: rate(drained) }
        : { fps: rate(last), completedFps: rate(drained) }),
      drainMs: +(drained - last).toFixed(2),
      frameMs: summary(intervals),
      cpuMs: summary(cpu),
      gpuMs: summary(gpu),
      gpuSamples: gpu.length,
      gpuCompactMs: summary(compact),
      gpuDrawMs: summary(gpuDraw),
      directDrawCalls: summary(calls),
      directTriangles: summary(triangles),
      lastIndirect: await readVisibility(game, verify),
      memoryMiB,
      ...(profileResult ? { profile: profileResult } : {}),
      ...(passResult ? { gpuPasses: passResult } : {}),
    }
    if (verify && !flight) result.turns = await checkTurns(game)
    if (trace) Object.assign(result, { raw: { gpu, gpuDraw, compact, cpu, intervals, calls, triangles } })
    if (bundlePairs) {
      const { compareRockBundles } = await import('./bundle-check.mjs')
      const { raw, ...report } = await compareRockBundles(game, bundlePairs, summary)
      result.bundles = report
      if (trace) result.raw.bundles = raw
    }
    return result
  } finally {
    game.dispose()
  }
}
