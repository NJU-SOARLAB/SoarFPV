import { test, expect, type Page } from '@playwright/test'
import { fleet } from '../src/sim/fleet'

function report(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 240))
  })
  page.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(String(r.status()) + ' ' + r.url())
  })
  return errors
}

async function home(page: Page, options: Record<string, unknown> = {}) {
  await page.addInitScript(
    (options) => {
      if (!localStorage.getItem('soar.fpv.prefs')) localStorage.setItem('soar.fpv.prefs', JSON.stringify(options))
    },
    { frame: 'whoop3', place: 'hangar', quality: 'high', ...options },
  )
  await page.goto('./')
  await expect(page.locator('.landing')).toBeVisible()
}
async function start(page: Page) {
  await page.click('[data-do=go]')
  await expect(page.locator('.flight-info span')).toBeVisible({ timeout: 48_000 })
  await expect(page.locator('dialog')).not.toBeVisible()
  await expect(page.locator('#view')).toHaveAttribute('data-engine', /webgpu/i)
}

test('unsupported WebGPU gives an actionable message without allocating a WebGL canvas', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'gpu', { value: undefined })
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
      if (kind.includes('webgl')) throw new Error('WebGL context was requested')
      return Reflect.apply(getContext, this, [kind, ...args])
    } as typeof getContext
  })
  const errors = report(page)
  await home(page)
  await page.click('[data-do=go]')
  await expect(page.locator('dialog')).toContainText('WebGPU')
  await expect(page.locator('#view')).toHaveCount(0)
  await page.click('dialog [data-do=close]')
  await expect(page.locator('.landing')).toBeVisible()
  expect(errors).toEqual([])
})

test('core WebGPU flies on Ultra without optional filtering, timestamp or texture compression features', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const request = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (this: GPUAdapter, options?: GPUDeviceDescriptor) {
      return request.call(this, { ...options, requiredFeatures: [] })
    }
    const context = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
      if (kind.includes('webgl')) throw new Error('Unexpected WebGL context')
      return Reflect.apply(context, this, [kind, ...args])
    } as typeof context
  })
  const errors = report(page)
  await home(page, { camera: 'fpv', air: true, temporal: true, muted: true })
  await start(page)
  await page.keyboard.press('c')
  await expect(page.locator('#cam')).toHaveText('Chase')
  await page.waitForTimeout(450)
  await page.keyboard.press('p')
  await expect(page.locator('dialog [data-do=resume]')).toBeVisible()
  expect(errors).toEqual([])
})

test('both languages, all aircraft, indoor compatibility and maps', async ({ browser }) => {
  test.setTimeout(140000)
  const page = await browser.newPage({ locale: 'zh-HK', viewport: { width: 1320, height: 812 } })
  // Stress the whole selection path before the first WebGPU adapter
  // arrives. The final model must be the one selected while it was pending.
  await page.addInitScript(() => {
    const state = { calls: 0, release: () => {} }
    const wait = new Promise<void>((resolve) => {
      state.release = resolve
    })
    const request = GPU.prototype.requestAdapter
    GPU.prototype.requestAdapter = async function (...args) {
      state.calls++
      await wait
      return request.apply(this, args)
    }
    Object.assign(window, { hangarProbe: state })
  })
  const errors = report(page)
  try {
    await home(page, { place: 'field', frame: 'spark5' })
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expect(page.locator('[data-do=go]')).toContainText('开始飞行')
    await page.click('.tools [data-do=options]')
    await page.click('[data-choice=language][data-val=en]')
    await page.click('[data-do=apply]')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.locator('.landing')).not.toContainText(/[一-龥]/u)
    await page.click('.vehicle')
    for (const kind of ['quad', 'wing', 'heli']) {
      await page.click('[data-choice=type][data-val=' + kind + ']')
      const rows = page.locator('[data-plane]')
      await expect(rows).toHaveCount(fleet.filter((f) => f.kind === kind).length)
      if (kind === 'wing') await expect(page.locator('[data-plane=cirrus]')).toContainText('CIRRUS 26')
      for (let i = 0; i < (await rows.count()); i++) {
        const name = await rows.nth(i).locator('b').innerText()
        await rows.nth(i).click()
        await expect(page.locator('.model-name h2')).toHaveText(name)
        await expect(page.locator('.hangar')).not.toContainText(/[一-龥]/u)
      }
    }
    await expect(page.locator('.studio-preview')).toBeVisible()
    await expect(page.locator('.studio-preview')).toHaveAttribute('src', /rift580\.webp$/)
    const calls = () =>
      page.evaluate(() => (window as unknown as { hangarProbe: { calls: number } }).hangarProbe.calls)
    await expect.poll(calls, { timeout: 32000 }).toBe(1)
    await page.evaluate(() => (window as unknown as { hangarProbe: { release: () => void } }).hangarProbe.release())
    await expect(page.locator('#studio')).toHaveAttribute('data-engine', /webgpu/i, { timeout: 48000 })
    await expect(page.locator('#studio')).toHaveAttribute('data-model', 'rift580', { timeout: 48000 })
    await expect(page.locator('.studio-preview')).toBeHidden()
    expect(await calls()).toBe(1)
    await page.click('[data-do=select]')
    await page.click('.location')
    await expect(page.locator('[data-map]')).toHaveCount(9)
    await expect(page.locator('[data-map=meadow]')).toBeVisible()
    await page.click('[data-map=hangar]')
    await page.click('[data-do=select]')
    await expect(page.locator('.vehicle')).toContainText('MICA 3')
    await page.click('.tools [data-do=options]')
    await page.click('[data-choice=language][data-val=auto]')
    await page.click('[data-do=apply]')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    expect(errors).toEqual([])
  } finally {
    await page.close()
  }
})

