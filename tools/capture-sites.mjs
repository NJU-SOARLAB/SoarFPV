// Reproducible view pairs. The app draws every pixel. Only the aircraft,
// gates and DOM overlays are hidden for inspection of the site itself.
import { chromium } from '@playwright/test'
import { browserOptions } from './browser.mjs'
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
const output = resolve(process.env.OUTPUT || 'build/sites')
await mkdir(output, { recursive: true })
const browser = await chromium.launch(browserOptions())
try {
  for (const site of sites) {
    if (!Object.hasOwn(shots, site)) throw Error('Unknown site ' + site)
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 300))
    })
    try {
      await page.goto(url)
      const webp = await page.evaluate(
        async ({ site, shot }) => {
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
            quality: 'high',
            upscale: 'native',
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
            let result
            for (let i = 0; i <= 16; i++) {
              renderer.updateFrame(1 / 60)
              scene.update(camera, 0, 0, 0, canvas.height)
              scene.cull(renderer)
              lens.render(undefined, i ? 1 / 60 : 0)
              if (i === 16) result = canvas.toDataURL('image/webp', 0.95)
              await device.queue.onSubmittedWorkDone()
            }
            const { width, height, temporal, samples } = lens.resolution
            if (
              width !== 1600 ||
              height !== 900 ||
              samples !== 4 ||
              !temporal ||
              device.adapterInfo.isFallbackAdapter
            )
              throw Error('Expected hardware WebGPU with native Ultra optics')
            return result
          } finally {
            game.dispose()
          }
        },
        { site, shot: shots[site] },
      )
      if (errors.length) throw Error(errors.join('\n'))
      if (!webp?.startsWith('data:image/webp;base64,')) throw Error('Expected WebP data')
      await writeFile(join(output, site + '.webp'), Buffer.from(webp.split(',')[1], 'base64'))
      console.log(site)
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
