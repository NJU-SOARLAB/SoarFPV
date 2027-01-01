import { flyRoomWeather } from './room-weather'
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'
import { FrameHistory } from '../src/view/frame-queue'

// A normal test run uses local signaling only, with real RTCDataChannels.
// Set LIVE_ROOMS=1 explicitly to include PeerJS Cloud and its ICE settings.
async function signal(page: Page, connections: Map<string, WebSocketRoute>) {
  if (process.env.LIVE_ROOMS === '1') return
  await page.addInitScript(() => {
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(config?: RTCConfiguration) {
        super({ ...config, iceServers: [] })
      }
    }
  })
  await page.routeWebSocket('wss://0.peerjs.com/**', (ws) => {
    const id = new URL(ws.url()).searchParams.get('id')!
    connections.set(id, ws)
    ws.onClose(() => connections.delete(id))
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw))
      if (m.type === 'HEARTBEAT') return
      connections.get(m.dst)?.send(JSON.stringify({ ...m, src: id }))
    })
    ws.send(JSON.stringify({ type: 'OPEN' }))
  })
}
function observe(page: Page, errors: string[]) {
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(r.status() + ' ' + new URL(r.url()).pathname)
  })
  page.on('websocket', (w) => {
    if (new URL(w.url()).pathname === '/soarfpv/ws') errors.push('Unexpected server connection')
  })
}

test('public solo launch loads only from the project path and does not contact signaling', async ({ page }) => {
  const errors: string[] = []
  observe(page, errors)
  page.on('websocket', () => errors.push('Unexpected WebSocket'))
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (url.pathname.match(/\/(?:reports|compare)\.html$/)) errors.push('Unrequested review page')
    if (
      url.protocol === 'http:' &&
      url.pathname.startsWith('/SoarFPV/') &&
      !url.pathname.match(/\/(direct|room-worker)-/)
    )
      return
    if (!['data:', 'blob:'].includes(url.protocol)) errors.push(url.pathname)
  })
  await page.goto('./')
  await page.click('[data-do=go]')
  await expect(page.locator('.flight-info span')).toBeVisible({ timeout: 60000 })
  await expect(page.locator('#view')).toHaveAttribute('data-engine', /webgpu/i)
  await expect(page.locator('dialog')).toBeHidden()
  await page.keyboard.press('Enter')
  await expect(page.locator('#startup')).toContainText(/armed/i)
  await page.keyboard.down('w')
  try {
    await expect(page.locator('[data-armed]')).toHaveAttribute('data-airborne', 'true')
    await expect(page.locator('#startup')).toBeHidden()
  } finally {
    await page.keyboard.up('w')
  }
  await page.keyboard.press('c')
  await expect(page.locator('#cam')).toHaveText('Chase')
  expect(errors).toEqual([])
})

for (const mode of ['race', 'battle']) {
  test('public WebRTC ' + mode + ' synchronizes pilots, scoring and host departure', async ({ browser }) => {
    const a = await browser.newPage({ locale: 'zh-CN' }),
      b = await browser.newPage({ locale: 'en-US' })
    const errors: string[] = []
    const signals = new Map<string, WebSocketRoute>()
    try {
      for (const [page, name] of [
        [a, 'Wing-A'],
        [b, 'Wing-B'],
      ] as const) {
        observe(page, errors)
        await signal(page, signals)
        await page.addInitScript(() =>
          localStorage.setItem(
            'soar.fpv.prefs',
            JSON.stringify({ frame: 'whoop3', place: 'hangar', quality: 'medium' }),
          ),
        )
        await page.goto('./')
        await page.click('nav [data-do=online]')
        await expect(page.locator('.join-form')).toContainText('PeerJS Cloud')
        await page.fill('#alias', name)
      }
      await a.click('[data-choice=online][data-val=' + mode + ']')
      await a.click('[data-do=create]')
      const code = await a.locator('.room-top h2').innerText({ timeout: 35000 })
      expect(code).toMatch(/^[A-Z2-9]{6}$/)
      await b.fill('#code', code.toLowerCase())
      await b.click('[data-do=join]')
      await expect(b.locator('.flight-info span')).toBeVisible({ timeout: 60000 })
      await expect(a.locator('[data-do=match]')).toBeEnabled({ timeout: 60000 })
      await a.click('[data-do=match]')
      await expect(b.locator('dialog')).toBeHidden()
      await expect(b.locator('#signal')).toContainText(/\d/)
      await expect(b.locator('#signal')).toHaveText('')
      const key = mode === 'race' ? 'ArrowUp' : 'Space'
      await a.keyboard.down(key)
      await expect(b.locator('#stats > div').filter({ hasText: 'Wing-A' }).locator('b')).toHaveText(
        mode === 'race' ? /^0 \/ 1/ : /^1\D/,
      )
      await a.keyboard.up(key)
      await a.keyboard.press('p')
      await a.click('dialog [data-do=leave]')
      await expect(b.locator('.multiplayer')).toBeVisible()
      expect(errors).toEqual([])
    } finally {
      await a.close()
      await b.close()
    }
  })
}

