import { test, expect, type Page } from '@playwright/test'
import { derivativeSpecs } from '../src/sim/bench-solver'

async function openBench(page: Page, frame: string, language = 'en') {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(
    ({ frame, language }) => {
      localStorage.setItem('soar.fpv.language', language)
      localStorage.setItem(
        'soar.fpv.prefs',
        JSON.stringify({ frame, place: 'meadow', camera: 'fpv', mode: 'free', muted: true }),
      )
    },
    { frame, language },
  )
  await page.goto('./')
  await page.click('.lab-nav')
  await page.click('[data-tab=aero]')
  await expect(page.locator('[data-study=polar]')).toHaveAttribute('aria-pressed', 'true')
  return errors
}
const field = (p: Page, key: string) => p.locator(`[data-field="${key}"] input[type=number]`)
const reading = (p: Page, key: string) => p.locator(`[data-signal="${key}"] b`)
async function edit(p: Page, key: string, value: string) {
  const input = field(p, key)
  await input.fill(value)
  await input.blur()
}
async function checkSize(p: Page) {
  const overflow = await p.locator('.lab').evaluate((lab) => {
    const nodes = [
      lab,
      ...lab.querySelectorAll<HTMLElement>(
        '.lab-work,.lab-main,.lab-panel,.lab-stats,.lab-stat,.lab-toolbar,.lab-transport,.lab-wing-bar,dialog[open],button[data-derivative]',
      ),
    ]
    return nodes
      .filter((n) => n.clientWidth > 0 && n.scrollWidth - n.clientWidth > 2)
      .map((n) => n.dataset.derivative ?? n.className)
  })
  expect(overflow).toEqual([])
  await expect(p.locator('.lab')).not.toContainText(/NaN|Infinity|undefined/)
  await expect(p.locator('.lab-plot [data-trace]')).toHaveCount(2)
}

test('wing bench compares 27 derivatives, local slopes, paired loads and accelerations', async ({ page }) => {
  const errors = await openBench(page, 'trainer')
  await page.click('[data-study=derivatives]')
  const value = reading(page, 'deltaPitch')
  const initial = Number(await value.innerText())
  expect(initial).toBeLessThan(0)
  await edit(page, 'speed', '7')
  await expect.poll(async () => Number(await value.innerText())).toBeCloseTo(initial / 2, 2)
  await edit(page, 'elevation', '3200')
  await expect
    .poll(async () => Number(await value.innerText()))
    .toBeCloseTo(initial * 0.5 * Math.exp(-3200 / 9000), 2)
  await page.click('[data-plot="3"]')
  await expect(page.locator('[data-trace=angularAccel]')).toHaveCount(1)
  await page.click('[data-plot="2"]')
  await expect(page.locator('[data-trace=localSlope]')).toHaveCount(1)
  for (const key of Object.keys(derivativeSpecs)) {
    await page.click('[data-act=coefficient]')
    await expect(page.locator('dialog[open] [data-derivative]')).toHaveCount(27)
    await page.click(`dialog[open] [data-derivative="${key}"]`)
    await expect(page.locator('[data-act=coefficient]')).toBeVisible()
    await expect(page.locator('[data-design]')).toHaveText(/-?\d+\.\d{4}/)
    await expect(page.locator('[data-basis]')).not.toBeEmpty()
    await expect(field(page, 'speed')).toHaveValue('7')
    if (key === 'Clda') await expect(field(page, 'aileron')).toBeHidden()
    if (key === 'CYbeta') await expect(field(page, 'slip')).toBeHidden()
    if (key === 'Cmdf') await expect(page.locator('[data-pick=flaps]').first()).toBeHidden()
  }
  await page.click('[data-act=help]')
  await expect(page.locator('dialog[open]')).toContainText('rad/s')
  await page.keyboard.press('Escape')
  await page.click('[data-study=polar]')
  await expect(page.locator('[data-signal=cl]')).toBeVisible()
  await expect(page.locator('.lab-state')).toHaveText('Stock')
  await expect(page.locator('.lab')).not.toContainText(/[一-龥]/u)
  expect(errors).toEqual([])
})

