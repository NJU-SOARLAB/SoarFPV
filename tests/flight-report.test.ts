import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { downloadPerformance, performanceReport } from '../src/ui/flight-report'
import { language, setLanguage, tr } from '../src/ui/i18n'
import { FrameQueue } from '../src/view/frame-queue'
import { XRStats } from '../src/view/xr/stats'

const ready = { onSubmittedWorkDone: () => Promise.resolve() }
function flight() {
  return {
    site: { place: { id: 'sierra' }, frame: { id: 'spark5', name: 'private-name' } },
    scene: { quality: 'high' },
    canvas: { width: 3840, height: 2160 },
    renderer: { sceneSamples: 4, info: { memory: { total: 314572800 } }, device: { serial: 'private-serial' } },
    frames: new FrameQueue(),
    net: { alias: 'private-alias', room: 'private-room', peer: 'private-peer' },
  }
}

test('an opt-in report keeps queue stalls and excludes pauses, disabled timing and previous GPU probes', async () => {
  const g = flight(),
    q = g.frames
  assert.equal(performanceReport(g, true), undefined)
  let release!: () => void
  const unavailable = {
    onSubmittedWorkDone: () =>
      new Promise<void>((resolve) => {
        release = resolve
      }),
  }
  q.submit(unavailable, 0, true)
  assert.equal(performanceReport(g, true), undefined)
  q.submit(ready, 8, true)
  assert.ok(q.busy)
  release()
  await q.next
  q.submit(ready, 52, true)
  await q.next
  q.internal = '3840×2160  TAA'
  assert.ok(q.beginProbe(52))
  q.endProbe(Promise.resolve({ delta: 4.25 }))
  await Promise.resolve()
  assert.equal(performanceReport(g, false), undefined)
  const report = performanceReport(g, true)!
  assert.ok(!JSON.stringify(report).includes('private-'))
  assert.equal(report.xr, null)
  const desktop = report.desktop!
  assert.deepEqual(desktop.output, { width: 3840, height: 2160 })
  assert.equal(desktop.lastRenderSize, '3840×2160  TAA')
  assert.equal(desktop.estimatedRendererMiB, 300)
  assert.equal(desktop.gpuDrawSmoothedMs, 4.25)
  assert.deepEqual(desktop.window.intervalsMs, [8, 44])
  assert.equal(desktop.window.fps, 38.46)
  assert.equal(desktop.window.over120HzBudget, 1)
  q.reset()
  q.submit(ready, 60000, true)
  await q.next
  assert.equal(performanceReport(g, true), undefined)
  q.submit(ready, 60010, true)
  await q.next
  assert.deepEqual(q.report()!.intervalsMs, [10])
  q.submit(ready, 60020, false)
  await q.next
  assert.equal(performanceReport(g, true), undefined)
  assert.deepEqual(desktop.window.intervalsMs, [8, 44])
  assert.equal(q.gpuMs, 0)
})

test('the export wraps at 3600 intervals while the live graph still contains the last 120', async () => {
  const g = flight(),
    q = g.frames
  let t = 0
  for (let i = 0; i <= 3700; i++) {
    if (i > 0) t += i <= 100 ? 77 : i <= 3500 ? 1000 / 120 : 12
    q.submit(ready, t, true)
    await q.next
  }
  const desktop = performanceReport(g, true)!.desktop!
  const w = desktop.window
  assert.equal(w.count, 3600)
  assert.equal(w.p50Ms, 8.333)
  assert.equal(w.p95Ms, 12)
  assert.equal(w.maxMs, 12)
  assert.equal(w.over120HzBudget, 200)
  assert.equal(w.intervalsMs[0], 8.333)
  assert.equal(w.intervalsMs.at(-1), 12)
  assert.equal(desktop.gpuDrawSmoothedMs, null)
  assert.equal(q.size, 120)
  assert.equal(q.p95, 12)
  assert.deepEqual(
    Array.from({ length: 120 }, (_, i) => q.interval(i)),
    w.intervalsMs.slice(-120),
  )
})

