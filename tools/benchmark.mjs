import { chromium } from '@playwright/test'
import { browserOptions } from './browser.mjs'
import { writeFile } from 'node:fs/promises'

const url = process.env.URL || 'http://127.0.0.1:8787/soarfpv/'
const width = Number(process.env.WIDTH || 1920),
  height = Number(process.env.HEIGHT || 1080)
const frameTarget = process.env.FRAME_TARGET ?? 'canvas'
if (!['canvas', 'texture'].includes(frameTarget)) throw Error('FRAME_TARGET must be canvas or texture')
const upscale = process.env.UPSCALE ?? 'native'
const shutter = Number(process.env.SHUTTER ?? 18)
if (!Number.isFinite(shutter) || shutter < 0 || shutter > 100) throw Error('Invalid shutter')
const fpv = process.env.CAMERA === 'fpv'
const frameId = process.env.FRAME
const forecastId = process.env.FORECAST
if (!['0', '1'].includes(process.env.FLOW ?? '0')) throw Error('FLOW must be 0 or 1')
const airflow = process.env.FLOW === '1'
const live = !!(frameId || forecastId || airflow)
const rollDps = Number(process.env.ROLL_DPS ?? 0)
if (!Number.isFinite(rollDps) || Math.abs(rollDps) > 1450) throw Error('Invalid roll rate')
const cycles = Number(process.env.FRAMES || 300)
const sampleEvery = Number(process.env.SAMPLE_EVERY ?? 6)
const bundlePairs = Number(process.env.BUNDLE_PAIRS ?? 0)
if (!Number.isSafeInteger(bundlePairs) || bundlePairs < 0 || bundlePairs % 2 !== 0)
  throw Error('BUNDLE_PAIRS needs a non-negative even count')
const sites = process.argv.slice(2)
if (
  ![width, height, cycles].every((n) => Number.isSafeInteger(n) && n > 0) ||
  !Number.isSafeInteger(sampleEvery) ||
  sampleEvery < 0
)
  throw Error('Invalid benchmark settings')
if (!sites.length) sites.push(...(live ? ['meadow'] : ['hangar', 'field', 'sierra', 'docks']))
const options = browserOptions()
if (process.env.PROFILE === '1') options.args.push('--enable-precise-memory-info')
const browser = await chromium.launch(options)
const runs = []
try {
  for (const siteId of sites) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text().slice(0, 400))
      if (msg.type() === 'warning') console.warn(msg.text().slice(0, 400))
    })
    await page.goto(url)
    const result = await page.evaluate(
      async (options) => (await import('./tools/benchmark-client.mjs')).benchmark(options),
      {
        siteId,
        frameId,
        forecastId,
        airflow,
        frameTarget,
        fpv,
        rollDps,
        upscale,
        shutter,
        temporal: process.env.TEMPORAL !== '0',
        cycles,
        width,
        height,
        sampleEvery,
        bundlePairs,
        trace: !!process.env.TRACE,
        profile: process.env.PROFILE === '1',
        gpuPasses: process.env.GPU_PASSES === '1',
        verify: process.env.VERIFY === '1',
      },
    )
    if (errors.length) throw Error(errors.join('\n'))
    console.log(JSON.stringify({ ...result, raw: undefined }))
    runs.push(result)
    await page.close()
  }
  if (process.env.OUTPUT)
    await writeFile(
      process.env.OUTPUT,
      JSON.stringify(
        { browser: browser.version(), frameTarget, unpaced: process.env.UNPACED === '1', runs },
        null,
        2,
      ) + '\n',
    )
} finally {
  await browser.close()
}