test('cold-start, throttle interlock, flight cameras, live language, reset and exit', async ({ page }) => {
  const errors = report(page)
  await page.addInitScript(() => {
    const fill = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (
      this: CanvasRenderingContext2D,
      ...args: Parameters<typeof fill>
    ) {
      if (this.canvas.id === 'hud' && args[0].startsWith('P95 ')) this.canvas.dataset.p95 = args[0]
      return Reflect.apply(fill, this, args)
    }
  })
  await home(page, { fps: true })
  await start(page)
  await expect(page.locator('#hud')).toHaveAttribute('data-p95', /^P95 [1-9]\d*\.\d ms$/)
  const size = await page.locator('#view').evaluate((c: HTMLCanvasElement) => [c.width, c.height])
  expect(size).toEqual([1280, 800])
  await expect(page.locator('#cam')).toHaveText('FPV')
  await page.keyboard.down('w')
  await page.waitForTimeout(440)
  await page.keyboard.up('w')
  await page.keyboard.press('b')
  await expect(page.locator('#startup')).toContainText(/throttle/i)
  // A complete tap within one task deliberately leaves no animation
  // frame between keydown and keyup.
  await page.evaluate(() => {
    for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'Digit0' }))
  })
  await expect(page.locator('button[data-do=arm]')).toBeVisible()
  await page.keyboard.press('e')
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
  await page.keyboard.press('p')
  await page.click('dialog [data-do=options]')
  await page.click('[data-val=zh]')
  await page.click('[data-do=apply]')
  await expect(page.locator('#cam')).toHaveText('第三人称')
  await expect(page.locator('#hud')).toHaveAttribute('aria-label', '飞行仪表')
  await page.keyboard.press('c')
  await expect(page.locator('#cam')).toHaveText('地面视角')
  await page.keyboard.press('r')
  await expect(page.locator('#startup')).toContainText('电源关闭')
  await page.keyboard.press('Escape')
  await page.click('[data-do=leave]')
  await expect(page.locator('.landing')).toBeVisible()
  await page.waitForTimeout(300)
  expect(errors).toEqual([])
})

