import { expect, test, type Page } from '@playwright/test'

async function open(page: Page, locale = 'en') {
  await page.addInitScript((lang) => {
    localStorage.setItem('soar.fpv.language', lang)
    if (!localStorage.getItem('soar.fpv.prefs'))
      localStorage.setItem(
        'soar.fpv.prefs',
        JSON.stringify({
          place: 'field',
          frame: 'trainer',
          quality: 'high',
          muted: true,
          mode: 'free',
          camera: 'chase',
        }),
      )
  }, locale)
  await page.goto('./')
  await page.click('.wx-nav')
  await expect(page.locator('select[data-wx=site]')).toHaveValue('field')
}
async function select(page: Page, id: string) {
  await page.selectOption('select[data-wx=site]', id)
  await expect(page.locator('select[data-wx=site]')).toHaveValue(id)
  await expect(page.locator('[data-wx=loading][hidden]')).toBeAttached()
  await expect(page.locator('[data-wx=location]')).not.toBeEmpty()
}
const profile = (p: Page) => p.evaluate(() => JSON.parse(localStorage.getItem('soar.fpv.prefs')!))
const hasPaint = async (page: Page, id: string) => {
  const colors = await page.locator('canvas[data-wx=' + id + ']').evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    let lift = 0,
      sink = 0
    for (let i = 0; i < data.data.length; i += 4) {
      const r = data.data[i],
        b = data.data[i + 2]
      if (r - b > 42) lift++
      if (b - r > 42) sink++
    }
    return { lift, sink }
  })
  expect(colors.lift).toBeGreaterThan(25)
  expect(colors.sink).toBeGreaterThan(25)
}

test('wind map samples the flight solver, Beaufort buttons preserve direction and the draft is cancellable', async ({
  page,
}) => {
  await open(page)
  await select(page, 'meadow')
  await page.click('[data-forecast=cumulus]')
  await expect(page.locator('[data-metric=thermal]')).toHaveText('+3.6')
  await expect(page.locator('[data-value=slice]')).toHaveText('160 m')
  await hasPaint(page, 'map')
  await hasPaint(page, 'section')
  await page.click('[data-wx=locate]')
  await expect(page.locator('[data-wx=location]')).toContainText('46 m N')
  await page.click('[data-forecast=cumulus]')
  await expect(page.locator('[data-metric=thermal]')).toHaveText('+3.6')
  await page.click('[data-ahead="180"]')
  await expect(page.locator('[data-metric=thermal]')).not.toHaveText('+3.6')
  await page.click('[data-ahead="0"]')
  await expect(page.locator('[data-metric=thermal]')).toHaveText('+3.6')
  await page.locator('[data-wx=map]').press('ArrowLeft')
  await expect(page.locator('[data-wx=location]')).toContainText('20 m W')
  await page.locator('[data-wx=section]').press('ArrowUp')
  await expect(page.locator('[data-range=slice]')).toHaveValue('180')
  await page.click('[data-forecast=calm]')
  await page.fill('[data-range=windDirection]', '270')
  for (const [n, speed] of [0, 1, 2.5, 4.4, 6.7, 9.4, 12.3].entries()) {
    await page.click('[data-force="' + n + '"]')
    await expect(page.locator('[data-range=wind]')).toHaveValue(String(speed))
    await expect(page.locator('[data-value=windDirection]')).toHaveText('270° W')
  }
  await page.click('[data-force="4"]')
  await page.click('[data-gust="2"]')
  await page.click('.wx summary')
  await page.fill('[data-range=shear]', '75')
  await page.fill('[data-range=thermals]', '3.1')
  await page.fill('[data-range=mixingHeight]', '900')
  await page.fill('[data-range=cloudBase]', '1100')
  await expect(page.locator('[data-wx=sky]')).toContainText('Blue')
  await page.fill('[data-range=cloudBase]', '575')
  await expect(page.locator('[data-wx=sky]')).toContainText('575 m')
  await page.locator('.wx label:has(input[data-toggle=vario])').click()
  await page.click('[data-wx=apply]')
  await expect(page.locator('dialog')).toBeHidden()
  expect(await profile(page)).toMatchObject({
    place: 'meadow',
    wind: 6.7,
    windDirection: 270,
    shear: 75,
    turbulence: 0.8,
    thermals: 3.1,
    cloudBase: 575,
    mixingHeight: 900,
    vario: false,
  })
  await page.reload()
  await page.click('.wx-nav')
  await expect(page.locator('select[data-wx=site]')).toHaveValue('meadow')
  await page.click('[data-forecast=calm]')
  await select(page, 'sierra')
  await page.keyboard.press('Escape')
  expect(await profile(page)).toMatchObject({ wind: 6.7, place: 'meadow', cloudBase: 575 })
})

