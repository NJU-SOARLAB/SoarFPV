// Presentation control. Reuse the same browser flags, pixel count, warm-up
// and two-slot queue as the flight survey. No game asset or shader is loaded.
import { chromium } from '@playwright/test'
import { browserOptions } from './browser.mjs'
import { writeFile } from 'node:fs/promises'
const frames = Number(process.env.FRAMES ?? 210)
if (!Number.isSafeInteger(frames) || frames < 1) throw Error('Invalid FRAMES')
const b = await chromium.launch(browserOptions())
const tests = []
try {
  for (const height of [1440, 2160]) {
    const page = await b.newPage({ viewport: { width: (height * 16) / 9, height }, deviceScaleFactor: 1 })
    // A synthetic secure origin without a network round trip.
    const origin = 'http://127.0.0.1:14117/'
    await page.route(origin, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Presentation control</title><body style="margin:0;overflow:hidden"></body>',
      }),
    )
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 200))
    })
    await page.goto(origin)
    for (const variant of ['idle', 'clear', 'overlay']) {
      const result = await page.evaluate(
        async ({ frames, variant }) => {
          const width = innerWidth,
            height = innerHeight
          const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
          if (!a || a.info.isFallbackAdapter) throw Error('Hardware WebGPU required')
          const device = await a.requestDevice()
          const layer = () => {
            const c = document.createElement('canvas')
            c.style.cssText = 'position:fixed;inset:0'
            c.width = width
            c.height = height
            document.body.append(c)
            return c
          }
          const view = layer()
          const context = view.getContext('webgpu')
          context.configure({
            device,
            format: navigator.gpu.getPreferredCanvasFormat(),
            alphaMode: 'opaque',
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
          })
          const hud =
            variant === 'overlay'
              ? layer().getContext('2d', { willReadFrequently: width * height > 4 * 1024 * 1024 })
              : null
          const samples = [],
            work = []
          let start = 0,
            last = 0
          for (let i = -60; i <= frames; i++) {
            if (i === 0) await device.queue.onSubmittedWorkDone()
            if (work.length >= 2) await work[0]
            await new Promise(requestAnimationFrame)
            const t = performance.now()
            if (i === 0) start = t
            if (i > 0) samples.push(t - last)
            last = t
            if (i === frames) break
            if (variant === 'idle') continue
            const encoder = device.createCommandEncoder()
            const pass = encoder.beginRenderPass({
              colorAttachments: [
                {
                  view: context.getCurrentTexture().createView(),
                  loadOp: 'clear',
                  storeOp: 'store',
                  clearValue: [0.23 + 0.11 * Math.sin(0.15 * i), 0.45, 0.54, 1],
                },
              ],
            })
            pass.end()
            device.queue.submit([encoder.finish()])
            const done = device.queue.onSubmittedWorkDone().then(() => work.splice(work.indexOf(done), 1))
            work.push(done)
            if (hud) {
              hud.clearRect(0, 0, width, height)
              hud.font = '22px system-ui'
              hud.fillStyle = 'white'
              for (let j = 0; j < 40; j++)
                hud.fillText('FPV ' + i + ' ' + j, j % 2 ? 100 : width - 200, height * 0.5 + 32 * ((j >> 1) - 10))
              hud.beginPath()
              hud.arc(0.5 * width, 0.5 * height, 12, 0, 2 * Math.PI)
              hud.stroke()
            }
          }
          await device.queue.onSubmittedWorkDone()
          const elapsed = performance.now() - start
          samples.sort((a, b) => a - b)
          const at = (q) => +samples[Math.floor((frames - 1) * q)].toFixed(3)
          device.destroy()
          view.remove()
          hud?.canvas.remove()
          return {
            width,
            height,
            variant,
            frames,
            adapter: { vendor: a.info.vendor, architecture: a.info.architecture },
            hz: +((1000 * frames) / elapsed).toFixed(2),
            p50: at(0.5),
            p95: at(0.95),
          }
        },
        { frames, variant },
      )
      if (errors.length) throw Error(errors.join('\n'))
      console.log(variant, height, result.hz, result.p50, result.p95)
      tests.push(result)
    }
    await page.close()
  }
  if (process.env.OUTPUT)
    await writeFile(
      process.env.OUTPUT,
      JSON.stringify({ browser: b.version(), unpaced: process.env.UNPACED === '1', tests }, null, 2) + '\n',
    )
} finally {
  await b.close()
}