test('radio calibration, persistence, valid travel and hot unplug', async ({ page }) => {
  const errors = report(page)
  await page.addInitScript(() => {
    const pad = {
      connected: true,
      index: 1,
      id: 'Test transmitter',
      mapping: '',
      timestamp: 0,
      axes: [0.04, -0.04, 0.06, -0.07],
      buttons: Array.from({ length: 11 }, () => ({ pressed: false, value: 0, touched: false })),
    }
    Object.assign(window, { pad })
    // A radio of the same make and model is still plugged into a different port.
    const other = structuredClone(pad)
    other.index = 2
    Object.defineProperty(navigator, 'getGamepads', { value: () => [null, pad.connected ? pad : null, other] })
  })
  const toggle = async (values: number[]) => {
    await page.evaluate((values) => {
      ;(window as any).pad.axes = values
    }, values)
    await page.waitForTimeout(160)
  }
  await home(page, { air: true })
  await page.click('.tools [data-do=controls]')
  await page.click('[data-val=gamepad]')
  await page.click('[data-pad=center]')
  await toggle([-0.97, -0.95, -0.92, -0.76])
  await toggle([0.91, 0.93, 0.78, 0.84])
  await toggle([0.04, -0.04, 0.06, -0.07])
  await page.click('[data-pad=finish]')
  await page.click('[data-pad=save]')
  await expect(page.locator('dialog')).toBeHidden()
  const profile = await page.evaluate(() => JSON.parse(localStorage.getItem('soar.fpv.pad.Test transmitter|4|11')!))
  expect(profile.channels.roll).toMatchObject({ axis: 2, low: -0.92, center: 0.06, high: 0.78 })
  await page.reload()
  await expect(page.locator('.device-btn')).not.toContainText('Keyboard')
  await start(page)
  await page.evaluate(() => {
    ;(window as any).pad.buttons[1].pressed = true
  })
  await expect(page.locator('#cam')).toHaveText('Chase')
  await page.evaluate(() => {
    ;(window as any).pad.connected = false
  })
  await expect(page.locator('dialog')).toContainText('Controller disconnected')
  await page.click('[data-do=resume]')
  await expect(page.locator('[data-val=keyboard]')).toBeVisible()
  await page.click('[data-val=keyboard]')
  await page.click('[data-pad=save]')
  await page.click('[data-do=resume]')
  await expect(page.locator('dialog')).not.toBeVisible()
  expect(errors).toEqual([])
})

test('mobile controls, viewport and first target', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  try {
    const errors = report(page)
    await home(page)
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390)
    await page.click('[data-mode=target]')
    await page.setViewportSize({ width: 844, height: 390 })
    await start(page)
    await expect(page.locator('#virtual')).toBeVisible()
    await expect(page.locator('#flight-note')).toContainText('Tap Fire')
    await page.locator('[data-hold=fire]').tap()
    await expect(page.locator('#flight-note strong').first()).toHaveText('2/10')
    await expect(page.locator('[data-stick]')).toHaveCount(2)
    expect(errors).toEqual([])
  } finally {
    await page.close()
  }
})

for (const mode of ['battle', 'race'])
  test('two browser pilots complete a ' + mode + ' action through the live server', async ({ browser }) => {
    const a = await browser.newPage({ viewport: { width: 1040, height: 690 } })
    const b = await browser.newPage({ viewport: { width: 1040, height: 690 } })
    try {
      const errors = [report(a), report(b)]
      const packets: any[] = []
      b.on('websocket', (ws) =>
        ws.on('framereceived', (m) => {
          const packet = JSON.parse(m.payload.toString())
          if (packet.type === 'state') packets.push(packet)
        }),
      )
      for (const [page, name] of [
        [a, 'Pilot-A'],
        [b, 'Pilot-B'],
      ] as const) {
        await home(page, { quality: 'medium' })
        await page.click('nav [data-do=online]')
        await page.fill('#alias', name)
      }
      await a.click('[data-choice=online][data-val=' + mode + ']')
      await a.click('[data-do=create]')
      const code = await a.locator('.room-top h2').innerText()
      expect(code).toMatch(/^[A-Z2-9]{6}$/)
      await b.fill('#code', code)
      await b.click('[data-do=join]')
      await expect(b.locator('.flight-info span')).toBeVisible({ timeout: 45000 })
      await expect(a.locator('[data-do=match]')).toBeEnabled({ timeout: 45000 })
      await a.click('[data-do=match]')
      await expect.poll(() => packets.at(-1)?.state.phase).toBe('play')
      await expect(a.locator('dialog')).toBeHidden()
      if (mode === 'battle') {
        await a.keyboard.down('Space')
        await expect.poll(() => packets.some((p) => p.events.some((e: any) => e.type === 'down' && e.by))).toBe(true)
        await a.keyboard.up('Space')
        await expect.poll(() => packets.some((p) => p.events.some((e: any) => e.type === 'respawn'))).toBe(true)
        expect(packets.at(-1).state.players.some((p: any) => p.alias === 'Pilot-A' && p.score >= 1)).toBe(true)
      } else {
        await a.keyboard.down('ArrowUp')
        await expect
          .poll(() => packets.some((p) => p.events.some((e: any) => e.type === 'gate' && e.gate === 0)))
          .toBe(true)
        await a.keyboard.up('ArrowUp')
      }
      await a.keyboard.press('p')
      await a.click('[data-do=leave]')
      await expect.poll(() => packets.at(-1)?.state.players.length).toBe(1)
      expect(errors.flat()).toEqual([])
    } finally {
      await a.close()
      await b.close()
    }
  })

