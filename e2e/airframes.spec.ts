import { test, expect, type Page } from '@playwright/test'
import { frameById } from '../src/sim/fleet'

async function setup(page: Page, frame: string, opts: object = {}) {
  const bad: string[] = []
  page.on('pageerror', (error) => bad.push(error.message))
  page.on('console', (m) => {
    if (m.type() === 'error') bad.push(m.text().slice(0, 180))
  })
  await page.addInitScript(
    ({ frame, opts }) => {
      if (!localStorage.getItem('soar.fpv.prefs'))
        localStorage.setItem(
          'soar.fpv.prefs',
          JSON.stringify({
            frame,
            place: 'field',
            camera: 'fpv',
            quality: 'medium',
            muted: true,
            air: true,
            ...opts,
          }),
        )
    },
    { frame, opts },
  )
  await page.goto('./')
  await expect(page.locator('.landing')).toBeVisible()
  return bad
}
const shot = async (p: Page, id: string) => {
  if (process.env.RADIO_PROOFS) await p.screenshot({ path: process.env.RADIO_PROOFS + '/' + id + '.png' })
}
async function fly(page: Page) {
  await page.click('[data-do=go]')
  await expect(page.locator('.flight-info [data-flight-mode]')).toBeVisible({ timeout: 55000 })
  await expect(page.locator('dialog')).toBeHidden()
}

test('five heli pitch points can be edited, drawn, saved and opened from the flying instrument', async ({
  page,
}) => {
  const bad = await setup(page, 'rift580', { camera: 'chase' })
  await page.click('.tools [data-do=options]')
  await page.click('dialog [data-do=pitchCurve]')
  await expect(page.locator('.scope circle')).toHaveCount(6)
  await expect(page.locator('dialog')).not.toContainText(/[一-龥]/u)
  const field = (i: number) => page.locator('input[type=number][data-knot="' + i + '"]')
  await expect(field(2)).toHaveValue('0')
  await page.click('[data-pitch-style=normal]')
  await expect(field(2)).toHaveValue('5')
  await page.click('[data-pitch-style=threeD]')
  await field(1).fill('-7.5')
  await field(1).blur()
  await expect(page.locator('#pi-1')).toHaveValue('-7.5')
  const circle = page.locator('.scope svg circle').nth(3)
  const loc = await circle.boundingBox()
  if (!loc) throw Error('Missing control handle')
  await page.mouse.move(loc.x + loc.width / 2, loc.y + loc.height / 2)
  await page.mouse.down()
  await page.mouse.move(loc.x + loc.width / 2, loc.y - 13)
  await page.mouse.up()
  const dragged = Number(await field(3).inputValue())
  expect(dragged).toBeGreaterThan(6.25)
  await shot(page, 'pitch-editor')
  await page.click('[data-pad=save]')
  await page.reload()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('soar.fpv.tune.rift580')!).collective)).toEqual([
    -12.5,
    -7.5,
    0,
    dragged,
    12.5,
  ])
  await fly(page)
  await page.keyboard.press('3')
  const read = page.locator('#mechanics [data-do=pitchCurve]')
  await expect(read).toContainText('Curve')
  await shot(page, 'heli-flight')
  await read.click()
  await expect(field(1)).toHaveValue('-7.5')
  expect(bad).toEqual([])
})
test('ZMO begins in hover, rejects transitions on the pad and tilts both ways using T and the HUD', async ({
  page,
}) => {
  const bad = await setup(page, 'zmo', { mode: 'school', air: false, camera: 'chase' })
  await fly(page)
  const transition = page.locator('#mechanics [data-do=transition]')
  await expect(transition).toContainText('VTOL')
  const gap = 12 - frameById('zmo')!.clearance
  await expect(page.locator('.training-range b').first()).toHaveText(gap.toFixed(1) + ' m')
  await page.keyboard.press('t')
  await expect(transition).toHaveAttribute('aria-pressed', 'false')
  const title = await page.locator('.training-card').boundingBox()
  const tip = await page.locator('body > #toast').boundingBox()
  if (!tip || !title) throw Error('Missing interlock or training status')
  expect(tip.y).toBeGreaterThan(title.y + title.height)
  await page.keyboard.press('e')
  await expect(page.locator('#startup')).toContainText(/armed/i)
  await page.keyboard.down('w')
  try {
    await expect
      .poll(async () => Number((await page.locator('.training-range b').first().innerText()).split(' ')[0]))
      .toBeLessThan(5)
  } finally {
    await page.keyboard.up('w')
  }
  await page.keyboard.press('t')
  await expect(transition).toHaveAttribute('data-motion', 'true')
  await shot(page, 'zmo-transition')
  await expect(transition).toContainText('Cruise')
  await expect(transition).toContainText('90°')
  await transition.click()
  await expect(transition).toContainText('To hover')
  await expect(transition).toContainText('VTOL')
  await expect(transition).toHaveAttribute('aria-pressed', 'false')
  await shot(page, 'zmo-hover')
  expect(bad).toEqual([])
})
for (const frame of ['aura3s', 'omninxt']) {
  test(frame + ' pilot can cycle camera stations in flight', async ({ page }) => {
    const bad = await setup(page, frame, { place: frame === 'omninxt' ? 'hangar' : 'docks' })
    await fly(page)
    const sensor = page.locator('#mechanics [data-do=sensor]')
    if (frame === 'aura3s') {
      await expect(sensor).toContainText('1×')
      await page.keyboard.press(']')
      await expect(sensor).toContainText('-1°')
      await page.keyboard.press('z')
      await expect(sensor).toContainText('3×')
      await page.keyboard.press('[')
      await expect(sensor).toContainText('-6°')
      await shot(page, 'gimbal-zoom')
    } else {
      for (const text of [
        'Virtual front',
        'Front right',
        'Rear right',
        'Rear left',
        'Front left',
        'Virtual front',
      ]) {
        await expect(sensor).toContainText(text)
        if (text === 'Front right') await shot(page, 'fisheye-array')
        await sensor.click()
      }
    }
    await page.keyboard.press('c')
    await expect(page.locator('#cam')).toHaveText('Chase')
    await page.waitForTimeout(410)
    await shot(page, frame + '-chase')
    expect(bad).toEqual([])
  })
}

