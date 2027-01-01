import { test, expect } from '@playwright/test'

// Logical USB transmitter with four primary axes, two AUX switches and
// no buttons. No keyboard or on-screen flight command after takeoff.
test('a two-position transmitter switch drives both ZMO conversions with a linear throttle', async ({ page }) => {
  test.setTimeout(120000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 240))
  })
  await page.addInitScript(() => {
    const radio = { id: 'Six-axis USB', index: 0, axes: [0, 1, 0, 0, -1, -1], buttons: [], connected: true }
    Object.assign(window, { radio })
    Object.defineProperty(navigator, 'getGamepads', { value: () => [radio] })
    if (!localStorage.getItem('soar.fpv.prefs'))
      localStorage.setItem(
        'soar.fpv.prefs',
        JSON.stringify({
          place: 'field',
          mode: 'school',
          frame: 'zmo',
          camera: 'chase',
          quality: 'medium',
          muted: true,
          air: false,
          assist: true,
        }),
      )
  })
  const setAxis = (axis: number, value: number) =>
    page.evaluate(
      ([axis, value]) => {
        ;(window as unknown as { radio: { axes: number[] } }).radio.axes[axis] = value
      },
      [axis, value],
    )
  await page.goto('./')
  await page.click('.tools [data-do=controls]')
  await page.click('[data-val=gamepad]')
  await page.click('label.toggle:has(input[data-toggle=spring])')
  await expect(page.locator('[data-range=dead],[data-range=expo]')).toHaveCount(0)
  await page.click('[data-panel=switches]')
  for (const [key, axis] of [
    ['arm', 4],
    ['transition', 5],
  ] as const) {
    await page.click('[data-learn=' + key + ']')
    await setAxis(axis, 1)
    await expect(page.locator('[data-btn=' + key + ']')).toHaveValue('a' + axis + '+')
    await expect(page.locator('[data-operation=' + key + ']')).toHaveValue('latch')
    await setAxis(axis, -1)
  }
  await page.click('[data-pad=save]')
  await page.reload()
  const settings = await page.evaluate(() => JSON.parse(localStorage.getItem('soar.fpv.pad.Six-axis USB|6|0')!))
  expect([settings.dead, settings.expo, settings.spring]).toEqual([0, 0, false])
  await page.click('[data-do=go]')
  const transition = page.locator('#mechanics [data-do=transition]')
  await expect(transition).toContainText('A5', { timeout: 55000 })
  await expect(page.locator('dialog')).toBeHidden()
  await setAxis(4, 1)
  await expect(page.locator('#startup')).toContainText(/armed/i)
  await setAxis(1, -0.5)
  await expect
    .poll(async () => Number((await page.locator('.training-range b').first().innerText()).split(' ')[0]))
    .toBeLessThan(4.5)
  await setAxis(1, 0)
  await setAxis(5, 1)
  await expect(transition).toHaveAttribute('aria-pressed', 'true')
  await expect(transition).toContainText('90°', { timeout: 18000 })
  await setAxis(5, -1)
  await expect(transition).toHaveAttribute('aria-pressed', 'false')
  await expect(transition).toContainText('VTOL')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-airborne', 'true')
  expect(errors).toEqual([])
})