test('losing the WebGPU device ends the flight and reloads with a fresh device', async ({ page }) => {
  // A device.destroy() is an intentional teardown and Three ignores it.
  // Reproduce the unexpected device.lost notification independently.
  await page.addInitScript(() => {
    const request = GPUAdapter.prototype.requestDevice
    GPUAdapter.prototype.requestDevice = async function (this: GPUAdapter, options?: GPUDeviceDescriptor) {
      const device = await request.call(this, options)
      const signal = new Promise((resolve) => {
        window.addEventListener('simulated-loss', () => resolve({ reason: 'unknown', message: 'test event' }), {
          once: true,
        })
      })
      Object.defineProperty(device, 'lost', { value: Promise.race([device.lost, signal]) })
      return device
    }
  })
  const errors = report(page)
  await home(page, { quality: 'medium' })
  await start(page)
  await page.evaluate(() => window.dispatchEvent(new Event('simulated-loss')))
  const dialog = page.locator('dialog')
  await expect(dialog).toContainText('WebGPU connection lost')
  await expect(page.locator('#view')).toHaveCount(0)
  await expect(dialog.locator('[data-do=resume]')).toHaveCount(0)
  await dialog.locator('[data-do=go]').click()
  await expect(page.locator('.flight-info span')).toBeVisible({ timeout: 45000 })
  await expect(dialog).not.toBeVisible()
  expect(errors).toEqual([])
})

test('a missing texture stops loading and retry restores the complete scene', async ({ page }) => {
  const exceptions: string[] = []
  page.on('pageerror', (e) => exceptions.push(e.message))
  await page.route('**/textures/hangar_concrete_floor.ktx2', (r) => r.abort(), { times: 1 })
  await home(page, { quality: 'medium' })
  await page.click('[data-do=go]')
  await expect(page.locator('dialog')).toContainText('Some scene assets could not be downloaded.')
  await expect(page.locator('#view')).toHaveCount(0)
  await page.click('dialog [data-do=go]')
  await expect(page.locator('.flight-info span')).toBeVisible({ timeout: 45000 })
  expect(exceptions).toEqual([])
})

test('a cancelled launch cannot take over a subsequent flight', async ({ page }) => {
  let release!: () => void, started!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const request = new Promise<void>((resolve) => {
    started = resolve
  })
  const errors = report(page)
  await page.route(
    '**/models/racking.glb',
    async (route) => {
      started()
      await gate
      await route.continue()
    },
    { times: 1 },
  )
  await home(page, { quality: 'medium' })
  await page.click('[data-do=go]')
  await request
  await expect(page.locator('#load-label')).toHaveText('Loading models and materials')
  await expect(page.locator('#load-units')).toHaveText(/\d+ \/ \d+/)
  const fraction = await page.locator('#load-progress').evaluate((el) => (el as HTMLProgressElement).position)
  expect(fraction).toBeGreaterThanOrEqual(0)
  expect(fraction).toBeLessThan(1)
  await page.click('dialog [data-do=leave]')
  await expect(page.locator('.landing')).toBeVisible()
  await page.click('[data-do=go]')
  release()
  await expect(page.locator('.flight-info span')).toBeVisible({ timeout: 45000 })
  await expect(page.locator('#view')).toHaveCount(1)
  await expect(page.locator('dialog')).not.toBeVisible()
  expect(errors).toEqual([])
})

test('gear, flaps and a live language change stay in sync on the EDF', async ({ page }) => {
  const errors = report(page)
  await home(page, { frame: 'vector', place: 'field', air: true, camera: 'chase' })
  await start(page)
  const gear = page.locator('#mechanics [data-do=gear]')
  const flaps = page.locator('#mechanics [data-do=flaps]')
  await expect(gear).toContainText('Gear · Up')
  await page.keyboard.press('l')
  await expect(gear).toContainText('Gear · Down')
  await flaps.click()
  await expect(flaps).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('p')
  await page.click('dialog [data-do=options]')
  await page.click('[data-choice=language][data-val=zh]')
  await page.click('[data-do=apply]')
  await expect(gear).toContainText('起落架 · 已放下')
  await gear.click()
  await expect(gear).toContainText('起落架 · 已收起')
  await page.keyboard.press('f')
  await expect(flaps).toHaveAttribute('aria-pressed', 'false')
  expect(errors).toEqual([])
})

