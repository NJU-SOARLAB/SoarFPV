// Measure frame-to-frame changes in the real WebGPU image. This is a
// deterministic image-quality probe, not a benchmark. Readback synchronizes
// the queue and the shutter is disabled so it cannot hide temporal aliasing.
import { chromium } from '@playwright/test'
import { browserOptions } from './browser.mjs'
import { writeFile } from 'node:fs/promises'

const url = process.env.URL || 'http://127.0.0.1:8787/soarfpv/'
const browser = await chromium.launch(browserOptions())
const results = []
try {
  for (const temporal of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 320))
    })
    await page.goto(url)
    const stats = await page.evaluate(async (temporal) => {
      const { Game } = await import('./src/view/game.ts')
      const { Inputs } = await import('./src/sim/input.ts')
      const { requestGpu } = await import('./src/view/gpu.ts')
      const { level } = await import('./src/sim/flight.ts')
      const { frameById } = await import('./src/sim/fleet.ts')
      const { prefs } = await import('./src/ui/common.ts')
      const { placeById } = await import('./src/world/terrain.ts')
      const { Site } = await import('./src/world/site.ts')
      const { loadTerrain } = await import('./src/world/load.ts')
      Object.assign(prefs, {
        assist: true,
        quality: 'high',
        camera: 'fpv',
        fov: 106,
        tilt: 1,
        mode: 'free',
        hud: false,
        muted: true,
        air: true,
        upscale: 'native',
        temporal,
        shutter: 0,
        fisheye: 60,
        place: 'field',
        frame: 'spark5',
      })
      const place = placeById(prefs.place)
      await loadTerrain(place)
      const device = await requestGpu()
      const game = new Game(device, new Site(place, frameById(prefs.frame)), new Inputs(), 'free')
      try {
        await game.launch()
        cancelAnimationFrame(game.frameHandle)
        // A fast readback loop can run more than once per browser RAF.
        // Each pose must produce a new scene, history and bloom pyramid.
        game.renderer.frameAutoUpdate = false
        game.mission = undefined
        game.goals.visible = false
        const a = game.ship
        a.launch(9, 12)
        a.pos.set(0, 9, 55)
        a.vel.set(0, 0, 0)
        game.controls.enabled = false
        game.last = 0
        game.tickUi = 1000
        const width = game.canvas.width,
          height = game.canvas.height
        if (width !== 1280 || height !== 720) throw Error('Unexpected canvas size')
        const read = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
        let n = 0
        const regions = {
          full: [0, 0, width, height],
          hangars: [260, 275, 985, 395],
          trees: [884, 134, 1275, 318],
          runway: [270, 411, 992, 705],
        }
        async function draw(degrees, capture) {
          if (game.frames.busy) await game.frames.next
          a.q.copy(level(0, -0.11, (degrees * Math.PI) / 180))
          game.renderer.updateFrame(1 / 60)
          game.loop(5000 + (1000 * n++) / 60)
          cancelAnimationFrame(game.frameHandle)
          if (capture) read.drawImage(game.canvas, 0, 0)
          await device.queue.onSubmittedWorkDone()
          if (!capture) return
          const pixels = read.getImageData(0, 0, width, height).data
          const values = new Float32Array(width * height)
          let total = 0
          for (let i = 0, j = 0; i < values.length; i++, j += 4) {
            values[i] = 0.22 * pixels[j] + 0.69 * pixels[j + 1] + 0.09 * pixels[j + 2]
            total += values[i]
          }
          const mean = total / values.length
          if (mean < 55 || mean > 165) throw Error('Invalid scene readback ' + mean)
          return values
        }
        async function sequence(count, step) {
          let old, older
          const scores = Object.fromEntries(Object.keys(regions).map((k) => [k, [0, 0]]))
          for (let i = 1; i <= count; i++) {
            const pixels = await draw(i * step, true)
            if (old)
              for (const [key, [x0, y0, x1, y1]] of Object.entries(regions)) {
                let d1 = 0,
                  d2 = 0
                for (let y = y0; y < y1; y++)
                  for (let x = x0; x < x1; x++) {
                    const j = y * width + x
                    const delta = pixels[j] - old[j]
                    d1 += delta * delta
                    if (older) d2 += (delta - old[j] + older[j]) ** 2
                  }
                const area = (x1 - x0) * (y1 - y0)
                scores[key][0] += d1 / (area * (count - 1))
                scores[key][1] += d2 / (area * (count - 2))
              }
            older = old
            old = pixels
          }
          for (const [key, pair] of Object.entries(scores)) scores[key] = pair.map((v) => +Math.sqrt(v).toFixed(3))
          return scores
        }
        for (let i = 0; i < 19; i++) await draw(0, false)
        const still = await sequence(19, 0)
        const roll = await sequence(28, 0.04)
        const markers = temporal ? await (await import('./tools/marker-check.mjs')).checkMarkers(game) : undefined
        return { temporal, still, roll, regions, markers, adapter: device.adapterInfo.architecture }
      } finally {
        game.dispose()
      }
    }, temporal)
    if (errors.length) throw Error(errors.join('\n'))
    console.log(stats)
    results.push(stats)
    await page.close()
  }
  if (process.env.OUTPUT)
    await writeFile(process.env.OUTPUT, JSON.stringify({ browser: browser.version(), results }, null, 2) + '\n')
} finally {
  await browser.close()
}
