// Run against npm run dev: SOAR_GPU=vulkan node tools/benchmark-xr.mjs hangar field
// WIDTH and HEIGHT are per eye. This test does not use a display compositor,
// headset runtime, transport, or lens warp. It cannot measure PICO headset FPS.
import { Matrix4, Object3D, PerspectiveCamera } from 'three'

const hz = 120
const ipd = 0.064
const fovY = 90

export function settings(env, sites) {
  function integer(name, fallback, min = 1, max = Number.MAX_SAFE_INTEGER) {
    const value = Number(env[name] ?? fallback)
    if (!Number.isSafeInteger(value) || value < min || value > max) throw Error('Invalid ' + name)
    return value
  }
  return {
    width: integer('WIDTH', 2160),
    height: integer('HEIGHT', 2160),
    frames: integer('FRAMES', 240),
    warmup: integer('WARMUP', 48),
    inFlight: integer('IN_FLIGHT', 2, 1, 2),
    sites: sites.length ? sites : ['hangar', 'field', 'sierra', 'docks'],
  }
}

// XRView matrices use OpenGL clip space. Stereo's normal rig converts them to
// reverse-Z. Moving each origin along the rotated head axis preserves the IPD.
export function viewer(width, height, near, far) {
  const head = new Object3D()
  const matrix = new Matrix4()
  const projection = new PerspectiveCamera(fovY, width / height, near, far).projectionMatrix
  const views = ['left', 'right'].map((eye) => ({
    eye,
    transform: { matrix: new Float32Array(16) },
    projectionMatrix: new Float32Array(projection.elements),
  }))
  const pose = { views, transform: { matrix: new Float32Array(16) } }
  return (t) => {
    head.rotation.set(-0.09 * Math.sin(3 * t), 0.45 * Math.sin(2.7 * t), 0.03 * Math.sin(4 * t), 'YXZ')
    head.position.set(0.025 * Math.sin(1.5 * t), 0.01 * Math.sin(3 * t), 0)
    head.updateMatrix()
    head.matrix.toArray(pose.transform.matrix)
    for (let i = 0; i < 2; i++)
      matrix
        .makeTranslation((i - 0.5) * ipd, 0, 0)
        .premultiply(head.matrix)
        .toArray(views[i].transform.matrix)
    return pose
  }
}

function eyeLayer(device, width, height) {
  const format = 'rgba8unorm'
  const texture = device.createTexture({
    label: 'Benchmark offscreen left/right',
    size: [width, height, 2],
    format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  })
  const views = [0, 1].map((baseArrayLayer) => ({
    target: texture.createView({ dimension: '2d', baseArrayLayer, arrayLayerCount: 1 }),
    x: 0,
    y: 0,
    w: width,
    h: height,
  }))
  return {
    format,
    texture,
    pairs: 0,
    acquire: () => views,
    present() {
      this.pairs++
    },
    release: () => texture.destroy(),
  }
}

const fixed = (x) => +x.toFixed(3)

