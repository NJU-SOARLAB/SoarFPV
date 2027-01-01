import { test, expect, type Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'

// Use IWER as a development-only sensor and compositor. Tests run the
// production build against real WebGPU; no XR emulator is shipped.
async function setup(page: Page, bridge: boolean, lang: 'en' | 'zh' = 'en') {
  const bad: string[] = []
  page.on('pageerror', (e) => bad.push(e.message))
  page.on('console', (m) => {
    if (
      m.type() === 'error' ||
      /validation error|invalid shader|invalid texture|is invalid|WebGPU warning/i.test(m.text())
    )
      bad.push(m.text().slice(0, 260))
  })
  const iwer = await readFile('node_modules/iwer/build/iwer.min.js', 'utf8')
  await page.addInitScript({
    content:
      iwer +
      `
 window.device = new IWER.XRDevice(IWER.metaQuest3,{stereoEnabled:true,ipd:.064,fovy:92*Math.PI/180})
 // IWER separates controller presence from Gamepad.connected. Connect
 // both XR-standard pads explicitly before the initial session sample.
 device.controllers.left.connected=true
 device.controllers.right.connected=true
 device.installRuntime({forceInstall:true})
 if (${bridge}) Object.defineProperty(window,'XRGPUBinding',{configurable:true,value:undefined})
 const request=navigator.xr.requestSession.bind(navigator.xr)
 navigator.xr.requestSession=async(...args)=>{return window.activeSession=await request(...args)}
 localStorage.setItem("soar.fpv.prefs",JSON.stringify({mode:'free',place:'hangar',frame:'whoop3',camera:'fpv',quality:'medium',muted:true,wind:0,air:false,assist:true,fps:true}))
 localStorage.setItem("soar.fpv.language",'${lang}')
 window.stereoFrames=0
 window.warpFrames=0
 const fence=GPUQueue.prototype.onSubmittedWorkDone
 GPUQueue.prototype.onSubmittedWorkDone=function(){
   const done=fence.call(this)
   if (window.lagFrames>0){window.lagFrames--;return done.then(()=>new Promise(resolve=>setTimeout(resolve,130)))}
   return done
 }
 const submit=GPUQueue.prototype.submit
 GPUQueue.prototype.submit=function(list){
   if (list[0]?.label==="SoarFPV XR resolve") window.stereoFrames++
   if (list[0]?.label==="SoarFPV XR reproject") window.warpFrames++
   return submit.call(this,list)
 }
 `,
  })
  await page.goto('./')
  await expect(page.locator('.vr-entry')).toBeVisible()
  return bad
}
async function proof(page: Page, label: string) {
  if (process.env.RADIO_PROOFS) await page.screenshot({ path: process.env.RADIO_PROOFS + '/' + label + '.png' })
}
async function frames(page: Page, n = 3) {
  const start = await page.evaluate(() => (window as any).stereoFrames)
  await page.waitForFunction((target) => (window as any).stereoFrames >= target, start + n, { timeout: 22000 })
}
// Force backpressure on the rendering queue for several callbacks. The
// compositor still needs two distinct complete views when a draw is late.
async function checkStereo(page: Page, name: string, forceLate = false) {
  const layer = page.locator('[data-webxr_runtime] canvas').first()
  await expect(layer).toBeVisible()
  if (forceLate) {
    const warps = await page.evaluate(() => {
      const w = window as any
      w.lagFrames = 5
      return w.warpFrames
    })
    await page.waitForFunction((n) => (window as any).warpFrames > n, warps, { timeout: 15000 })
  }
  const image = await page.screenshot()
  const stats = await page.evaluate(
    async (url) => {
      const canvas = document.createElement('canvas'),
        g = canvas.getContext('2d')!
      const image = new Image()
      image.src = url
      await image.decode()
      canvas.width = image.width
      canvas.height = image.height
      g.drawImage(image, 0, 0)
      const { width: w, height: h } = canvas
      const bytes = g.getImageData(0, 0, w, h).data
      let sum = 0,
        squared = 0,
        n = 0,
        diff = 0
      for (let y = 20; y < h - 20; y += 3)
        for (let x = 16; x < w / 2 - 16; x += 3) {
          const a = bytes[(y * w + x) * 4 + 1],
            b = bytes[(y * w + x + w / 2) * 4 + 1]
          sum += a + b
          squared += a * a + b * b
          diff += Math.abs(a - b)
          n++
        }
      return { contrast: Math.sqrt(squared / (n * 2) - (sum / (n * 2)) ** 2), disparity: diff / n }
    },
    'data:image/png;base64,' + image.toString('base64'),
  )
  expect(stats.contrast).toBeGreaterThan(16)
  expect(stats.disparity).toBeGreaterThan(0.2)
  expect(stats.disparity).toBeLessThan(42)
  if (process.env.RADIO_PROOFS) await writeFile(process.env.RADIO_PROOFS + '/' + name + '.png', image)
}

async function enter(page: Page, bridge: boolean, hands: boolean) {
  await page.click('.vr-entry')
  await expect(page.locator('dialog[data-kind=headset]')).toBeVisible({ timeout: 55000 })
  await page.click('[data-choice=xr-source][data-val=' + (hands ? 'hands' : 'pilot') + ']')
  await page.click('[data-choice=xr-travel][data-val=seated]')
  await page.click('[data-choice=xr-horizon][data-val=rigid]')
  await proof(page, hands ? 'xr-hands' : 'xr-pilot')
  await page.click('[data-do=immerse]')
  await expect(page.locator('#view')).toHaveAttribute('data-xr', bridge ? 'XRWebGLLayer' : 'XRGPUBinding')
  await expect(page.locator('#view')).toHaveAttribute('data-xr-input', hands ? 'hands' : 'pilot')
  await frames(page, 8)
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'false')
}
const setStick = (p: Page, y: number) =>
  p.evaluate((y) => (window as any).device.controllers.left.updateAxes('thumbstick', 0, y), y)
