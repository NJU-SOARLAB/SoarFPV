import { test, expect, type Page } from '@playwright/test'
async function setup(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 120))
  })
  await page.addInitScript(() => {
    localStorage.setItem('soar.fpv.prefs', JSON.stringify({ place: 'hangar', frame: 'whoop3', quality: 'medium' }))
  })
  await page.goto('./')
  await expect(page.locator('.landing')).toBeVisible()
  return errors
}
const proof = async (page: Page, name: string) => {
  if (process.env.RADIO_PROOFS) await page.screenshot({ path: process.env.RADIO_PROOFS + '/' + name + '.png' })
}
test('assign ARM and modes to AUX axes on a radio with zero buttons and fly after reload', async ({ page }) => {
  await page.addInitScript(() => {
    const pad = { index: 0, id: 'OpenTX USB', axes: [0, 1, 0, 0, -1, -1], buttons: [], connected: true }
    Object.assign(window, { pad })
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
  })
  const move = async (i: number, v: number) =>
    page.evaluate(
      ([i, v]) => {
        ;(window as any).pad.axes[i] = v
      },
      [i, v],
    )
  const errors = await setup(page)
  await page.click('.tools [data-do=controls]')
  await page.click('[data-val=gamepad]')
  await page
    .locator('label.toggle')
    .filter({ has: page.locator('[data-toggle=spring]') })
    .click()
  await expect(page.locator('[data-range=dead],[data-range=expo]')).toHaveCount(0)
  await page.click('.control-tabs [data-panel=switches]')
  for (const [key, i] of [
    ['arm', 4],
    ['assist', 5],
  ] as const) {
    await page.click('[data-learn=' + key + ']')
    await move(i, 1)
    await expect(page.locator('[data-btn=' + key + ']')).toHaveValue('a' + i + '+')
    await expect(page.locator('[data-operation=' + key + ']')).toHaveValue('latch')
  }
  await page.selectOption('[data-operation=assist]', 'three')
  await expect(page.locator('dialog')).not.toContainText(/[一-龥]/u)
  await proof(page, 'switches')
  await page.click('[data-pad=save]')
  await page.reload()
  const settings = await page.evaluate(() => JSON.parse(localStorage.getItem('soar.fpv.pad.OpenTX USB|6|0')!))
  expect(settings.dead).toBe(0)
  expect(settings.expo).toBe(0)
  await move(4, 1)
  await move(5, 1)
  await expect(page.locator('.device-btn')).not.toContainText('Keyboard')
  await page.click('[data-do=go]')
  const status = page.locator('.flight-info [data-armed]')
  const mode = page.locator('[data-flight-mode]')
  await expect(status).toBeVisible({ timeout: 50000 })
  await expect(mode).toHaveAttribute('data-flight-mode', 'acro')
  await expect(status).toHaveAttribute('data-armed', 'false')
  await expect(status).toContainText('A4')
  await move(5, 0)
  await expect(mode).toHaveAttribute('data-flight-mode', 'horizon')
  await move(5, -1)
  await expect(mode).toHaveAttribute('data-flight-mode', 'angle')
  await move(4, -1)
  await page.waitForTimeout(130)
  await move(4, 1)
  await expect(page.locator('#startup')).toContainText(/armed/i)
  await page.keyboard.press('p')
  await expect(page.locator('dialog')).toBeVisible()
  await move(4, -1)
  await page.waitForTimeout(140)
  await page.keyboard.press('p')
  await expect(status).toHaveAttribute('data-armed', 'false')
  await move(4, 1)
  await expect(page.locator('#startup')).toContainText(/armed/i)
  await move(1, -0.4)
  await expect(page.locator('#startup')).toBeHidden()
  await move(1, 0)
  await move(5, 1)
  await expect(mode).toHaveAttribute('data-flight-mode', 'acro')
  await proof(page, 'radio-fpv')
  await move(4, -1)
  await expect(status).toHaveAttribute('data-armed', 'false')
  expect(errors).toEqual([])
})
test('remap keyboard ARM, tune Actual Rates with live graph, switch and disarm in flight', async ({ page }) => {
  const errors = await setup(page)
  await page.click('.tools [data-do=controls]')
  await expect(page.locator('[data-key-action=arm] kbd')).toHaveText('E')
  await page.click('[data-key-action=arm]')
  await page.keyboard.press('z')
  await expect(page.locator('[data-key-action=arm] kbd')).toHaveText('Z')
  await expect(page.locator('dialog')).not.toContainText(/[一-龥]/u)
  await proof(page, 'keys')
  await page.click('[data-panel=tune]')
  await page.click('[data-style=freestyle]')
  await page.fill('[data-numeric=max]', '940')
  await page.locator('[data-numeric=max]').blur()
  await expect(page.locator('[data-rate=max]')).toHaveValue('940')
  await page.click('[data-tuning=copy]')
  await page.click('[data-tune-axis=pitch]')
  await expect(page.locator('[data-rate=max]')).toHaveValue('940')
  await expect(page.locator('.scope polyline')).toHaveCount(3)
  await expect(page.locator('dialog')).not.toContainText(/[一-龥]/u)
  await proof(page, 'actual')
  await page.click('[data-layer=radio]')
  await page.fill('[data-numeric=stickExpo]', '22')
  await page.click('[data-pad=save]')
  await page.reload()
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('soar.fpv.tune.whoop3')!))
  expect(stored.pitch.stickExpo).toBe(22)
  expect(stored.roll.max).toBe(940)
  await page.click('[data-do=go]')
  const status = page.locator('.flight-info [data-armed]')
  await expect(status).toContainText('Z', { timeout: 50000 })
  await expect(page.locator('dialog')).toBeHidden()
  await page.keyboard.press('e')
  await expect(page.locator('#startup')).toContainText(/power off/i)
  await page.keyboard.press('z')
  await expect(page.locator('#startup')).toContainText(/armed/i)
  await page.keyboard.down('w')
  try {
    await expect(page.locator('[data-armed]')).toHaveAttribute('data-airborne', 'true')
    await expect(page.locator('#startup')).toBeHidden()
  } finally {
    await page.keyboard.up('w')
  }
  for (const [key, flight] of [
    ['m', 'acro'],
    ['2', 'horizon'],
    ['3', 'acro'],
    ['1', 'angle'],
  ]) {
    await page.keyboard.press(key)
    await expect(page.locator('[data-flight-mode]')).toHaveAttribute('data-flight-mode', flight)
  }
  await page.keyboard.press('k')
  await expect(status).toHaveAttribute('data-armed', 'false')
  expect(errors).toEqual([])
})
