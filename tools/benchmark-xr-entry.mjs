// Measure the launch panel, the first real GPU fence and sustained stereo
// intervals independently. IWER supplies poses and the compositor. Nothing
// in this test approximates battery draw, thermals or latency on a PICO.
import { chromium } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { browserOptions } from './browser.mjs'

const url = process.env.URL || 'http://127.0.0.1:8787/soarfpv/'
const previous = process.env.BASELINE_URL
const width = Number(process.env.WIDTH || 1280)
const height = Number(process.env.HEIGHT || 800)
const sample = Number(process.env.FRAMES || 120)
const rounds = Number(process.env.ROUNDS || 1)
const warmup = 20
const sites = process.argv.slice(2)
if (!sites.length) sites.push('hangar', 'field')
if (
  ![width, height, sample, rounds].every((x) => Number.isSafeInteger(x) && x > 0) ||
  width % 2 ||
  sample + warmup > 3500
)
  throw Error(
    'Expected integer viewport, frame count and rounds, with two equal eye widths and at most 3480 measured intervals.',
  )
const runtime = await readFile(new URL('../node_modules/iwer/build/iwer.min.js', import.meta.url), 'utf8')

function instrument({ site, bridge }) {
  const device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled: true, ipd: 0.064, fovy: (92 * Math.PI) / 180 })
  device.controllers.left.connected = device.controllers.right.connected = true
  device.installRuntime({ forceInstall: true })
  if (bridge) Object.defineProperty(window, 'XRGPUBinding', { configurable: true, value: undefined })
  const indoor = site === 'hangar' || site === 'garage'
  localStorage.setItem(
    'soar.fpv.prefs',
    JSON.stringify({
      frame: indoor ? 'whoop3' : 'spark5',
      place: site,
      mode: 'free',
      camera: 'fpv',
      quality: 'high',
      muted: true,
      wind: 0,
      air: false,
      assist: true,
      fps: false,
    }),
  )
  localStorage.setItem('soar.fpv.language', 'en')
  const t = (window.xrProbe = { renders: 0 })
  const now = () => performance.now()
  const observer = new MutationObserver(() => {
    const enter = document.querySelector('[data-do=immerse]')
    if (enter && !enter.disabled) {
      t.ready = now()
      observer.disconnect()
    }
  })
  observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] })
  addEventListener(
    'click',
    (e) => {
      if (e.target.closest('.vr-entry')) t.start = now()
      if (e.target.closest('[data-do=immerse]')) t.enter = now()
    },
    true,
  )
  const session = navigator.xr.requestSession.bind(navigator.xr)
  navigator.xr.requestSession = async (...args) => {
    const s = (window.xrProbeSession = await session(...args))
    const frame = s.requestAnimationFrame.bind(s)
    s.requestAnimationFrame = (cb) =>
      frame((time, f) => {
        t.pose ??= now()
        return cb(time, f)
      })
    return s
  }
  const submit = GPUQueue.prototype.submit
  GPUQueue.prototype.submit = function (commands) {
    const result = submit.call(this, commands)
    if (commands[0]?.label === 'SoarFPV XR resolve') {
      if (++t.renders === 1) {
        t.first = now()
        // The fence ends at WebGPU submission. The WebGL compositor blit
        // and actual display scanout do not belong to this timestamp.
        this.onSubmittedWorkDone().then(() => {
          t.drain = now()
        })
      }
    }
    return result
  }
}

const round = (n) => Math.round(n * 100) / 100
async function measure(origin, site, bridge) {
  const errors = []
  const b = await chromium.launch(browserOptions())
  try {
    const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (
        m.type() === 'error' ||
        /validation error|invalid shader|invalid texture|preparation skipped/i.test(m.text())
      )
        errors.push(m.text().slice(0, 300))
    })
    await p.addInitScript({
      content: runtime + '\n;(' + instrument.toString() + ')(' + JSON.stringify({ site, bridge }) + ')',
    })
    await p.goto(origin)
    await p.click('.vr-entry')
    await p.click('[data-do=immerse]', { timeout: 65000 })
    await p.waitForFunction((n) => window.xrProbe.renders >= n && window.xrProbe.drain, warmup + sample + 1, {
      timeout: 180000,
    })
    const t = await p.evaluate(async () => {
      await window.xrProbeSession.end()
      return window.xrProbe
    })
    await p.waitForSelector('#xr-report')
    const [download] = await Promise.all([p.waitForEvent('download'), p.click('[data-do=export-performance]')])
    const report = JSON.parse(await readFile(await download.path(), 'utf8'))
    if (errors.length) throw Error(errors.join('\n'))
    const { xr } = report
    const timing = [t.start, t.ready, t.enter, t.pose, t.first, t.drain]
    if (
      report.scene !== site ||
      xr.layer !== (bridge ? 'XRWebGLLayer' : 'XRGPUBinding') ||
      !timing.every((x, i) => Number.isFinite(x) && (!i || x >= timing[i - 1])) ||
      xr.perEye.width * 2 !== width ||
      xr.perEye.height !== height ||
      xr.window.count < warmup + sample
    )
      throw Error('Unexpected session dimensions, timing or frame count')
    const values = xr.window.intervalsMs.slice(warmup, warmup + sample)
    const duration = values.reduce((s, n) => s + n, 0)
    const sorted = values.toSorted((a, b) => a - b)
    return {
      site,
      layer: xr.layer,
      perEye: xr.perEye,
      browser: b.version(),
      settingsReadyMs: round(t.ready - t.start),
      firstCallbackMs: round(t.pose - t.enter),
      firstSubmitMs: round(t.first - t.enter),
      firstFenceMs: round(t.drain - t.enter),
      peakStartIntervalMs: Math.max(...xr.window.intervalsMs.slice(0, warmup)),
      activePairsPerSecond: round((sample * 1000) / duration),
      activeP95Ms: sorted[Math.floor(0.95 * (sample - 1))],
      report,
    }
  } finally {
    await b.close()
  }
}
const data = { headsetMeasured: false, runtime: 'IWER', width, height, warmup, sample, rounds, runs: [] }
const builds = previous
  ? [
      ['previous', previous],
      ['current', url],
    ]
  : [['current', url]]
for (let i = 0; i < rounds; i++) {
  for (const site of sites) {
    for (const bridge of [false, true]) {
      for (const [version, origin] of (i + Number(bridge)) % 2 ? builds.toReversed() : builds) {
        const result = { version, round: i + 1, ...(await measure(origin, site, bridge)) }
        data.runs.push(result)
        console.log(JSON.stringify({ ...result, report: undefined }))
        if (process.env.OUTPUT) await writeFile(process.env.OUTPUT, JSON.stringify(data, null, 2) + '\n')
      }
    }
  }
}