test('guided identification on a six-axis radio supports cancellation and a physical low throttle', async ({
  page,
}) => {
  const errors = report(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const rest = [0.02, 0, 0.04, 0, 0.97, -0.03]
  await page.addInitScript((axes) => {
    const pad = { axes, index: 2, id: 'Guided', connected: true, buttons: [] }
    Object.assign(window, { pad })
    Object.defineProperty(navigator, 'getGamepads', { value: () => [null, null, pad] })
  }, rest)
  const move = async (axes: number[]) =>
    page.evaluate((axes) => {
      ;(window as any).pad.axes = axes
    }, axes)
  await home(page)
  await page.click('.tools [data-do=controls]')
  await page.click('[data-val=gamepad]')
  await page.click('[data-pad=identify]')
  await expect(page.locator('.learning')).toContainText('Raise throttle')
  await page.click('[data-pad=cancel]')
  await expect(page.locator('select[data-axis=throttle]')).toHaveValue('1')
  await page
    .locator('label.toggle')
    .filter({ has: page.locator('[data-toggle=spring]') })
    .click()
  await page.click('[data-pad=identify]')
  const learn = page.locator('.learning h3')
  for (const [id, x, label] of [
    [4, -0.92, 'Raise throttle'],
    [5, 0.78, 'Move yaw'],
    [2, -0.96, 'Pull pitch'],
    [0, -0.98, 'Move roll'],
  ] as const) {
    await expect(learn).toContainText(label)
    await expect(page.locator('.learning')).not.toContainText(/[一-龥]/u)
    const next = rest.slice()
    next[id] = x
    await move(next)
    await expect(learn).toContainText('Return the sticks')
    await move(rest)
  }
  await expect(page.locator('[data-pad=finish]')).toBeVisible()
  await expect(page.locator('select[data-axis=yaw]')).toHaveValue('5')
  await expect(page.locator('input[data-axis=roll]')).toBeChecked()
  await move([0.99, 0, 0.91, 0, 0.97, -0.94])
  await expect(page.locator('.axis-row output').last()).toHaveText('-100%')
  await move(rest)
  await expect(page.locator('.axis-row output').last()).toHaveText('0%')
  await page.click('[data-pad=finish]')
  await page.click('[data-pad=save]')
  await expect(page.locator('dialog')).not.toBeVisible()
  const profile = await page.evaluate(() => JSON.parse(localStorage.getItem('soar.fpv.pad.Guided|6|0')!))
  expect(profile.spring).toBe(false)
  expect(profile.channels.throttle).toMatchObject({ axis: 4, reverse: true, low: -0.92, high: 0.97 })
  expect(profile.channels.roll).toMatchObject({ axis: 0, reverse: true, low: -0.98, high: 0.99 })
  expect(profile.buttons.arm).toBe(-1)
  expect(errors).toEqual([])
})

// Inspect the actual Web Audio graph on a pilot page. The analyser has
// no output and observes only the simulator's final limiter.
test('power, HUD RPM and the measured blade tone agree through throttle, mute and pause', async ({ page }) => {
  const errors = report(page)
  await page.addInitScript(() => {
    let rpm = 0,
      maxRpm = 0
    const draw = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (
      this: CanvasRenderingContext2D,
      ...args: Parameters<typeof draw>
    ) {
      if (this.canvas.id === 'hud' && args[0].endsWith(' rpm')) {
        rpm = Number(args[0].replace(/[^0-9]/g, ''))
        maxRpm = Math.max(rpm, maxRpm)
      }
      return Reflect.apply(draw, this, args)
    }
    const create = AudioContext.prototype.createWaveShaper
    AudioContext.prototype.createWaveShaper = function (this: AudioContext) {
      const node = create.call(this)
      const probe = this.createAnalyser()
      probe.smoothingTimeConstant = 0
      probe.fftSize = 4096
      const signal = new Float32Array(probe.fftSize)
      const spectrum = new Float32Array(probe.frequencyBinCount)
      const step = this.sampleRate / probe.fftSize
      node.connect(probe)
      Object.assign(window, {
        measure: () => {
          probe.getFloatTimeDomainData(signal)
          probe.getFloatFrequencyData(spectrum)
          let peak = 0,
            loudest = -Infinity,
            bin = 0
          for (const v of signal) peak = Math.max(peak, Math.abs(v))
          for (let i = 0; i < spectrum.length; i++) {
            if (i * step < 400 || i * step > 2600) continue
            if (spectrum[i] > loudest) {
              loudest = spectrum[i]
              bin = i
            }
          }
          return { peak, rpm, maxRpm, hz: bin * step }
        },
      })
      return node
    }
  })
  await home(page, { air: true, volume: 70, muted: false })
  await start(page)
  const read = () => page.evaluate(() => (window as any).measure())
  await expect
    .poll(async () => {
      const m = await read()
      if (m.rpm < 10000 || m.peak < 0.01 || m.peak > 1) return Infinity
      return Math.abs(m.hz - (m.rpm * 3) / 60)
    })
    .toBeLessThan(36)
  const base = (await read()).rpm
  await page.keyboard.down('w')
  try {
    await expect.poll(async () => (await read()).maxRpm).toBeGreaterThan(base * 1.06)
  } finally {
    await page.keyboard.up('w')
  }
  await page.keyboard.press('v')
  await expect.poll(async () => (await read()).peak).toBeLessThan(0.0005)
  await page.keyboard.press('v')
  await expect.poll(async () => (await read()).peak).toBeGreaterThan(0.01)
  await page.keyboard.press('p')
  await expect.poll(async () => (await read()).peak).toBeLessThan(0.0005)
  await page.click('[data-do=resume]')
  await expect.poll(async () => (await read()).peak).toBeGreaterThan(0.01)
  for (const value of ['0', '100']) {
    await page.keyboard.press('p')
    await page.click('dialog [data-do=options]')
    await page.fill('dialog [data-range=engineVolume]', value)
    await page.click('dialog [data-do=apply]')
    await expect(page.locator('dialog')).toBeHidden()
    if (value === '0') {
      await expect.poll(async () => (await read()).peak).toBeLessThan(0.0005)
      expect((await read()).rpm).toBeGreaterThan(9000)
    } else await expect.poll(async () => (await read()).peak).toBeGreaterThan(0.01)
  }
  expect(errors).toEqual([])
})

for (const [place, quality] of [
  ['canyon', 'low'],
  ['sierra', 'medium'],
  ['islands', 'high'],
] as const)
  test(`${place} renders with ${quality} terrain detail and local illumination`, async ({ page }) => {
    const errors = report(page)
    const loads: string[] = []
    page.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (/\/(light|dem)\//.test(pathname)) loads.push(pathname)
    })
    await home(page, { place, quality, frame: 'atlas7', air: true, camera: 'chase' })
    if (place === 'canyon') {
      await page.route('**/light/canyon.gz', (r) => r.fulfill({ status: 200, body: Buffer.from([1, 2, 3]) }), {
        times: 1,
      })
      await page.click('[data-do=go]')
      const dialog = page.locator('dialog')
      await expect(dialog).toContainText('Some scene assets could not be downloaded.')
      await expect(page.locator('#view')).toHaveCount(0)
      await dialog.locator('[data-do=go]').click()
      await expect(page.locator('.flight-info span')).toBeVisible({ timeout: 48000 })
      await expect(dialog).not.toBeVisible()
    } else await start(page)
    const light = '/soarfpv/light/' + place + '.gz'
    expect(loads.filter((p) => p === light)).toHaveLength(place === 'canyon' ? 2 : 1)
    if (place === 'islands') expect(loads).toEqual([light])
    else expect(loads).toContain('/soarfpv/dem/' + place + '.gz')
    await expect(page.locator('#view')).toHaveAttribute('data-engine', /webgpu/i)
    await expect(page.locator('#view')).toHaveAttribute('width', quality === 'low' ? '1100' : '1280')
    await expect(page.locator('#cam')).toHaveText('Chase')
    await page.keyboard.press('c')
    await expect(page.locator('#cam')).toHaveText('Ground')
    await page.keyboard.press('p')
    await page.click('dialog [data-do=leave]')
    await expect(page.locator('.landing')).toBeVisible()
    expect(errors).toEqual([])
  })
