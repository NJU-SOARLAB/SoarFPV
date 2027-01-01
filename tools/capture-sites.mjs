// Reproducible view pairs. The app draws every pixel. Only the aircraft,
// gates and DOM overlays are hidden for inspection of the site itself.
import { chromium } from '@playwright/test'
import { browserOptions } from './browser.mjs'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'

const shots = {
  hangar: [[1.34, 1.26, 20.5], [4.5, 1.03, 16.9], 49],
  garage: [[-7, 2.6, 21], [2, 1.68, -12], 59],
  field: [[45, 29, 129], [-29, 4, -38], 61],
  sierra: [[-11, 208, 460], [24, 133, -318], 61],
  canyon: [[124, 126, 288], [-126, 94, -360], 60],
  islands: [[475, 83, 113], [678, -1, -69], 57],
  docks: [[-94, 37, 144], [0, 24, -59], 61],
  metro: [[7, 13, 57], [7, 12, -53], 56],
}
const sites = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(shots)
const url = process.env.URL ?? 'http://127.0.0.1:8787/soarfpv/'
// CHECK_CANVAS compares three fresh pages at each viewpoint. The standard
// gallery needs only one capture per site and does not read back raw pixels.
const check = process.env.CHECK_CANVAS === '1'
const variants = check ? ['control', 'repeat', 'flight'] : ['gallery']
const settings = check
  ? {
      width: Number(process.env.WIDTH || 1600),
      height: Number(process.env.HEIGHT || 900),
      quality: process.env.QUALITY || 'high',
      upscale: process.env.UPSCALE || 'native',
    }
  : { width: 1600, height: 900, quality: 'high', upscale: 'native' }
if (
  !['low', 'medium', 'high'].includes(settings.quality) ||
  !['native', 'fsr77', 'fsr67', 'fsr50'].includes(settings.upscale)
)
  throw Error('Unexpected quality or scaling')