const press = async (page: Page, hand: string, b: string) => {
  const change = (v: number) =>
    page.evaluate(({ hand, b, v }) => (window as any).device.controllers[hand].updateButtonValue(b, v), {
      hand,
      b,
      v,
    })
  await change(1)
  await frames(page, 3)
  await change(0)
  await frames(page, 3)
}
test('WebXR presents two native WebGPU views and preserves keyboard controls, pause and re-entry', async ({
  page,
}) => {
  const bad = await setup(page, false)
  await enter(page, false, false)
  await page.keyboard.press('e')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'true')
  await page.keyboard.down('w')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-airborne', 'true')
  await page.keyboard.up('w')
  await frames(page)
  await checkStereo(page, 'xr-native')
  await press(page, 'right', 'a-button')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'true')
  await page.keyboard.press('p')
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'true')
  await frames(page)
  await checkStereo(page, 'xr-native-menu', true)
  await page.keyboard.press('p')
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'false')
  await page.evaluate(() => (window as any).activeSession.end())
  await expect(page.locator('dialog[data-kind=pause]')).toBeVisible()
  await expect(page.locator('#view')).not.toHaveAttribute('data-xr', /.+/)
  await expect(page.locator('#xr-report')).toContainText('Reprojections')
  await expect(page.locator('#xr-report')).toContainText('XRGPUBinding')
  await page.click('dialog [data-do=vr]')
  await page.click('[data-do=immerse]')
  await frames(page)
  await page.evaluate(() => (window as any).activeSession.end())
  await page.click('dialog [data-do=resume]')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-airborne', 'true')
  await page.keyboard.press('k')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'false')
  expect(bad).toEqual([])
})
test('WebXR compositor bridge flies on the XR sticks, cycles modes and pauses on tracking loss', async ({
  page,
}) => {
  const bad = await setup(page, true, 'zh')
  await enter(page, true, true)
  const armed = page.locator('[data-armed]')
  await press(page, 'right', 'a-button')
  await expect(armed).toHaveAttribute('data-armed', 'false')
  await setStick(page, 1)
  await frames(page)
  await press(page, 'right', 'a-button')
  await expect(armed).toHaveAttribute('data-armed', 'true')
  await setStick(page, -0.55)
  await expect(armed).toHaveAttribute('data-airborne', 'true')
  await setStick(page, 0)
  await checkStereo(page, 'xr-bridge', true)
  await press(page, 'right', 'b-button')
  await expect(page.locator('[data-flight-mode]')).toHaveAttribute('data-flight-mode', 'acro')
  await press(page, 'right', 'b-button')
  await expect(page.locator('[data-flight-mode]')).toHaveAttribute('data-flight-mode', 'angle')
  await press(page, 'left', 'thumbstick')
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'true')
  await frames(page)
  await checkStereo(page, 'xr-bridge-menu')
  await press(page, 'left', 'thumbstick')
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'false')
  const connect = (yes: boolean) =>
    page.evaluate((yes) => {
      ;(window as any).device.controllers.left.connected = yes
    }, yes)
  await connect(false)
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'true')
  await page.keyboard.press('p')
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'true')
  await connect(true)
  await frames(page)
  await page.keyboard.press('p')
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'false')
  // Return to the pad first. Motors-off in an airborne quad really does
  // drop it, and can legitimately open the hard-landing screen.
  await page.keyboard.press('r')
  await expect(armed).toHaveAttribute('data-airborne', 'false')
  await setStick(page, 1)
  await frames(page)
  await press(page, 'right', 'a-button')
  await expect(armed).toHaveAttribute('data-armed', 'true')
  await press(page, 'right', 'a-button')
  await expect(armed).toHaveAttribute('data-armed', 'false')
  await press(page, 'left', 'thumbstick')
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'true')
  // Look at Exit VR, then confirm with the trigger.
  await page.evaluate(() => {
    const d = (window as any).device
    d.quaternion.set(Math.sin(-0.066 / 2), 0, 0, Math.cos(-0.066 / 2))
  })
  await frames(page, 5)
  await page.evaluate(() => (window as any).device.controllers.right.updateButtonValue('trigger', 1))
  await expect(page.locator('dialog[data-kind=pause]')).toBeVisible()
  expect(bad).toEqual([])
})

