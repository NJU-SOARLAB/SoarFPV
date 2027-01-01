// Close views of the front-right motor as drawn by the game's WebGPU hangar.
// Set URL to each revision's dev server. Run this same script for both.
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { browserOptions } from './browser.mjs'

const root = process.env.OUTPUT ?? 'build/motors'
await mkdir(root, { recursive: true })
const browser = await chromium.launch(browserOptions())
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().toLowerCase().includes('validation error')) errors.push(m.text())
  })
  await page.exposeFunction('saveMotor', async (name, url) => {
    if (!/^[a-z0-9-]+$/.test(name) || !url.startsWith('data:image/webp;base64,')) throw Error('Invalid capture')
    await writeFile(join(root, name + '.webp'), Buffer.from(url.split(',')[1], 'base64'))
  })
  await page.goto(process.env.URL ?? 'http://127.0.0.1:8787/soarfpv/')
  const shots = await page.evaluate(async () => {
    const { Studio } = await import('./src/view/studio.ts')
    const { requestGpu } = await import('./src/view/gpu.ts')
    const { frameById, motorArms } = await import('./src/sim/fleet.ts')
    const canvas = document.createElement('canvas')
    const device = await requestGpu()
    const studio = new Studio(canvas, device)
    await studio.prepare()
    studio.renderer.setPixelRatio(1)
    studio.renderer.setSize(1280, 900, false)
    studio.renderer.setClearColor(0x344453, 1)
    const { cam } = studio
    cam.near = 0.00075
    cam.aspect = canvas.width / canvas.height
    // Centre offsets and distances in mm. The short working distance
    // keeps the lens between the duct wall and the guarded rotor.
    let count = 0
    for (const [id, offset, distance, pitch, fov] of [
      ['spark5', -9, 89, 0.14, 32],
      ['whoop3', -9, 36.1, 0.2, 53],
      ['atlas7', -9, 107, 0.21, 31],
      ['aura3s', -7, 84, 0.24, 32],
      ['omninxt', 10, 43, -0.17, 50],
      ['spark5', -9, 78, 0.89, 32],
    ]) {
      const f = frameById(id)
      const { x, z } = motorArms(f)
      const y = (f.hubY ?? 0.016) + offset * 0.001
      const yaw = 0.94
      await studio.select(f)
      const model = studio.model
      // Park all props at the same phase, independent of rated RPM.
      const rad = (f.maxRPM * Math.PI) / 30
      const advance = Math.PI / 2 + yaw - 0.67 - 0.034 * 0.006 * rad
      model.move(1, advance / rad)
      cam.position.set(
        x + Math.sin(yaw) * Math.cos(pitch) * distance * 0.001,
        y + Math.sin(pitch) * distance * 0.001,
        -z - Math.cos(yaw) * Math.cos(pitch) * distance * 0.001,
      )
      cam.lookAt(x, y, -z)
      cam.fov = fov
      cam.updateProjectionMatrix()
      studio.renderer.render(studio.scene, cam)
      await window.saveMotor(pitch > 0.8 ? 'crown' : id, canvas.toDataURL('image/webp', 0.96))
      count++
    }
    await device.queue.onSubmittedWorkDone()
    studio.dispose()
    return count
  })
  if (errors.length) throw Error(errors.join('\n'))
  console.log(shots, 'motor views captured')
} finally {
  await browser.close()
}
