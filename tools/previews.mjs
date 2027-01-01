// Run the development server first. Previews are rendered from the same
// aircraft meshes, terrain grids and scenery as the live simulation.
import { chromium } from '@playwright/test'
import { browserOptions } from './browser.mjs'
import { writeFile, mkdir } from 'node:fs/promises'
const url = process.env.URL ?? 'http://127.0.0.1:8787/soarfpv/'
const browser = await chromium.launch(browserOptions())
try {
  const p = await browser.newPage()
  const errors = [],
    pending = new Map()
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 600))
  })
  await p.goto(url)
  await p.exposeFunction('storePreview', async (key, data) => {
    if (!/^[0-9a-z]+$/.test(key)) throw Error('bad asset name')
    if (!data.startsWith('data:image/webp;base64,')) throw Error('Invalid preview format')
    pending.set(key, Buffer.from(data.split(',')[1], 'base64'))
  })
  if (!process.argv.includes('--maps'))
    await p.evaluate(
      async (only) => {
        const { Studio } = await import('./src/view/studio.ts')
        const { fleet } = await import('./src/sim/fleet.ts')
        const c = document.createElement('canvas')
        const { requestGpu } = await import('./src/view/gpu.ts')
        const a = new Studio(c, await requestGpu())
        await a.prepare()
        for (const f of fleet) {
          if (only.length && !only.includes(f.id)) continue
          await a.select(f)
          a.render(640, 384)
          await window.storePreview(f.id, c.toDataURL('image/webp', 0.93))
        }
        a.dispose()
      },
      process.argv.includes('--fleet') ? process.argv.slice(2).filter((p) => !p.startsWith('--')) : [],
    )
  if (!process.argv.includes('--fleet'))
    await p.evaluate(
      async (only) => {
        const { preview } = await import('./src/view/scene.ts')
        const { places } = await import('./src/world/terrain.ts')
        const { loadTerrain } = await import('./src/world/load.ts')
        const { Site } = await import('./src/world/site.ts')
        const { fleet } = await import('./src/sim/fleet.ts')
        for (const place of places) {
          if (only.length && !only.includes(place.id)) continue
          await loadTerrain(place)
          const site = new Site(place, place.indoor ? fleet[1] : fleet[0])
          const src = await preview(document.createElement('canvas'), site)
          await window.storePreview(place.id, src)
        }
      },
      process.argv.slice(2).filter((p) => !p.startsWith('--')),
    )
  if (errors.length) throw Error(errors.join('\n'))
  if (!pending.size) throw Error('No matching aircraft or map')
  await mkdir('public/previews', { recursive: true })
  for (const [key, image] of pending) {
    await writeFile('public/previews/' + key + '.webp', image)
    console.log(key)
  }
} finally {
  await browser.close()
}
