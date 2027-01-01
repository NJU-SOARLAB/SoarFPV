import { test, expect, type Page } from '@playwright/test'
import { fleet } from '../src/sim/fleet'

async function setup(page: Page, frame = 'spark5') {
  const bad: string[] = []
  page.on('pageerror', (error) => bad.push(error.message))
  page.on('console', (m) => {
    if (m.type() === 'error') bad.push(m.text().slice(0, 190))
  })
  await page.addInitScript((frame) => {
    if (!localStorage.getItem('soar.fpv.prefs'))
      localStorage.setItem(
        'soar.fpv.prefs',
        JSON.stringify({
          frame,
          place: 'field',
          mode: 'free',
          air: false,
          camera: 'fpv',
          quality: 'medium',
          muted: true,
        }),
      )
  }, frame)
  await page.goto('./')
  await expect(page.locator('.landing')).toBeVisible()
  return bad
}
async function proof(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => {}))
  if (process.env.RADIO_PROOFS) await page.screenshot({ path: process.env.RADIO_PROOFS + '/' + name + '.png' })
}
const open = async (page: Page) => {
  await page.click('.lab-nav')
  await expect(page.locator('#dynamics .lab')).toBeVisible()
}
const pick = async (page: Page, id: string) => {
  await page.click('.lab-model-name')
  await page.click('[data-aircraft="' + id + '"]')
}
test('lab keeps personal parameters separate across the entire fleet and opens from the hangar', async ({
  page,
}) => {
  const bad = await setup(page)
  await proof(page, 'new-home')
  await open(page)
  await expect(page.locator('.lab')).not.toContainText(/[一-龥]/u)
  const thrust = page.locator('[data-field=thrust] [type=number]')
  await thrust.fill('51')
  await thrust.blur()
  await expect(page.locator('.lab-state')).toHaveText('Unsaved')
  await proof(page, 'new-lab')
  await page.click('[data-act=save]')
  await expect(page.locator('.lab-state')).toHaveText('Saved')
  await page.click('[data-act=transient]')
  await page.click('[data-act=play]')
  await page.waitForTimeout(210)
  await page.click('[data-act=play]')
  await page.click('[data-tab=aero]')
  await page.click('[data-tab=rates]')
  await expect(page.locator('.lab-stat')).toHaveCount(4)
  await pick(page, 'rift580')
  await page.click('[data-tab=pitch]')
  await expect(page.locator('[data-field^=knot]')).toHaveCount(5)
  await proof(page, 'new-collective')
  await pick(page, 'turbine')
  await page.click('[data-tab=power]')
  await page.click('[data-act=transient]')
  await expect(page.locator('[data-signal=fuelFlow]')).toBeVisible()
  await proof(page, 'new-turbine')
  for (const f of fleet) {
    await pick(page, f.id)
    await page.click('[data-tab=power]')
    await expect(page.locator('.lab-model-name')).toContainText(f.name)
    await expect(page.locator('.lab')).not.toContainText(/NaN|Infinity|undefined/)
    await expect(page.locator('.lab-stat')).toHaveCount(4)
    await expect(thrust).toHaveValue(String(f.id === 'spark5' ? 51 : f.thrust))
  }
  await page.keyboard.press('Escape')
  await expect(page.locator('.lab')).toHaveCount(0)
  await expect(page.locator('.tune-flag')).toBeVisible()
  await page.click('nav [data-do=fleet]')
  await page.click('[data-plane=atlas7]')
  await page.click('.hangar-lab')
  await expect(page.locator('.lab-model-name')).toContainText('ATLAS 7')
  await page.click('.lab [data-act=back]')
  await expect(page.locator('.hangar')).toBeVisible()
  expect(bad).toEqual([])
})
test('test fly loads a saved physical profile, pause reopens the lab and Escape restores the sortie', async ({
  page,
}) => {
  const bad = await setup(page, 'rift580')
  await open(page)
  await page.locator('[data-field=mass] [type=number]').fill('3600')
  await page.click('[data-act=fly]')
  await expect(page.locator('.lab')).toHaveCount(0)
  const armed = page.locator('[data-armed]')
  await expect(armed).toBeVisible({ timeout: 55000 })
  await page.keyboard.press('e')
  await expect(armed).toHaveAttribute('data-armed', 'true')
  await page.keyboard.press('p')
  await page.click('dialog [data-do=dynamics]')
  await expect(page.locator('[data-field=mass] [type=number]')).toHaveValue('3600')
  await page.click('[data-act=reset]')
  await page.click('[data-act=restore]')
  await page.keyboard.press('Escape')
  await expect(page.locator('.lab-dialog[open]')).toBeVisible()
  await page.click('[data-act=accept]')
  await expect(page.locator('dialog[data-kind=pause]')).toBeVisible()
  await page.keyboard.press('p')
  await expect(armed).toHaveAttribute('data-armed', 'true')
  expect(bad).toEqual([])
})
test('dynamics workbench is reachable without horizontal overflow on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const bad = await setup(page, 'rift580')
  await open(page)
  await page.click('[data-tab=pitch]')
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [360, 780],
    [768, 1024],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(90)
    const overflow = await page.locator('.lab').evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(overflow).toBeLessThan(2)
    await expect(page.locator('[data-act=fly]')).toBeVisible()
    if (width === 390 || width === 844) await proof(page, 'new-handheld-' + width)
  }
  expect(bad).toEqual([])
})
