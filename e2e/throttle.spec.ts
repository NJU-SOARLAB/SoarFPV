import { expect, test, type Page } from '@playwright/test'

// Non-centering, eight-axis transmitter. Throttle and collective use
// unsigned travel. The other three primary controls have a neutral zero.
const id = 'T16IZ (Vendor: 1008 Product: 000b)'
const idle = [0, 0, -0.97, 0, -1, -1, 1, 0]
async function setup(page: Page) {
  await page.addInitScript(
    ({ id, idle }) => {
      const radio = { id, index: 0, axes: idle, buttons: [], connected: true }
      Object.assign(window, { radio })
      Object.defineProperty(navigator, 'getGamepads', { value: () => [radio] })
      localStorage.setItem(
        'soar.fpv.prefs',
        JSON.stringify({
          frame: 'whoop3',
          place: 'hangar',
          camera: 'fpv',
          quality: 'medium',
          muted: true,
          mode: 'free',
          air: false,
        }),
      )
    },
    { id, idle },
  )
  await page.goto('./')
  await page.click('.tools [data-do=controls]')
  await page.click('[data-val=gamepad]')
}

async function move(page: Page, raw: number[]) {
  await page.evaluate((values) => {
    ;(window as unknown as { radio: { axes: number[] } }).radio.axes = values
  }, raw)
}

async function meter(page: Page, key: string, pct: number) {
  const row = page.locator('.axis-row').filter({ has: page.locator('select[data-axis=' + key + ']') })
  await expect(row.locator('output')).toHaveText(pct + '%')
  const gauge = row.locator('meter')
  await expect(gauge).toHaveAttribute('aria-valuetext', pct + '%')
  const fill = await gauge.evaluate((m: HTMLMeterElement) => (m.value - m.min) / (m.max - m.min))
  expect(fill).toBeCloseTo(key === 'throttle' ? pct / 100 : (pct + 100) / 200, 5)
}

test('T16IZ shows the actual throttle fraction at capture, sweep, inversion and reload', async ({ page }) => {
  await setup(page)
  await meter(page, 'throttle', 50)
  await page.click('label.toggle:has(input[data-toggle=spring])')
  for (const [name, axis] of [
    ['throttle', '2'],
    ['yaw', '3'],
    ['pitch', '1'],
    ['roll', '0'],
  ]) {
    await page.selectOption('select[data-axis=' + name + ']', axis)
  }
  await page.uncheck('input[data-axis=throttle]')
  await page.check('input[data-axis=pitch]')
  await page.click('[data-pad=center]')
  await meter(page, 'throttle', 0)
  await page.click('[data-pad=save]')
  await expect(page.locator('[data-pad=finish]')).toBeVisible()
  await move(page, [0.98, 0.92, 0.83, 0.97, -1, -1, 1, 0])
  await meter(page, 'throttle', 100)
  await move(page, [-0.94, -0.92, -0.97, -0.93, -1, -1, 1, 0])
  await meter(page, 'throttle', 0)
  await meter(page, 'roll', -100)
  for (const [value, pct] of [
    [-0.52, 25],
    [-0.07, 50],
    [0.38, 75],
    [0.83, 100],
    [-0.97, 0],
  ]) {
    await move(page, idle.with(2, value))
    await meter(page, 'throttle', pct)
  }
  for (const key of ['yaw', 'pitch', 'roll']) await meter(page, key, 0)
  await page.click('[data-pad=finish]')
  await meter(page, 'throttle', 0)
  await page.check('input[data-axis=throttle]')
  await meter(page, 'throttle', 100)
  await page.uncheck('input[data-axis=throttle]')
  await meter(page, 'throttle', 0)
  await page.click('[data-pad=save]')
  await expect(page.locator('dialog')).toBeHidden()
  await page.reload()
  await page.click('.tools [data-do=controls]')
  await meter(page, 'throttle', 0)
  await move(page, idle.with(2, -0.07))
  await meter(page, 'throttle', 50)
  await move(page, idle.with(2, 0.83))
  await meter(page, 'throttle', 100)
})

