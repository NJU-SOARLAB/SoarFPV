import { test, expect, type Page } from '@playwright/test'

async function radio(page: Page, frame = 'whoop3', air = false) {
  const bad: string[] = []
  page.on('pageerror', (e) => bad.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') bad.push(m.text().slice(0, 160))
  })
  await page.addInitScript(
    ({ frame, air }) => {
      if (!localStorage.getItem('soar.fpv.prefs'))
        localStorage.setItem(
          'soar.fpv.prefs',
          JSON.stringify({
            frame,
            place: frame === 'whoop3' ? 'hangar' : 'field',
            camera: 'fpv',
            quality: 'medium',
            muted: true,
            mode: 'free',
            assist: true,
            air,
          }),
        )
      const pad = {
        index: 0,
        id: 'Edge radio HID',
        axes: [0, 1, 0, 0, 0],
        buttons: [true, false].map((pressed) => ({ pressed, value: Number(pressed), touched: pressed })),
        connected: true,
      }
      Object.assign(window, { pad })
      Object.defineProperty(navigator, 'getGamepads', { value: () => (pad.connected ? [pad] : []) })
    },
    { frame, air },
  )
  await page.goto('./')
  await expect(page.locator('.landing')).toBeVisible()
  return bad
}
const fly = async (page: Page) => {
  await page.click('[data-do=go]')
  await expect(page.locator('.flight-info [data-armed]')).toBeVisible({ timeout: 55000 })
  await expect(page.locator('dialog')).toBeHidden()
}
const position = async (page: Page, on: boolean) =>
  page.evaluate((on) => {
    const pad = (window as any).pad
    pad.buttons[0].pressed = !on
    pad.buttons[1].pressed = on
  }, on)
const proof = async (page: Page, label: string) => {
  if (process.env.RADIO_PROOFS) await page.screenshot({ path: process.env.RADIO_PROOFS + '/' + label + '.png' })
}

test('physical two-button ARM has two identified ends, swaps, persists, and tracks the switch through a pause', async ({
  page,
}) => {
  const bad = await radio(page)
  await page.click('.tools [data-do=controls]')
  await page.click('[data-val=gamepad]')
  await page.click('.arm-entry')
  await page.click('[data-arm-map=off]')
  await position(page, true)
  await expect(page.locator('.arm-gates')).toHaveAttribute('data-level', 'on')
  await page.click('[data-arm-map=on]')
  await expect(page.locator('[data-operation=arm]')).toHaveValue('latch')
  await expect(page.locator('[data-btn=view]')).toHaveValue('-1')
  await expect(page.locator('[data-arm-source]')).toHaveText('B0/B1')
  await page.click('[data-arm-map=flip]')
  await expect(page.locator('.arm-gates')).toHaveAttribute('data-level', 'off')
  await expect(page.locator('[data-arm-source]')).toHaveText('B1/B0')
  await page.click('[data-arm-map=flip]')
  await position(page, false)
  await expect(page.locator('.arm-gates')).toHaveAttribute('data-level', 'off')
  await expect(page.locator('dialog')).not.toContainText(/[一-龥]/u)
  await proof(page, 'switch-ends')
  await page.click('[data-pad=save]')
  await page.reload()
  await position(page, true)
  await fly(page)
  const status = page.locator('[data-armed]')
  await expect(status).toHaveAttribute('data-armed', 'false')
  await expect(page.locator('[data-arm-position]')).toHaveText('ARM')
  await position(page, false)
  await expect(page.locator('[data-arm-position]')).toHaveText('DISARM')
  await page.keyboard.press('e')
  await expect(status).toHaveAttribute('data-armed', 'false')
  await position(page, true)
  await expect(page.locator('#startup')).toContainText(/armed/i, { timeout: 1450 })
  await expect(status).toHaveAttribute('data-armed', 'true')
  await page.keyboard.press('p')
  await expect(page.locator('dialog')).toBeVisible()
  await position(page, false)
  await page.waitForTimeout(180)
  await page.keyboard.press('p')
  await expect(status).toHaveAttribute('data-armed', 'false')
  await position(page, true)
  await expect(status).toHaveAttribute('data-armed', 'true')
  await position(page, false)
  await expect(status).toHaveAttribute('data-armed', 'false')
  expect(bad).toEqual([])
})

test('a single key starts immediately, cuts drive and restarts without another self-test', async ({ page }) => {
  const bad = await radio(page)
  await fly(page)
  await page.keyboard.press('5')
  await page.keyboard.press('e')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'false')
  await page.keyboard.press('0')
  await page.keyboard.press('e')
  const boot = page.locator('#startup')
  await expect(boot).toContainText(/armed/i, { timeout: 1400 })
  await page.keyboard.press('k')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'false')
  await page.keyboard.press('Enter')
  await expect(boot).toContainText(/armed/i, { timeout: 1400 })
  await page.keyboard.press('e')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'false')
  expect(bad).toEqual([])
})
test('helicopter FPV keeps the head spinning through motor hold and bailout', async ({ page }) => {
  const bad = await radio(page, 'rift580', true)
  await fly(page)
  await expect(page.locator('#cam')).toHaveText('FPV')
  await proof(page, 'rift-nose')
  await page.keyboard.press('k')
  const rotor = page.locator('[data-autorotation]')
  await expect(rotor).toContainText(/Autorotation.+[1-3]\d{3} rpm/)
  await expect(page.locator('#startup')).toBeHidden()
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'false')
  await proof(page, 'rift-hold')
  await page.keyboard.press('e')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'true')
  await expect(rotor).toHaveCount(0)
  await page.keyboard.press('c')
  await expect(page.locator('#cam')).not.toHaveText('FPV')
  await proof(page, 'rift-return')
  expect(bad).toEqual([])
})
