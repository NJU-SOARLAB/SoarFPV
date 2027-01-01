// Runs only in the test browser against the Vite development server.
// Exercise the same game loop with a reproducible virtual clock. The
// virtual timestep is independent of the measured wall clock and GPU.
import { GPUTimer } from 'three/webgpu'
import { readVisibility, checkTurns } from './visibility-check.mjs'
import { Game } from '../src/view/game.ts'
import { requestGpu } from '../src/view/gpu.ts'
import { Inputs } from '../src/sim/input.ts'
import { frameById } from '../src/sim/fleet.ts'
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
export async function benchmark({
  siteId,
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
  verify = false,
  bundlePairs = 0,
}) {
  const { reconstruction, renderScales } = await import('../src/view/lens.ts')
  if (reconstruction(upscale) !== upscale) throw Error('Invalid reconstruction mode')
  const place = placeById(siteId)
  const frame = frameById(place.indoor ? 'whoop3' : 'spark5')
  Object.assign(prefs, {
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
  const loading = performance.now()
  await loadTerrain(place)
  const siteReady = performance.now()
  const game = new Game(device, new Site(place, frame), controls, 'free')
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
  const visibility = game.scene.cull.bind(game.scene)
  let measuring = false
  game.scene.cull = (renderer) => {
    if (measuring) compactTimer.begin()
    visibility(renderer)
    if (measuring) {
      jobs.push(
        compactTimer.end().then((r) => {
          if (r?.delta > 0) compact.push(r.delta)
        }),
      )
      drawTimer.begin()
    }
  }
  let previous, first, last
  renderer.info.autoReset = false
  const warmup = 60
  for (let i = 0; i <= cycles + warmup; i++) {
    if (i === warmup) await device.queue.onSubmittedWorkDone()
    if (game.frames?.busy) await game.frames.next
    await raf()
    // Repeat a short smooth translation and bank that visits both sides
    // of the starting axis. No rendering or HUD passes are turned off.
    const tick = i - warmup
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
    renderer.info.reset()
    const now = performance.now()
    if (tick === 0) first = now
    if (tick === cycles) {
      last = now
      intervals.push(now - previous)
      break
    }
    if (tick > 0) intervals.push(now - previous)
    previous = now
    measuring = tick >= 0 && sampleEvery > 0 && tick % sampleEvery === 0
    if (measuring) timer.begin()
    game.loop(1000 + i * (1000 / 60))
    cancelAnimationFrame(game.frameHandle)
    const end = performance.now()
    if (!renderer.info.render.drawCalls) throw Error('No WebGPU draw commands in measured frame ' + i)
    if (game.paused) throw Error('Unexpected scene pause at frame ' + i + ' ' + game.ship.phase)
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
      calls.push(renderer.info.render.drawCalls)
      triangles.push(renderer.info.render.triangles)
      cpu.push(end - now)
    }
  }
  await device.queue.onSubmittedWorkDone()
  const drained = performance.now()
  await Promise.all(jobs)
  const { vendor, architecture, description, isFallbackAdapter } = device.adapterInfo
  const result = {
    site: siteId,
    camera: prefs.camera,
    rollDps,
    frame: frame.id,
    width,
    height,
    quality: prefs.quality,
    cycles,
    sampleEvery,
    pipeline,
    startupMs,
    adapter: { vendor, architecture, description, isFallbackAdapter },
    fps: +((cycles * 1000) / (last - first)).toFixed(2),
    completedFps: +((cycles * 1000) / (drained - first)).toFixed(2),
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
    memoryMiB: Math.round(renderer.info.memory.total / 1024 ** 2),
  }
  if (verify) result.turns = await checkTurns(game)
  if (trace) Object.assign(result, { raw: { gpu, gpuDraw, compact, cpu, intervals, calls, triangles } })
  if (bundlePairs) {
    const { compareRockBundles } = await import('./bundle-check.mjs')
    const { raw, ...report } = await compareRockBundles(game, bundlePairs, summary)
    result.bundles = report
    if (trace) result.raw.bundles = raw
  }
  game.dispose()
  return result
}