test('wing bench glide optima, no-trim gap and trim transfer follow tuned airframe', async ({ page }) => {
  const errors = await openBench(page, 'cirrus')
  await page.click('[data-study=glide]')
  await expect(page.locator('[data-no-trim]')).not.toHaveCount(0)
  await expect(page.locator('[data-optimum]')).toHaveCount(2)
  await page.click('[data-act=minSink]')
  const min = Number(await field(page, 'speed').inputValue())
  const sink = Number(await reading(page, 'sink').innerText())
  await expect(page.locator('[data-act=zoom]')).toHaveAttribute('aria-pressed', 'true')
  await page.click('[data-act=bestGlide]')
  const speed = Number(await field(page, 'speed').inputValue())
  expect(speed).toBeGreaterThan(min)
  expect(Number(await reading(page, 'sink').innerText())).toBeGreaterThanOrEqual(sink)
  expect(Number(await reading(page, 'glideRatio').innerText())).toBeGreaterThan(15)
  const alpha = Number(await reading(page, 'trimAlpha').innerText())
  const elevator = Number(await reading(page, 'trimElevator').innerText())
  await page.click('[data-act=trim]')
  await expect(field(page, 'incidence')).toHaveValue(String(alpha))
  await expect(field(page, 'elevator')).toHaveValue(String(elevator))
  await expect(field(page, 'speed')).toHaveValue(String(speed))
  await expect(reading(page, 'deltaPitch')).toHaveText('0.000')
  await page.click('[data-study=glide]')
  await edit(page, 'speed', '2')
  await expect(page.locator('[data-invalid-trim]')).toContainText('No trim')
  await expect(reading(page, 'glideRatio')).toHaveText('—')
  await expect(page.locator('.lab-state')).toHaveText('Stock')
  await page.click('[data-act=bestGlide]')
  await edit(page, 'mass', '1740')
  await expect(page.locator('.lab-state')).toHaveText('Unsaved')
  await expect(page.locator('.lab-plot [stroke-dasharray="5 5"]')).not.toHaveCount(0)
  await page.click('[data-act=compare]')
  await expect(page.locator('.lab-plot [stroke-dasharray="5 5"]')).toHaveCount(0)
  await page.click('[data-act=undo]')
  await expect(page.locator('.lab-state')).toHaveText('Stock')
  expect(errors).toEqual([])
})

test('wing bench exposes jet fuel and gear, with readable Chinese labels across phone and tablet widths', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors = await openBench(page, 'turbine', 'zh')
  await page.click('[data-study=derivatives]')
  await page.click('[data-act=coefficient]')
  await expect(page.locator('dialog[open]')).toContainText('横向与航向')
  await checkSize(page)
  await page.click('[data-derivative=CYbeta]')
  await expect(page.locator('.lab-transport label')).toContainText('侧滑角')
  await edit(page, 'energy', '30')
  const first = await page.locator('[data-weight]').textContent()
  await edit(page, 'energy', '80')
  await expect(page.locator('[data-weight]')).not.toHaveText(first!)
  await page.click('[data-study=glide]')
  await page.click('[data-act=bestGlide]')
  const glide = Number(await reading(page, 'glideRatio').innerText())
  await page.click('[data-pick=gear][data-option="1"]')
  await page.click('[data-act=bestGlide]')
  expect(Number(await reading(page, 'glideRatio').innerText())).toBeLessThan(glide)
  for (const [width, height] of [
    [360, 780],
    [390, 844],
    [844, 390],
    [768, 1024],
    [920, 640],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height })
    await page.click('[data-study=derivatives]')
    await checkSize(page)
    await page.click('[data-study=glide]')
    await checkSize(page)
  }
  expect(errors).toEqual([])
})

test('wing bench stores damping through a solo test flight and restores exact stock values', async ({ page }) => {
  const errors = await openBench(page, 'cirrus')
  await page.click('[data-study=derivatives]')
  const damping = field(page, 'Cmq')
  const initial = await damping.inputValue()
  const originalRoll = await field(page, 'Clp').inputValue()
  expect(Number(initial)).toBeLessThan(0)
  for (const k of ['Cmq', 'Clp', 'Cnr', 'Clbeta', 'Cnbeta', 'Cnda']) await expect(field(page, k)).toBeVisible()
  await edit(page, 'Clp', '-0.6')
  await expect(page.locator('[data-act=coefficient]')).toContainText('Roll damping')
  await page.click('[data-restore=Clp]')
  await expect(field(page, 'Clp')).toHaveValue(originalRoll)
  await expect(page.locator('.lab-state')).toHaveText('Stock')
  await edit(page, 'Cmq', '-12')
  await expect(page.locator('[data-act=coefficient]')).toContainText('Pitch damping')
  await expect(page.locator('.lab-state')).toHaveText('Unsaved')
  await expect(page.locator('[data-design]')).toHaveText('-12.0000')
  await expect(page.locator('[data-signal=localSlope] em')).toHaveClass(/is-different/)
  await page.click('[data-act=fly]')
  await expect(page.locator('#dynamics')).toHaveCount(0)
  await expect(page.locator('[data-armed]')).toBeVisible({ timeout: 55000 })
  await page.keyboard.press('p')
  await page.click('dialog [data-do=dynamics]')
  await page.click('[data-tab=aero]')
  await page.click('[data-study=derivatives]')
  await expect(damping).toHaveValue('-12')
  await page.click('[data-restore=Cmq]')
  await expect(damping).toHaveValue(initial)
  await page.click('[data-act=save]')
  await expect(page.locator('.lab-state')).toHaveText('Stock')
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog[data-kind=pause]')).toBeVisible()
  expect(errors).toEqual([])
})
