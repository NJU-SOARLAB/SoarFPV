import { test, expect } from '@playwright/test'
import { flyRoomWeather } from './room-weather'

test('WebSocket pilots share the forecast, edit in flight and hand over authority', async ({ browser }) => {
  test.setTimeout(180000)
  const a = await browser.newPage({ viewport: { width: 1320, height: 858 } })
  const b = await browser.newPage({ viewport: { width: 1230, height: 875 } })
  try {
    await flyRoomWeather(a, b, false)
  } finally {
    await a.close()
    await b.close()
  }
})

test('a phone host can edit weather from settings, cancel, reload and choose a sheltered site', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('./#online')
  await expect(page.locator('.multiplayer')).toBeVisible()
  await page.click('.tools [data-do=options]')
  await page.click('.settings [data-room-wind=create]')
  await page.click('[data-forecast=wave]')
  await page.keyboard.press('Escape')
  await expect(page.locator('.settings [data-room-wind=create]')).toHaveAttribute('data-wind', '0')
  await page.click('.settings [data-room-wind=create]')
  await page.click('[data-forecast=blue]')
  await page.click('[data-wx=apply]')
  await expect(page.locator('.settings [data-room-wind=create]')).toHaveAttribute('data-wind', '2.5')
  await page.click('[data-do=apply]')
  await page.reload()
  await expect(page.locator('[data-room-wind=create]')).toContainText('Blue thermals')
  expect(await page.locator('.host-form').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2)
  await page.click('.host-form [data-do=maps]')
  await page.click('[data-map=hangar]')
  await page.click('[data-do=select]')
  await expect(page.locator('[data-room-wind=indoor]')).toContainText('Indoor')
  await expect(page.locator('.host-form [data-do=weather]')).toHaveCount(0)
})