const output = resolve(process.env.OUTPUT || (check ? 'build/canvas' : 'build/sites'))
await mkdir(output, { recursive: true })
const browser = await chromium.launch(browserOptions())
try {
  for (const site of sites) {
    if (!Object.hasOwn(shots, site)) throw Error('Unknown site ' + site)
    const samples = []
    let baseline
    for (const variant of variants) {
      const page = await browser.newPage({
        viewport: { width: settings.width, height: settings.height },
        deviceScaleFactor: 1,
      })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text().slice(0, 300))
      })
      try {
        await page.goto(url)
        const result = await page.evaluate(
          async ({ site, shot, variant, settings }) => {
            const { Game } = await import('./src/view/game.ts')
            const { Inputs } = await import('./src/sim/input.ts')
            const { placeById } = await import('./src/world/terrain.ts')
            const { frameById } = await import('./src/sim/fleet.ts')
            const { Site } = await import('./src/world/site.ts')
            const { prefs } = await import('./src/ui/common.ts')
            const { requestGpu } = await import('./src/view/gpu.ts')
            const { loadTerrain } = await import('./src/world/load.ts')
            const map = placeById(site)
            const type = frameById(map.indoor ? 'whoop3' : 'spark5')
            Object.assign(prefs, {
              quality: settings.quality,
              upscale: settings.upscale,
              temporal: true,
              shutter: 18,
              air: true,
              assist: true,
              camera: 'chase',
              hud: false,
              mode: 'free',
              fps: false,
              frame: type.id,
              place: site,
            })
            await loadTerrain(map)
            const device = await requestGpu()
            const game = new Game(device, new Site(map, type), new Inputs(), 'free')
            try {
              await game.launch()
              cancelAnimationFrame(game.frameHandle)
              const { camera, scene, lens, renderer, canvas } = game
              renderer.frameAutoUpdate = false
              game.aircraft.visible = false
              game.goals.visible = false
              if (game.landingShadow) game.landingShadow.visible = false
              const [position, aim, fov] = shot
              camera.position.set(...position)
              camera.up.set(0, 1, 0)
              camera.lookAt(...aim)
              camera.fov = fov
              camera.lensAngle = 0
              camera.updateProjectionMatrix()
              camera.updateMatrixWorld()
              scene.update(camera, 0, 0, 0, canvas.height)
              // The older comparison release only has embedded atlases.
              await scene.library.stream?.ready()
              const compare = variant !== 'gallery'
              const context = canvas.getContext('webgpu')
              if (compare) {
                if (!context?.getConfiguration) throw Error('Canvas verification needs getConfiguration')
                // Keep sensor noise fixed across loads with different compile times.
                Object.defineProperty(performance, 'now', { configurable: true, value: () => 2500 })
              }
              let result
              for (let i = 0; i <= 16; i++) {
                if (variant === 'control' || variant === 'repeat') context.getCurrentTexture()
                else renderer.acquireSurface?.()
                renderer.updateFrame(1 / 60)
                scene.update(camera, 0, 0, 0, canvas.height)
                scene.cull(renderer)
                lens.render(undefined, i ? 1 / 60 : 0)
                if (i === 16 && compare) {
                  const copy = document.createElement('canvas')
                  copy.width = canvas.width
                  copy.height = canvas.height
                  const g = copy.getContext('2d', { willReadFrequently: true })
                  g.drawImage(canvas, 0, 0)
                  const rgba = g.getImageData(0, 0, copy.width, copy.height).data
                  const config = context.getConfiguration()
                  if (
                    variant === 'flight' &&
                    (config.usage !== GPUTextureUsage.RENDER_ATTACHMENT || config.alphaMode !== 'premultiplied')
                  )
                    throw Error('This browser did not enter the flight presentation path')
                  const encoded = canvas.toDataURL('image/webp', 0.95)
                  if (!encoded.startsWith('data:image/webp;base64,')) throw Error('WebP export failed')
                  result = {
                    width: copy.width,
                    height: copy.height,
                    usage: config.usage,
                    alpha: config.alphaMode,
                    rgba: new Uint8Array(rgba.buffer).toBase64(),
                  }
                } else if (i === 16) result = canvas.toDataURL('image/webp', 0.95)
                await device.queue.onSubmittedWorkDone()
              }
              if (device.adapterInfo.isFallbackAdapter) throw Error('Expected hardware WebGPU')
              if (compare) return result
              const { width, height, temporal, samples } = lens.resolution
              if (width !== 1600 || height !== 900 || samples !== 4 || !temporal)
                throw Error('Expected hardware WebGPU with native Ultra optics')
              return result
            } finally {
              game.dispose()
            }
          },
          { site, shot: shots[site], variant, settings },
        )
        if (errors.length) throw Error(errors.join('\n'))
        if (check) {
          const { rgba, ...display } = result
          const bytes = Buffer.from(rgba, 'base64')
          const sha256 = createHash('sha256').update(bytes).digest('hex')
          baseline ??= bytes
          if (bytes.length !== baseline.length || bytes.length !== display.width * display.height * 4)
            throw Error('Canvas dimensions changed')
          let peak = 0,
            changed = 0,
            high = 0,
            sum = 0
          for (let i = 0; i < bytes.length; i++) {
            if (i % 4 === 3) {
              if (bytes[i] !== 255) throw Error('Unexpected transparent pixel')
              continue
            }
            sum += bytes[i]
            const delta = Math.abs(bytes[i] - baseline[i])
            if (delta) changed++
            if (delta > 1) high++
            peak = Math.max(peak, delta)
          }
          if (!sum) throw Error('Blank canvas')
          samples.push({ variant, ...display, sha256, peak, changed, high })
          console.log(site, variant, display.width + '×' + display.height, 'max', peak, 'changed', changed)
        } else {
          if (!result?.startsWith('data:image/webp;base64,')) throw Error('Expected WebP data')
          await writeFile(join(output, site + '.webp'), Buffer.from(result.split(',')[1], 'base64'))
          console.log(site)
        }
      } finally {
        await page.close()
      }
    }
    if (check) {
      const name = [site, settings.quality, settings.upscale, settings.width, settings.height].join('-') + '.json'
      await writeFile(join(output, name), JSON.stringify({ site, settings, samples }, null, 2) + '\n')
    }
  }
} finally {
  await browser.close()
}
