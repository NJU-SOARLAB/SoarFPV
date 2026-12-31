// With npm run dev active, export full-scale, stationary copies of the
// aircraft for reference or editing. Retain surfaces and rotor pivots.
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { browserOptions } from './browser.mjs'
const dir = resolve(process.env.OUTPUT || 'build/airframes')
const url = process.env.URL || 'http://127.0.0.1:8787/soarfpv/'
const args = process.argv.slice(2)
const ids = args.filter((a) => !a.startsWith('--'))
const comparisons = args.includes('--comparisons')
await mkdir(dir, { recursive: true })
const browser = await chromium.launch(browserOptions())
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 256))
  })
  await page.exposeFunction('saveModel', async (name, text) => {
    if (!/^[a-z0-9-]+$/.test(name)) throw Error('Invalid export name')
    const buf = Buffer.from(text, 'base64')
    if (buf.toString('ascii', 0, 4) !== 'glTF' || buf.readUInt32LE(8) !== buf.length) throw Error('Incomplete GLB')
    const info = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)))
    if (info.images?.some((i) => i.uri) || info.buffers.some((b) => b.uri)) throw Error('External file in GLB')
    await writeFile(join(dir, name + '.glb'), buf)
    console.log(name, info.nodes.length, 'nodes', info.meshes.length, 'meshes', buf.length, 'bytes')
  })
  await page.goto(url)
  await page.evaluate(() => document.fonts.ready)
  const wrote = await page.evaluate(
    async ({ ids, comparisons }) => (await import('./tools/flight-models.mjs')).exportFleet(ids, comparisons),
    { ids, comparisons },
  )
  if (!wrote.length || ids.some((id) => !wrote.includes(id))) throw Error('Unknown airframe ID')
  if (errors.length) throw Error(errors.join('\n'))
} finally {
  await browser.close()
}
