import { test, expect, type Page } from '@playwright/test'

async function observe(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 180))
  })
  page.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(new URL(r.url()).pathname)
  })
  await page.addInitScript(() => {
    localStorage.setItem(
      'soar.fpv.prefs',
      JSON.stringify({
        place: 'hangar',
        frame: 'whoop3',
        quality: 'high',
        volume: 50,
        musicVolume: 55,
        music: true,
      }),
    )
    const play = AudioBufferSourceNode.prototype.start
    const songs: number[] = []
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof play>) {
      if (this.buffer && this.loop && this.buffer.duration > 60) songs.push(this.buffer.duration)
      return Reflect.apply(play, this, args)
    }
    const link = AudioNode.prototype.connect
    // One analyser on the soundtrack master, with no additional audible output.
    let monitor: AnalyserNode | undefined
    AudioNode.prototype.connect = function (this: AudioNode, ...args: any[]) {
      if (this instanceof GainNode && args[0] instanceof AudioDestinationNode && !monitor) {
        monitor = this.context.createAnalyser()
        monitor.fftSize = 4096
        Reflect.apply(link, this, [monitor])
      }
      return Reflect.apply(link, this, args)
    } as typeof link
    Object.assign(window, {
      musicReading: () => {
        const data = new Float32Array(4096)
        monitor?.getFloatTimeDomainData(data)
        return { songs, peak: Math.max(...data.map(Math.abs)) }
      },
    })
  })
  return errors
}

test('lobby loops, music-only switch, dynamic cue change, master mute and return to menu', async ({ page }) => {
  const errors = await observe(page)
  const loads: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.pathname.includes('/music/')) loads.push(u.pathname)
  })
  const read = () => page.evaluate(() => (window as any).musicReading())
  const peak = async () => (await read()).peak
  await page.goto('./')
  const badge = page.locator('.score-switch')
  await expect(badge).toBeVisible()
  if ((await badge.getAttribute('aria-pressed')) !== 'true') await badge.click()
  await expect(badge).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(peak).toBeGreaterThan(0.005)
  expect(loads).toEqual(['/soarfpv/music/apron.mp3'])
  await badge.click()
  await expect.poll(peak).toBeLessThan(0.0001)
  await badge.click()
  await expect.poll(peak).toBeGreaterThan(0.005)
  await page.click('[data-mode=trial]')
  await page.click('[data-do=go]')
  await expect(page.locator('.flight-info')).toBeVisible({ timeout: 50000 })
  await expect(page.locator('dialog')).toBeHidden()
  await expect.poll(async () => (await read()).songs.length).toBe(2)
  expect(loads).toEqual(['/soarfpv/music/apron.mp3', '/soarfpv/music/apex.mp3'])
  await expect.poll(peak).toBeGreaterThan(0.001)
  await page.keyboard.press('v')
  await expect.poll(peak).toBeLessThan(0.0001)
  await page.keyboard.press('v')
  await expect.poll(peak).toBeGreaterThan(0.001)
  await page.keyboard.press('p')
  await page.click('[data-do=leave]')
  await expect(badge).toHaveAttribute('aria-pressed', 'true')
  expect((await read()).songs).toHaveLength(3)
  expect(loads).toHaveLength(2)
  expect(errors).toEqual([])
})

test('camera presets, fisheye, flare, shutter and music settings survive a reload and live lens changes', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 210))
  })
  await page.goto('./')
  await page.click('.tools [data-do=options]')
  expect((await page.locator('dialog').innerText()).replace('简体中文', '')).not.toMatch(/[一-龥]/u)
  await page.click('[data-choice=sensor][data-val=analog]')
  for (const [key, value] of [
    ['fisheye', '92'],
    ['flare', '20'],
    ['exposure', '-0.3'],
    ['shutter', '76'],
    ['musicVolume', '12'],
  ]) {
    await page.locator('[data-range=' + key + ']').fill(value)
  }
  await page.click('dialog [data-do=apply]')
  await page.reload()
  await page.click('.tools [data-do=options]')
  await expect(page.locator('[data-choice=sensor][data-val=analog]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-range=fisheye]')).toHaveValue('92')
  await expect(page.locator('[data-range=exposure]')).toHaveValue('-0.3')
  await expect(page.locator('[data-range=musicVolume]')).toHaveValue('12')
  await page.click('dialog [data-do=apply]')
  await page.click('[data-do=go]')
  await expect(page.locator('.flight-info')).toBeVisible({ timeout: 50000 })
  await expect(page.locator('dialog')).toBeHidden()
  await page.keyboard.press('p')
  await page.click('dialog [data-do=options]')
  await page.click('[data-choice=sensor][data-val=clean]')
  await page.fill('[data-range=fisheye]', '0')
  await page.click('dialog [data-do=apply]')
  await expect(page.locator('dialog')).toBeHidden()
  await page.keyboard.press('c')
  await expect(page.locator('#cam')).toHaveText('Chase')
  expect(errors).toEqual([])
})

test('preview each cue and restore automatic scoring after a muted reload', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const loads: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path.includes('/music/')) loads.push(path.split('/').pop()!)
  })
  await page.goto('./')
  await page.evaluate(() => localStorage.setItem('soar.fpv.prefs', JSON.stringify({ music: false })))
  await page.reload()
  const badge = page.locator('.score-switch')
  await page.click('.tools [data-do=options]')
  await page.selectOption('#soundtrack', 'vector')
  expect(loads).toEqual([])
  await page
    .locator('label.toggle')
    .filter({ has: page.locator('[data-toggle=music]') })
    .click()
  await expect(badge).toContainText('Vector Shift')
  await page.selectOption('#soundtrack', 'thermals')
  await expect(badge).toContainText('Thermals')
  await page.selectOption('#soundtrack', 'auto')
  await expect(badge).toContainText('Apron Lights')
  expect(loads).toEqual(['vector.mp3', 'thermals.mp3', 'apron.mp3'])
  await page.click('dialog [data-do=apply]')
  await page.keyboard.press('v')
  await expect(badge).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('v')
  await expect(badge).toHaveAttribute('aria-pressed', 'true')
  expect(errors).toEqual([])
})