test('VR exports native eye dimensions and redraw timing independently of reprojections and desktop sampling', async () => {
  const m = new XRStats()
  const g = flight()
  const meta = {
    scene: 'sierra',
    aircraft: 'spark5',
    layer: 'XRGPUBinding',
    width: 1552,
    height: 1680,
    hz: 120,
    pose: 'private-pose',
    serial: 'private-id',
  }
  assert.equal(performanceReport({ ...g, xrStats: { ...meta, ...m.report() } }, false), undefined)
  for (let i = 0; i <= 120; i++) m.measure((i * 1000) / 120, i % 2 === 0, false)
  m.measure(1020, true, true)
  for (let i = 0; i <= 60; i++) m.measure(80000 + (i * 1000) / 120, i % 2 === 0, false)
  const source = { ...g, xrStats: { ...meta, ...m.report() } }
  const report = performanceReport(source, false)!
  assert.ok(!JSON.stringify(report).includes('private-'))
  assert.equal(report.desktop, null)
  assert.equal(report.xr!.nominalHz, 120)
  assert.equal(report.xr!.layer, 'XRGPUBinding')
  assert.deepEqual(report.xr!.perEye, { width: 1552, height: 1680 })
  assert.equal(report.xr!.fps, 60)
  assert.equal(report.xr!.stereoRenders, 92)
  assert.equal(report.xr!.rotationReprojections, 90)
  assert.equal(report.xr!.window!.count, 90)
  assert.equal(report.xr!.window!.maxMs, 16.667)
  assert.equal(report.xr!.activeSeconds, 1.5)
  source.xrStats.hz = 0
  g.frames.submit(ready, 10, true)
  await g.frames.next
  g.frames.submit(ready, 18, true)
  await g.frames.next
  const combined = performanceReport(source, true)!
  assert.equal(combined.desktop!.window.fps, 125)
  assert.equal(combined.xr!.nominalHz, null)
  assert.equal(combined.xr!.fps, 60)
})

function replace(t: TestContext, object: object, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(object, name)
  Object.defineProperty(object, name, { value, configurable: true, writable: true })
  t.after(() => {
    if (previous) Object.defineProperty(object, name, previous)
    else Reflect.deleteProperty(object, name)
  })
}

test('the localized JSON is downloaded from a temporary blob and unsupported or blocked downloads return false', async (t) => {
  const g = flight()
  g.frames.submit(ready, 0, true)
  g.frames.submit(ready, 20, true)
  const original = language
  let file!: Blob,
    cleanup!: () => void,
    removed = 0,
    revoked = 0
  const link = {
    download: '',
    href: '',
    hidden: false,
    click() {
      assert.equal(this.href, 'blob:local')
    },
    remove() {
      removed++
    },
  }
  const doc = {
    documentElement: { lang: '' },
    createElement: (): object => link,
    querySelector: () => ({ append: (a: unknown) => assert.equal(a, link) }),
  }
  replace(t, globalThis, 'document', doc)
  replace(t, URL, 'createObjectURL', (value: Blob) => {
    file = value
    return 'blob:local'
  })
  replace(t, URL, 'revokeObjectURL', (url: string) => {
    assert.equal(url, 'blob:local')
    revoked++
  })
  replace(t, globalThis, 'setTimeout', (fn: () => void) => {
    cleanup = fn
  })
  try {
    setLanguage('en', false)
    assert.equal(tr('导出性能报告'), 'Export performance report')
    const report = performanceReport(g, true)!
    assert.match(report.note, /scanout/)
    assert.ok(downloadPerformance(report))
    assert.equal(link.download, 'soarfpv-performance.json')
    assert.equal(file.type, 'application/json')
    assert.deepEqual(JSON.parse(await file.text()), report)
    assert.equal(removed, 1)
    cleanup()
    assert.equal(revoked, 1)
    setLanguage('zh', false)
    assert.match(performanceReport(g, true)!.note, /扫描时间/)
    link.click = () => {
      throw Error('download blocked')
    }
    assert.equal(downloadPerformance(report), false)
    cleanup()
    assert.equal(revoked, 2)
    assert.equal(removed, 2)
    doc.createElement = () => ({})
    assert.equal(downloadPerformance(report), false)
  } finally {
    setLanguage(original, false)
  }
})