test('radio latch keeps authority on the XR animation clock and disarms across a menu', async ({ page }) => {
  await page.addInitScript(() => {
    const radio = { id: 'HID TX', index: 1, axes: [0, 1, 0, 0, 0], buttons: [], connected: true }
    Object.assign(window, { radio })
    Object.defineProperty(navigator, 'getGamepads', { value: () => [null, radio] })
  })
  const bad = await setup(page, true)
  const toggle = async (arm: boolean) =>
    page.evaluate((armed) => {
      ;(window as any).radio.axes[4] = armed ? 1 : 0
    }, arm)
  await page.click('.tools [data-do=controls]')
  await page.click('[data-val=gamepad]')
  await page.click('.arm-entry')
  await page.click('[data-arm-map=off]')
  await toggle(true)
  await page.click('[data-arm-map=on]')
  await expect(page.locator('[data-arm-source]')).toContainText('A4')
  await page.click('[data-pad=save]')
  await enter(page, true, false)
  const state = page.locator('[data-armed]')
  await expect(state).toHaveAttribute('data-armed', 'false')
  await press(page, 'right', 'a-button')
  await expect(state).toHaveAttribute('data-armed', 'false')
  await toggle(false)
  await frames(page)
  await toggle(true)
  await expect(state).toHaveAttribute('data-armed', 'true')
  await page.keyboard.press('p')
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'true')
  await toggle(false)
  await frames(page)
  await page.keyboard.press('p')
  await expect(state).toHaveAttribute('data-armed', 'false')
  await toggle(true)
  await expect(state).toHaveAttribute('data-armed', 'true')
  await page.evaluate(() => {
    ;(window as any).radio.connected = false
  })
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'true')
  await page.evaluate(() => (window as any).activeSession.end())
  await expect(page.locator('dialog[data-kind=pause]')).toBeVisible()
  expect(bad).toEqual([])
})

test('a rejected headset request returns to the preserved aircraft on the monitor', async ({ page }) => {
  const bad = await setup(page, false)
  await page.click('.vr-entry')
  await expect(page.locator('dialog[data-kind=headset]')).toBeVisible({ timeout: 55000 })
  await page.evaluate(() => {
    navigator.xr!.requestSession = async () => {
      throw new DOMException('Denied by fixture', 'NotAllowedError')
    }
  })
  await page.click('[data-do=immerse]')
  await expect(page.locator('dialog #toast')).toContainText('Allow access')
  await page.click('dialog [data-do=close]')
  await page.click('dialog [data-do=resume]')
  await page.keyboard.press('e')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'true')
  expect(bad).toEqual([])
})
