import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'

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