test('going from an eight-axis guided sweep to ARM preserves throttle and the idle interlock', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await setup(page)
  await page.click('label.toggle:has(input[data-toggle=spring])')
  await page.click('[data-pad=identify]')
  for (const [axis, end, prompt] of [
    [2, 0.83, 'Raise throttle'],
    [3, 0.97, 'Move yaw'],
    [1, -0.92, 'Pull pitch'],
    [0, 0.98, 'Move roll'],
  ] as const) {
    await expect(page.locator('.learning h3')).toContainText(prompt)
    await move(page, idle.with(axis, end))
    await expect(page.locator('.learning h3')).toContainText('Return the sticks')
    await move(page, idle)
  }
  await meter(page, 'throttle', 0)
  // Opening the switch editor early must not discard the guided assignments.
  await page.click('[data-panel=switches].secondary')
  await expect(page.locator('[data-pad=finish]')).toBeVisible()
  await expect(page.locator('select[data-axis=throttle]')).toHaveValue('2')
  await move(page, [-0.94, 0.92, -0.97, -0.93, -1, -1, 1, 0])
  await meter(page, 'roll', -100)
  await move(page, idle)
  await meter(page, 'roll', 0)
  await page.click('[data-panel=switches].secondary')
  await page.click('[data-arm-map=off]')
  await move(page, idle.with(4, 1))
  await expect(page.locator('.arm-gates')).toHaveAttribute('data-level', 'on')
  await page.click('[data-arm-map=on]')
  await move(page, idle)
  await expect(page.locator('.arm-gates')).toHaveAttribute('data-level', 'off')
  await page.click('[data-pad=save]')
  await expect(page.locator('dialog')).toBeHidden()
  await page.reload()
  const saved = await page.evaluate((id) => JSON.parse(localStorage.getItem('soar.fpv.pad.' + id + '|8|0')!), id)
  expect(saved.channels.throttle).toMatchObject({ axis: 2, low: -0.97, high: 0.83, reverse: false })
  expect(saved.channels.pitch).toMatchObject({ axis: 1, reverse: true })
  expect(saved.aux.arm.axis).toBe(4)
  await page.click('[data-do=go]')
  const arm = page.locator('[data-armed]')
  const lever = page.locator('[data-arm-position]')
  await expect(arm).toBeVisible({ timeout: 50000 })
  await expect(lever).toHaveText('DISARM')
  await move(page, idle.with(2, -0.07).with(4, 1))
  await expect(lever).toHaveText('ARM')
  await expect(arm).toHaveAttribute('data-armed', 'false')
  await move(page, idle)
  await expect(lever).toHaveText('DISARM')
  await move(page, idle.with(4, 1))
  await expect(arm).toHaveAttribute('data-armed', 'true')
  await move(page, idle.with(2, 0.38).with(4, 1))
  await expect(arm).toHaveAttribute('data-airborne', 'true')
  await move(page, idle)
  await expect(arm).toHaveAttribute('data-armed', 'false')
  expect(errors).toEqual([])
})

test('a previous ARM axis can become throttle without accepting overlapping controls', async ({ page }) => {
  await setup(page)
  await page.click('label.toggle:has(input[data-toggle=spring])')
  await page.click('.arm-entry')
  await page.click('[data-arm-map=off]')
  await move(page, idle.with(4, 1))
  await page.click('[data-arm-map=on]')
  await move(page, idle)
  await page.click('[data-pad=save]')
  await expect(page.locator('dialog')).toBeHidden()
  await page.reload()
  await page.click('.tools [data-do=controls]')
  await page.selectOption('select[data-axis=throttle]', '4')
  await page.uncheck('input[data-axis=throttle]')
  await move(page, idle.with(2, 0))
  await page.click('[data-pad=center]')
  await meter(page, 'throttle', 0)
  await move(page, [1, 0, 1, 1, 1, -1, 1, 0])
  await meter(page, 'throttle', 100)
  await move(page, [-1, 0, -1, -1, -1, -1, 1, 0])
  await meter(page, 'roll', -100)
  await move(page, idle.with(2, 0))
  await page.click('[data-panel=switches].secondary')
  await expect(page.locator('[data-arm-map=off]')).toBeVisible()
  await page.click('[data-pad=save]')
  await expect(page.locator('dialog')).toBeVisible()
  const saved = () => page.evaluate((id) => JSON.parse(localStorage.getItem('soar.fpv.pad.' + id + '|8|0')!), id)
  expect((await saved()).channels.throttle.axis).toBe(1)
  await page.click('[data-arm-map=off]')
  await move(page, idle.with(2, 0).with(1, 1))
  await page.click('[data-arm-map=on]')
  await page.click('[data-pad=save]')
  await expect(page.locator('dialog')).toBeHidden()
  const profile = await saved()
  expect(profile.channels.throttle.axis).toBe(4)
  expect(profile.aux.arm.axis).toBe(1)
})