test('the gallery contains all 20 original pairs and compares both images on touch layouts', async ({ page }) => {
  const errors: string[] = []
  observe(page, errors)
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().startsWith('http')) requests.push(new URL(r.url()).pathname)
  })
  await page.setViewportSize({ width: 390, height: 820 })
  await page.goto('./compare.html#motors')
  await expect(page.locator('#motors')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#title')).toContainText('VOLT 5')
  await expect(page.locator('#size')).toContainText('WebGPU')
  for (const [id, n, width, height] of [
    ['motors', 6, 1280, 900],
    ['scenes', 8, 1600, 900],
    ['models', 6, 1280, 900],
  ] as const) {
    await page.click('#' + id)
    await expect(page.locator('#' + id)).toHaveAttribute('aria-pressed', 'true')
    const tiles = page.locator('#tiles button')
    await expect(tiles).toHaveCount(n)
    for (const tile of await tiles.all()) {
      await tile.click()
      const dims = await page.locator('img.main').evaluateAll(async (items) =>
        Promise.all(
          items.map(async (node) => {
            const img = node as HTMLImageElement
            await img.decode()
            return [img.naturalWidth, img.naturalHeight]
          }),
        ),
      )
      expect(dims).toEqual([
        [width, height],
        [width, height],
      ])
    }
  }
  await page.click('#four')
  await page.locator('#split').press('ArrowRight')
  await expect(page.locator('#split')).toHaveValue('51')
  await page.click('#language')
  await expect(page.locator('#title')).toContainText('直升机')
  await expect(page.locator('#split')).toHaveValue('51')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  expect(requests).toEqual(['/SoarFPV/compare.html'])
  expect(errors).toEqual([])
})
test('performance comparison reads local JSON without contacting any other endpoint', async ({ page }) => {
  const errors: string[] = []
  observe(page, errors)
  await page.goto('./reports.html')
  page.on('request', (r) => {
    if (r.url().startsWith('http')) errors.push(new URL(r.url()).pathname)
  })
  const history = new FrameHistory()
  for (const ms of [10, 10, 10, 10, 10, 10, 20]) history.push(ms)
  const report = {
    schema: 'soarfpv.performance.v1',
    scene: 'field',
    aircraft: 'spark5',
    quality: 'high',
    desktop: {
      window: history.report(),
      output: { width: 2560, height: 1440 },
      samples: 4,
      gpuDrawSmoothedMs: 3,
      estimatedRendererMiB: null,
    },
    xr: {
      layer: 'XRGPUBinding',
      perEye: { width: 2160, height: 2160 },
      nominalHz: 90,
      activeSeconds: 0.08,
      stereoRenders: 8,
      rotationReprojections: 1,
      fps: 87.5,
      window: history.report(),
    },
  }
  const input = page.locator('input[type=file]')
  for (let i = 0; i < 2; i++)
    await input.nth(i).setInputFiles({
      name: 'soarfpv-performance.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(report)),
    })
  await expect(page.locator('#difference')).toContainText('0.00 FPS')
  const first = page.locator('article').first()
  await expect(first).toContainText('Rotation reprojections')
  await expect(first).toContainText('11.11 ms')
  await expect(first.locator('.metrics b').first()).toHaveText('87.50')
  await page.selectOption('#goal', '120')
  await expect(first).toContainText('8.33 ms')
  await first.locator('select').selectOption('desktop')
  await expect(first).toContainText('GPU draw')
  await expect(page.locator('#difference')).toContainText('different work')
  await input.first().setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(first.getByRole('alert')).toContainText('Cannot read')
  await expect(first.locator('.metrics b').first()).toHaveText('87.50')
  expect(errors).toEqual([])
})

test('public WebRTC room shares host weather and guest instruments in a live battle', async ({ browser }) => {
  test.setTimeout(180000)
  const a = await browser.newPage({ viewport: { width: 1380, height: 880 } })
  const b = await browser.newPage({ viewport: { width: 1250, height: 860 } })
  try {
    const connections = new Map<string, WebSocketRoute>()
    await signal(a, connections)
    await signal(b, connections)
    await flyRoomWeather(a, b, true)
  } finally {
    await a.close()
    await b.close()
  }
})