test('touch ZMO training leaves room for the transition switch, range card, cold start and brake', async ({
  browser,
}) => {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true })
  try {
    const bad = await setup(page, 'zmo', { mode: 'school', air: false, camera: 'chase', quality: 'low' })
    await fly(page)
    const start = page.locator('#startup [data-do=start]')
    const transition = page.locator('#mechanics [data-do=transition]')
    await expect(page.locator('#virtual')).toBeVisible()
    await expect(start).toHaveText('Quick start')
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [568, 320],
      [640, 360],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height })
      const overlaps = await page.evaluate(() => {
        const selectors = [
          '.training-card',
          '#mechanics',
          '#startup',
          '[data-hold=brake]',
          '[data-stick=left]',
          '[data-stick=right]',
        ]
        const boxes = selectors.map((q) => document.querySelector(q)!.getBoundingClientRect())
        const failures: string[] = []
        boxes.forEach((a, i) => {
          if (!a.width || !a.height || a.left < 0 || a.top < 0 || a.bottom > innerHeight || a.right > innerWidth)
            failures.push(selectors[i])
          for (let j = 0; j < i; j++) {
            const b = boxes[j]
            if (a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom)
              failures.push(selectors[i] + ' overlaps ' + selectors[j])
          }
        })
        return failures
      })
      expect(overlaps, width + ' × ' + height).toEqual([])
    }
    await shot(page, 'zmo-touch')
    await transition.tap()
    await expect(page.locator('body > #toast')).toContainText('2.1 m')
    await expect(transition).toHaveAttribute('aria-pressed', 'false')
    await start.tap()
    await expect(page.locator('#startup')).toContainText(/armed/i)
    expect(bad).toEqual([])
  } finally {
    await page.close()
  }
})