test('the soaring shortcut flies the motor-off sailplane, works a thermal, mutes the overlay and changes weather without resetting the sortie', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || /validation error|shader error/i.test(m.text())) errors.push(m.text().slice(0, 200))
  })
  await open(page, 'zh')
  await page.click('[data-forecast=cumulus]')
  await page.click('[data-wx=soar]')
  await expect(page.locator('.preflight')).toContainText('CIRRUS 26')
  await expect(page.locator('.preflight')).toContainText('子午线飞行营地')
  expect(await profile(page)).toMatchObject({
    frame: 'cirrus',
    place: 'meadow',
    air: true,
    wind: 1,
    airflow: true,
    thermals: 3.6,
  })
  const atlas = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/sky/cumulus.gz') && r.ok())
  await page.click('[data-do=go]')
  await atlas
  const flow = page.locator('button[data-do=airflow]')
  await expect(flow).toBeVisible({ timeout: 55000 })
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-airborne', 'true')
  await expect(flow).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('y')
  await expect(flow).toHaveAttribute('aria-pressed', 'false')
  await flow.click()
  await expect(flow).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('e')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'false')
  await expect(page.locator('#startup')).toBeHidden()
  await expect(page.locator('#hud')).toHaveAttribute('aria-description', /TE \+[1-9]/, { timeout: 30000 })
  await page.keyboard.press('p')
  await page.click('dialog [data-do=weather]')
  await expect(page.locator('[data-wx=location]')).not.toBeEmpty()
  expect(Number(await page.inputValue('[data-range=slice]'))).toBeGreaterThan(160)
  const aircraft = await page.locator('[data-wx=location]').innerText()
  await page.locator('[data-wx=map]').press('Shift+ArrowRight')
  await expect(page.locator('[data-wx=location]')).not.toHaveText(aircraft)
  await page.click('[data-wx=locate]')
  await expect(page.locator('[data-wx=location]')).toHaveText(aircraft)
  await expect(page.locator('[data-wx=site]')).toHaveCount(0)
  await expect(page.locator('[data-wx=soar]')).toHaveCount(0)
  await page.click('[data-forecast=blue]')
  await page.click('[data-wx=apply]')
  await page.click('[data-do=resume]')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'false')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-airborne', 'true')
  expect(await profile(page)).toMatchObject({ thermals: 4.5, cloudBase: 1575 })
  await page.keyboard.press('p')
  await page.click('dialog [data-do=leave]')
  expect(errors).toEqual([])
})

test('a narrow bilingual weather panel keeps controls visible, handles a night site and remains sheltered indoors', async ({
  page,
}) => {
  await page.setViewportSize({ width: 370, height: 780 })
  await open(page)
  await select(page, 'meadow')
  await page.click('[data-forecast=ridge]')
  await expect(page.locator('[data-metric=ridge]')).toBeVisible()
  await expect(page.locator('[data-metric=gust]')).toBeVisible()
  await expect(page.locator('[data-wx=location]')).toContainText('951 m E')
  await select(page, 'metro')
  await expect(page.locator('[data-forecast=cumulus]')).toBeDisabled()
  await page.click('[data-forecast=wave]')
  await page.click('.wx summary')
  await expect(page.locator('[data-wx=apply]')).toBeInViewport()
  expect(await page.locator('dialog').evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1)
  await page.click('[data-wx=apply]')
  await page.click('[data-do=maps].location')
  await page.click('[data-map=hangar]')
  await page.click('[data-do=select]')
  await page.click('.tools [data-do=options]')
  await expect(page.locator('.settings')).toContainText(/indoors|indoor/i)
  await expect(page.locator('.settings [data-do=weather]')).toHaveCount(0)
})

test('practice links preview Meridian weather without overwriting aircraft or transmitter preferences', async ({
  page,
}) => {
  await page.goto('./#soaring')
  await expect(page.locator('[data-wx=site]')).toHaveValue('meadow')
  await expect(page.locator('[data-forecast=cumulus]')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(page.locator('.preflight .vehicle')).toContainText('VOLT 5')
  await page.goto('./#ridge')
  await expect(page.locator('[data-forecast=ridge]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-wx=location]')).toContainText('951 m E')
  await expect(page.locator('[data-metric=ridge]')).toHaveText(/^\+[4-7]/)
  await page.locator('[data-wx=section]').press('ArrowRight')
  await expect(page.locator('[data-wx=location]')).toContainText('971 m E')
  await page.locator('[data-wx=section]').press('Home')
  await expect(page.locator('[data-wx=location]')).toContainText('951 m E')
  await page.click('[data-wx=soar]')
  expect(await profile(page)).toMatchObject({
    frame: 'cirrus',
    place: 'meadow',
    windDirection: 90,
    wind: 6.7,
    thermals: 0,
  })
})
