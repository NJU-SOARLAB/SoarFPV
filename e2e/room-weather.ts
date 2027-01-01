import { expect, type Page } from '@playwright/test'

const profile = (p: Page) => p.evaluate(() => JSON.parse(localStorage.getItem('soar.fpv.prefs')!))
const proof = async (p: Page, name: string) => {
  if (process.env.ROOM_PROOFS) await p.screenshot({ path: process.env.ROOM_PROOFS + '/' + name + '.png' })
}
export async function flyRoomWeather(host: Page, guest: Page, direct: boolean) {
  const errors: string[] = []
  const volumes = new Set<Page>()
  const kind = direct ? 'rtc' : 'socket'
  const pages = [host, guest]
  for (const p of pages) {
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (/validation error|invalid shader|invalid texture|WebGPU warning/i.test(m.text()))
        errors.push(m.text().slice(0, 190))
    })
    p.on('response', (r) => {
      if (r.url().endsWith('/sky/cumulus.gz') && r.ok()) volumes.add(p)
    })
    await p.addInitScript((isHost) => {
      localStorage.setItem('soar.fpv.language', isHost ? 'zh' : 'en')
      localStorage.setItem(
        'soar.fpv.prefs',
        JSON.stringify({
          place: isHost ? 'meadow' : 'field',
          frame: 'spark5',
          quality: 'medium',
          mode: 'free',
          airflow: isHost,
          wind: isHost ? 1.6 : 3.2,
          windDirection: 179,
          muted: true,
          roomWeather: undefined,
        }),
      )
    }, p === host)
    await p.goto('./')
    await p.click('nav [data-do=online]')
    await p.fill('#alias', p === host ? '风向标' : 'Pilot B')
  }
  const launch = host.locator('.host-form [data-room-wind=create]')
  await host.click('[data-choice=online][data-val=' + (direct ? 'battle' : 'race') + ']')
  await launch.click()
  await expect(host.locator('.wx')).toHaveAttribute('data-scope', 'create')
  await expect(host.locator('[data-wx=site],[data-wx=soar]')).toHaveCount(0)
  await host.click('[data-forecast=cumulus]')
  await host.click('[data-force="2"]')
  await host.fill('[data-range=windDirection]', '270')
  await host.click('[data-wx=apply]')
  await expect(launch).toContainText('2.5 m/s')
  await expect(launch).toHaveAttribute('data-bearing', '270')
  expect(await profile(host)).toMatchObject({
    wind: 1.6,
    windDirection: 179,
    roomWeather: { wind: 2.5, windDirection: 270, thermals: 3.6 },
  })
  await proof(host, kind + '-create')
  await host.click('[data-do=create]')
  const code = await host.locator('.room-top h2').innerText({ timeout: 45000 })
  await expect(host.locator('.waiting [data-room-wind=host]')).toBeEnabled({ timeout: 90000 })
  await host.click('[data-room-wind=host]')
  await host.click('[data-forecast=ridge]')
  await guest.fill('#code', code)
  await guest.click('[data-do=join]')
  const read = guest.locator('.waiting [data-room-wind=guest]')
  await expect(read).toBeEnabled({ timeout: 90000 })
  await expect(read).toHaveAttribute('data-wind', '2.5')
  await expect(read).toHaveAttribute('data-bearing', '270')
  await expect(host.locator('[data-forecast=ridge]')).toHaveAttribute('aria-pressed', 'true')
  await read.click()
  await expect(guest.locator('.wx')).toHaveAttribute('data-scope', 'guest')
  await expect(guest.locator('[data-range=wind]')).toBeDisabled()
  await expect(guest.locator('[data-forecast=calm]')).toBeDisabled()
  await expect(guest.locator('[data-wx=apply],[data-wx=soar],[data-wx=site]')).toHaveCount(0)
  await expect(guest.locator('[data-range=slice]')).toBeEnabled()
  await guest.locator('[data-wx=section]').press('ArrowUp')
  await guest.click('[data-ahead="60"]')
  await guest.click('label:has([data-toggle=airflow])')
  await expect.poll(() => volumes.size).toBe(2)
  await host.click('[data-wx=apply]')
  await expect(guest.locator('[data-range=wind]')).toHaveValue('6.7')
  await expect(guest.locator('[data-forecast=ridge]')).toHaveAttribute('aria-pressed', 'true')
  await expect(guest.locator('[data-ahead="60"]')).toHaveAttribute('aria-pressed', 'true')
  await proof(guest, kind + '-guest')
  await guest.click('[data-wx=local]')
  expect(await profile(guest)).toMatchObject({ wind: 3.2, windDirection: 179, airflow: true, place: 'field' })
  expect((await profile(guest)).roomWeather).toBeUndefined()
  await expect(read).toHaveAttribute('data-wind', '6.7')
  await host.click('[data-room-wind=host]')
  await host.click('[data-forecast=blue]')
  await host.keyboard.press('Escape')
  await expect(host.locator('.waiting [data-room-wind=host]')).toHaveAttribute('data-wind', '6.7')
  await host.click('[data-room-wind=host]')
  await host.click('[data-forecast=cumulus]')
  await host.click('[data-wx=apply]')
  await expect(read).toContainText('Cumulus')
  await proof(host, kind + '-lobby')
  await read.click()
  await host.click('[data-do=match]')
  for (const p of pages) {
    await expect(p.locator('dialog')).toBeHidden()
    await expect(p.locator('#signal')).toContainText(/\d/)
  }
  for (const p of pages) {
    await expect(p.locator('#signal')).toHaveText('')
    await expect(p.locator('#stats .net-weather')).toHaveAttribute('data-wind', '1')
    await expect(p.locator('[data-do=airflow]')).toHaveAttribute('data-room-force', '1')
  }
  await proof(guest, kind + '-flight')
  await guest.keyboard.press('y')
  await expect(guest.locator('.net-weather')).toHaveCount(0)
  await expect(host.locator('.net-weather')).toHaveCount(1)
  await guest.keyboard.press('y')
  await host.keyboard.press('p')
  await guest.keyboard.press('p')
  await host.click('[data-room-wind=host]')
  await guest.click('[data-room-wind=guest]')
  await host.click('[data-forecast=calm]')
  await host.click('[data-force="3"]')
  await host.fill('[data-range=windDirection]', '270')
  await host.click('.wx summary')
  await host.fill('[data-range=shear]', '0')
  await host.fill('[data-range=terrainLift]', '0')
  await proof(host, kind + '-host')
  await host.click('[data-wx=apply]')
  await expect(guest.locator('[data-range=windDirection]')).toHaveValue('270')
  await expect(guest.locator('[data-range=wind]')).toHaveValue('4.4')
  await expect(guest.locator('[data-range=wind]')).toBeDisabled()
  await guest.click('[data-wx=local]')
  for (const p of pages) {
    await expect(p.locator('dialog [data-room-wind]')).toHaveAttribute('data-wind', '4.4')
    await p.click('[data-do=resume]')
    await expect(p.locator('#stats .net-weather')).toHaveAttribute('data-local-speed', '4.40')
    await expect(p.locator('#stats .net-weather')).toContainText('270°')
    await expect(p.locator('[data-do=airflow]')).toHaveAttribute('data-room-force', '3')
  }
  await proof(host, kind + '-live')
  await host.keyboard.press('p')
  await host.click('dialog [data-do=leave]')
  if (direct) await expect(guest.locator('.multiplayer')).toBeVisible()
  else {
    await expect(guest.locator('.waiting [data-room-wind=host]')).toHaveAttribute('data-wind', '4.4')
    await guest.click('[data-room-wind=host]')
    await expect(guest.locator('[data-range=wind]')).toBeEnabled()
    await guest.click('[data-forecast=calm]')
    await guest.click('[data-wx=apply]')
    await expect(guest.locator('.waiting [data-room-wind=host]')).toHaveAttribute('data-wind', '0')
    await guest.click('[data-do=leave]')
  }
  expect((await profile(guest)).wind).toEqual(3.2)
  expect(errors).toEqual([])
}