// Compare scene scanlines only. A shifted head-locked instrument panel must
// never be sufficient to make duplicate mono scene images pass this check.
export function checkPixels(data, width, stride, rows) {
  let changed = 0,
    error = 0
  const low = [255, 255],
    high = [0, 0]
  for (let row = 0; row < rows; row++) {
    const left = row * 2 * stride
    for (let offset = left; offset < left + width * 4; offset += 4) {
      const right = offset + stride
      if (data[offset + 3] !== 255 || data[right + 3] !== 255) throw Error('Incomplete XR eye output')
      let delta = 0
      for (let channel = 0; channel < 3; channel++) delta += Math.abs(data[offset + channel] - data[right + channel])
      for (let eye = 0; eye < 2; eye++) {
        const i = offset + eye * stride
        const luma = (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
        low[eye] = Math.min(low[eye], luma)
        high[eye] = Math.max(high[eye], luma)
      }
      if (delta > 3) changed++
      error += delta
    }
  }
  const pixels = width * rows
  const range = high.map((peak, i) => peak - low[i])
  if (Math.min(...range) < 4) throw Error('Flat or blank XR eye')
  if (changed < pixels * 0.001) throw Error('No detectable stereo disparity outside HUD')
  return { pixelsPerEye: pixels, lumaRange: range, changedPixels: changed, meanAbsRgb: fixed(error / (pixels * 3)) }
}

async function readEyes(device, texture) {
  const { width, height } = texture
  // With 90° vertical FOV the dashboard is at 62–72% of viewport height.
  const rows = [0.3, 0.4, 0.46, 0.5, 0.55, 0.58, 0.77, 0.8, 0.84, 0.88, 0.91, 0.95]
  const stride = Math.ceil(width / 64) * 256
  const buffer = device.createBuffer({
    size: 2 * stride * rows.length,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  })
  try {
    const encoder = device.createCommandEncoder()
    rows.forEach((y, row) =>
      encoder.copyTextureToBuffer(
        { texture, origin: [0, Math.floor(y * height), 0] },
        { buffer, offset: 2 * stride * row, bytesPerRow: stride, rowsPerImage: 1 },
        [width, 1, 2],
      ),
    )
    device.queue.submit([encoder.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    return checkPixels(new Uint8Array(buffer.getMappedRange()), width, stride, rows.length)
  } finally {
    buffer.destroy()
  }
}

function summary(values) {
  const sorted = values.slice().sort((a, b) => a - b)
  const quantile = (q) => fixed(sorted[Math.floor((sorted.length - 1) * q)])
  return { p50: quantile(0.5), p95: quantile(0.95), max: quantile(1) }
}

// Use Game's existing onSubmittedWorkDone fences. A slot interval includes
// queue backpressure. Total time includes the final GPU drain, but no pixel
// transfers or asset warm-up. All timestamps here are wall time.
export async function measure({ frames, inFlight }, queue, slots, draw, clock = () => performance.now()) {
  const intervals = [],
    cpu = []
  await queue.onSubmittedWorkDone()
  const start = clock()
  let previous = start,
    submitted
  for (let i = 0; i < frames; i++) {
    draw(i)
    submitted = clock()
    cpu.push(submitted - previous)
    if (slots.busy || inFlight === 1) await slots.next
    const next = clock()
    intervals.push(next - previous)
    previous = next
  }
  await queue.onSubmittedWorkDone()
  const finished = clock()
  return {
    completedPairsPerSecond: fixed((1000 * frames) / (finished - start)),
    wallMs: fixed(finished - start),
    drainMs: fixed(finished - submitted),
    frameMs: summary(intervals),
    cpuMs: summary(cpu),
  }
}

// This module runs in the Vite page as well as in the Node CLI below.
export async function benchmark(options) {
  const { siteId, width, height, frames, warmup, inFlight } = options
  const { Game } = await import('../src/view/game.ts')
  const { requestGpu } = await import('../src/view/gpu.ts')
  const { Stereo } = await import('../src/view/xr/stereo.ts')
  const { XRStats } = await import('../src/view/xr/stats.ts')
  const { XRControllers } = await import('../src/view/xr/controllers.ts')
  const { Inputs } = await import('../src/sim/input.ts')
  const { frameById } = await import('../src/sim/fleet.ts')
  const { STEP } = await import('../src/sim/flight.ts')
  const { Site } = await import('../src/world/site.ts')
  const { loadTerrain } = await import('../src/world/load.ts')
  const { placeById } = await import('../src/world/terrain.ts')
  const { prefs } = await import('../src/ui/common.ts')
  if (STEP !== 1 / hz) throw Error('Expected 120 Hz flight simulation')
  const place = placeById(siteId)
  if (!place) throw Error('Unknown scene ' + siteId)
  const frame = frameById(place.indoor ? 'whoop3' : 'spark5')
  Object.assign(prefs, {
    quality: 'high',
    upscale: 'native',
    air: true,
    assist: true,
    camera: 'fpv',
    tilt: 0,
    hud: true,
    mode: 'free',
    fps: false,
    frame: frame.id,
    place: siteId,
  })
  await loadTerrain(place)
  const device = await requestGpu()
  const { queue, limits } = device
  let game, output
  const errors = []
  device.addEventListener('uncapturederror', (event) => errors.push(event.error.message))
  try {
    if (Math.max(2 * width, height) > limits.maxTextureDimension2D)
      throw Error('Stereo target exceeds maxTextureDimension2D ' + limits.maxTextureDimension2D)
    game = new Game(device, new Site(place, frame), new Inputs(), 'free')
    await game.launch()
    cancelAnimationFrame(game.frameHandle)
    const { renderer, camera, ship, frames: slots } = game
    renderer.frameAutoUpdate = false
    game.lens.dispose()
    game.lens = undefined
    output = eyeLayer(device, width, height)
    const stereo = new Stereo(renderer, output)
    const poseAt = viewer(width, height, camera.near, camera.far)
    const pads = ['left', 'right'].map((handedness) => ({
      handedness,
      targetRayMode: 'tracked-pointer',
      gamepad: { mapping: 'xr-standard', connected: true, axes: [0, 0, 0, 0], buttons: [] },
    }))
    const controls = new XRControllers()
    controls.setEnabled(true)
    // Only substitute the runtime's pose clock, input sources and destination.
    // drawXR owns flight, camera, streaming, shadows, culling, HUD and resolve.
    const xr = (game.xr = {
      stereo,
      stats: new XRStats(),
      sticks: true,
      menu: false,
      translation: 0.08,
      config: { horizon: 'rigid', throttle: controls.throttleMode },
      poll: (dt, a, c) =>
        controls.sample(pads, dt, {
          frame: a.f,
          phase: a.phase,
          onGround: a.dyn.onGround,
          stick: c.stick,
        }),
      setMenu: () => {
        throw Error('Flight interrupted at ' + ship.time + 's')
      },
      dispose: () => stereo.dispose(),
    })
    game.resume()
    // Avoid losing a step to rounding when subtracting virtual timestamps.
    game.tickAccum = STEP * 1e-6
    let tick = 0
    function draw() {
      const t = tick++ * STEP
      const pose = poseAt(t)
      if (!stereo.acquire(pose)) throw Error('Invalid stereo views')
      game.drawXR(1000 + 1000 * t, pose)
    }
    for (let i = 0; i < warmup; i++) {
      draw()
      if (slots.busy || inFlight === 1) await slots.next
    }
    await game.scene.library.stream.ready()
    const simulationStart = ship.time
    xr.stats = new XRStats()
    const timing = await measure(options, queue, slots, draw)
    const { renders, warps } = xr.stats.report()
    const seconds = ship.time - simulationStart
    if (renders !== frames || warps || output.pairs !== frames + warmup || Math.abs(seconds - frames * STEP) > 1e-6)
      throw Error('Incomplete XR run ' + JSON.stringify({ renders, warps, pairs: output.pairs, seconds }))

    const { left, right } = stereo.rig
    const separation = left.position.distanceTo(right.position)
    const hdr = renderer.backend.get(stereo.surface.texture).texture
    const pipeline = {
      width: output.texture.width,
      height: output.texture.height,
      layers: output.texture.depthOrArrayLayers,
      hdr: [hdr.width, hdr.height],
      samples: stereo.surface.samples,
      shadowSize: game.scene.sun.shadow.mapSize.width,
      hud: prefs.hud && stereo.exposed,
      reversedDepth: renderer.reversedDepthBuffer,
      webgpu: !!renderer.backend.isWebGPUBackend,
      ipdMm: fixed(1000 * separation),
      fovY,
    }
    if (
      pipeline.width !== width ||
      pipeline.height !== height ||
      pipeline.layers !== 2 ||
      hdr.width !== width * 2 ||
      hdr.height !== height ||
      !left.viewport.equals(left.viewport.clone().set(0, 0, width, height)) ||
      !right.viewport.equals(right.viewport.clone().set(width, 0, width, height)) ||
      Math.abs(separation - ipd) > 1e-5 ||
      !pipeline.hud ||
      !pipeline.reversedDepth ||
      !pipeline.webgpu ||
      pipeline.samples !== 4 ||
      pipeline.shadowSize !== 2048
    )
      throw Error('Unexpected stereo pipeline ' + JSON.stringify(pipeline))
    const probe = await readEyes(device, output.texture)
    if (errors.length) throw Error(errors.join('\n'))
    const { vendor, architecture, description, isFallbackAdapter } = device.adapterInfo
    return {
      benchmark: 'offscreen-stereo',
      headsetMeasured: false,
      siteId,
      frame: frame.id,
      camera: prefs.camera,
      quality: prefs.quality,
      simulatedHz: hz,
      simulatedSeconds: fixed(seconds),
      warmup,
      frames,
      inFlight,
      renders,
      warps,
      ...timing,
      pipeline,
      probe,
      adapter: { vendor, architecture, description, isFallbackAdapter },
    }
  } finally {
    if (!game?.xr) output?.release()
    if (game) game.dispose()
    else device.destroy()
  }
}

// Keep Node-only imports out of the Vite browser dependency graph.
const fromNode = (specifier) => import(/* @vite-ignore */ specifier)
async function main() {
  const args = process.argv.slice(2)
  if (args.includes('--help')) {
    console.log(
      'Run npm run dev first. Then run node tools/benchmark-xr.mjs [hangar field sierra docks]\n' +
        'WIDTH=2160 HEIGHT=2160 (per eye) FRAMES=240 WARMUP=48 IN_FLIGHT=2 (1 or 2)\n' +
        'Optional URL, CHROME, SOAR_GPU=vulkan, OUTPUT=results.json\n' +
        'Offscreen stereo pairs per wall second including GPU drain. No PICO device FPS measurement.',
    )
    return
  }
  const { sites, ...options } = settings(process.env, args)
  const { chromium } = await fromNode('@playwright/test')
  const { browserOptions } = await import('./browser.mjs')
  const browser = await chromium.launch(browserOptions())
  const runs = []
  try {
    for (const siteId of sites) {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text().slice(0, 400))
      })
      try {
        await page.goto(process.env.URL || 'http://127.0.0.1:8787/soarfpv/')
        const run = await page.evaluate(
          async ({ path, opts }) => (await import(/* @vite-ignore */ path)).benchmark(opts),
          { path: './tools/benchmark-xr.mjs', opts: { ...options, siteId } },
        )
        if (errors.length) throw Error(errors.join('\n'))
        runs.push(run)
        console.log(JSON.stringify(run))
      } finally {
        await page.close()
      }
    }
    if (process.env.OUTPUT) {
      const { writeFile } = await fromNode('node:fs/promises')
      await writeFile(process.env.OUTPUT, JSON.stringify({ browser: browser.version(), runs }, null, 2) + '\n')
    }
  } finally {
    await browser.close()
  }
}

if (typeof window === 'undefined' && process.argv[1]) {
  const { pathToFileURL } = await fromNode('node:url')
  if (import.meta.url === pathToFileURL(process.argv[1]).href) await main()
}
