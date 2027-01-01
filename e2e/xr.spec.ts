import { test, expect, type Page } from '@playwright/test'
import { readPerformance } from './report'
import { readFile, writeFile } from 'node:fs/promises'

// Use IWER as a development-only sensor and compositor. Tests run the
// production build against real WebGPU; no XR emulator is shipped.
async function setup(
  page: Page,
  bridge: boolean,
  lang: 'en' | 'zh' = 'en',
  place: 'hangar' | 'field' | 'canyon' = 'hangar',
) {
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
 localStorage.setItem("soar.fpv.prefs",JSON.stringify({mode:'free',place:'${place}',frame:'${place === 'hangar' ? 'whoop3' : 'spark5'}',camera:'fpv',quality:'${place === 'hangar' ? 'medium' : 'high'}',muted:true,wind:0,air:false,assist:true,fps:true}))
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
  const image = await layer.screenshot()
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
      const half = Math.floor(w / 2)
      let sumLeft = 0,
        sumRight = 0,
        leftSquared = 0,
        rightSquared = 0,
        n = 0,
        diff = 0
      for (let y = 20; y < h - 20; y += 3)
        for (let x = 16; x < half - 16; x += 3) {
          const a = bytes[(y * w + x) * 4 + 1],
            b = bytes[(y * w + x + w - half) * 4 + 1]
          sumLeft += a
          sumRight += b
          leftSquared += a * a
          rightSquared += b * b
          diff += Math.abs(a - b)
          n++
        }
      return {
        left: Math.sqrt(leftSquared / n - (sumLeft / n) ** 2),
        right: Math.sqrt(rightSquared / n - (sumRight / n) ** 2),
        disparity: diff / n,
      }
    },
    'data:image/png;base64,' + image.toString('base64'),
  )
  expect(stats.left).toBeGreaterThan(16)
  expect(stats.right).toBeGreaterThan(16)
  expect(stats.disparity).toBeGreaterThan(0.2)
  expect(stats.disparity).toBeLessThan(42)
  if (process.env.RADIO_PROOFS) await writeFile(process.env.RADIO_PROOFS + '/' + name + '.png', image)
}

async function enter(page: Page, bridge: boolean, hands: boolean) {
  await page.click('.vr-entry')
  await expect(page.locator('dialog[data-kind=headset]')).toBeVisible({ timeout: 55000 })
  // No hidden monitor rendering or XR session before a user gesture.
  await expect(page.locator('.xr-backdrop')).toBeVisible()
  expect(await page.evaluate(() => !!(window as any).activeSession)).toBe(false)
  await page.click('[data-choice=xr-source][data-val=' + (hands ? 'hands' : 'pilot') + ']')
  await page.click('[data-choice=xr-travel][data-val=seated]')
  await page.click('[data-choice=xr-horizon][data-val=rigid]')
  await proof(page, hands ? 'xr-hands' : 'xr-pilot')
  await page.click('[data-do=immerse]')
  await expect(page.locator('#view')).toHaveAttribute('data-xr', bridge ? 'XRWebGLLayer' : 'XRGPUBinding')
  await expect(page.locator('#view')).toHaveAttribute('data-xr-input', hands ? 'hands' : 'pilot')
  await frames(page, 8)
  await expect(page.locator('.xr-backdrop')).toHaveCount(0)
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
  // A reconnect while airborne must not release the pause with one stick
  // still deflected. A trigger already held on arrival must not select Exit.
  await page.evaluate(() => {
    const d = (window as any).device
    d.quaternion.set(Math.sin(-0.066 / 2), 0, 0, Math.cos(-0.066 / 2))
    d.controllers.right.updateAxes('thumbstick', 0.8, 0)
  })
  await frames(page)
  await page.evaluate(() => {
    const left = (window as any).device.controllers.left
    left.connected = true
    left.updateButtonValue('trigger', 1)
  })
  await frames(page)
  await page.keyboard.press('p')
  await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'true')
  await page.evaluate(() => {
    const d = (window as any).device
    d.quaternion.set(0, 0, 0, 1)
    d.controllers.left.updateButtonValue('trigger', 0)
    d.controllers.right.updateAxes('thumbstick', 0, 0)
  })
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

// The rock draws use GPU-written indirect counts. A viewport change
// cannot be encoded inside a GPURenderBundleEncoder. Exercise switching
// twice so stale bundles on return to the desktop cannot go unnoticed.
for (const [site, bridge] of [
  ['field', false],
  ['canyon', true],
] as const) {
  test('outdoor stereo keeps terrain and indirect rock draws across VR sessions on ' + site, async ({ page }) => {
    const bad = await setup(page, bridge, bridge ? 'zh' : 'en', site)
    await enter(page, bridge, false)
    await checkStereo(page, 'xr-' + site)
    for (let i = 0; i < 2; i++) {
      await frames(page, 4)
      await page.evaluate(() => (window as any).activeSession.end())
      await expect(page.locator('dialog[data-kind=pause]')).toBeVisible()
      if (!i) {
        const report = await readPerformance(page)
        expect(report.scene).toBe(site)
        expect(report.aircraft).toBe('spark5')
        expect(report.desktop).toBeNull()
        expect(report.xr?.stereoRenders).toBeGreaterThan(4)
        expect(report.xr?.window?.count).toBeGreaterThan(2)
        expect(report.xr?.layer).toBe(bridge ? 'XRWebGLLayer' : 'XRGPUBinding')
        expect(report.xr?.perEye.width).toBeGreaterThan(0)
      }
      await page.click('dialog [data-do=resume]')
      await page.keyboard.press('c')
      await expect(page.locator('#cam')).not.toHaveText('')
      await page.waitForFunction(() => {
        const node = document.querySelector('#view')
        return node && !node.hasAttribute('data-xr')
      })
      await page.waitForTimeout(400)
      if (!i) {
        await page.keyboard.press('p')
        await page.click('dialog [data-do=vr]')
        await page.click('[data-do=immerse]')
        await frames(page, 4)
      }
    }
    expect(bad).toEqual([])
  })
}

test('cancel a switch from monitor flight, then enter on a canvas-only XR compositor', async ({ page }) => {
  const bad = await setup(page, true, 'en', 'field')
  await page.click('[data-do=go]')
  const armed = page.locator('[data-armed]')
  await expect(armed).toBeVisible({ timeout: 55000 })
  await page.keyboard.press('e')
  await expect(armed).toHaveAttribute('data-armed', 'true')
  await page.click('.flight-actions [data-do=vr]')
  await expect(page.locator('[data-do=immerse]')).toBeEnabled()
  await expect(page.locator('.xr-backdrop')).toHaveCount(0)
  await page.click('dialog [data-do=close]')
  await page.click('dialog [data-do=resume]')
  await page.keyboard.down('w')
  await expect(armed).toHaveAttribute('data-airborne', 'true')
  await page.keyboard.up('w')
  // Some browsers expose WebGPU on HTML canvas only. The simulator must
  // still use WebGPU for the scene and transfer the finished stereo pair.
  await page.evaluate(() =>
    Object.defineProperty(OffscreenCanvas.prototype, 'transferToImageBitmap', {
      configurable: true,
      value: undefined,
    }),
  )
  await page.click('.flight-actions [data-do=vr]')
  await page.click('[data-choice=xr-source][data-val=pilot]')
  await page.click('[data-do=immerse]')
  await expect(page.locator('#view')).toHaveAttribute('data-xr', 'XRWebGLLayer')
  await frames(page, 8)
  await checkStereo(page, 'xr-canvas')
  await page.evaluate(() => (window as any).activeSession.end())
  await expect(page.locator('dialog[data-kind=pause]')).toBeVisible()
  await page.click('dialog [data-do=resume]')
  await expect(armed).toHaveAttribute('data-armed', 'true')
  await page.keyboard.press('k')
  await expect(armed).toHaveAttribute('data-armed', 'false')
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
  await expect(page.locator('.xr-backdrop')).toBeVisible()
  await page.click('dialog [data-do=close]')
  await page.click('dialog [data-do=resume]')
  await expect(page.locator('.xr-backdrop')).toHaveCount(0)
  await expect(page.locator('#view')).toBeVisible()
  await page.keyboard.press('e')
  await expect(page.locator('[data-armed]')).toHaveAttribute('data-armed', 'true')
  expect(bad).toEqual([])
})

test('XR waits for a complete pair before simulating and reacquires both eyes after tracking or output loss', async ({
  page,
}) => {
  const bad = await setup(page, true)
  await enter(page, true, false)
  // Only inject faults in the application's session callback. The emulator
  // must continue to receive its normal display ticks and compositor poses.
  await page.evaluate(() => {
    const w = window as any,
      session = w.activeSession as XRSession
    const request = session.requestAnimationFrame.bind(session)
    const layer = session.renderState.baseLayer!
    const viewport = layer.getViewport.bind(layer)
    layer.getViewport = (view) => (w.eyeFault === 'viewport' && view.eye === 'right' ? undefined : viewport(view))
    session.requestAnimationFrame = (draw) =>
      request((now, frame) => {
        if (!w.eyeFault) return draw(now, frame)
        const previous = w.stereoFrames + w.warpFrames
        const altered = {
          getViewerPose(space: XRReferenceSpace) {
            const pose = frame.getViewerPose(space)
            if (!pose || w.eyeFault === 'viewport') return pose
            const left = pose.views.find((v) => v.eye === 'left')!
            const right = pose.views.find((v) => v.eye === 'right')!
            const other =
              w.eyeFault === 'duplicate'
                ? left
                : {
                    eye: 'right',
                    transform: left.transform,
                    projectionMatrix: right.projectionMatrix,
                  }
            return { transform: pose.transform, views: [left, other] }
          },
        }
        draw(now, altered as XRFrame)
        if (previous !== w.stereoFrames + w.warpFrames) w.invalidSubmit = true
      })
  })
  for (const fault of ['duplicate', 'coincident', 'viewport']) {
    await page.evaluate((kind) => {
      ;(window as any).eyeFault = kind
    }, fault)
    await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'true')
    await page.evaluate(() => {
      ;(window as any).eyeFault = ''
    })
    await frames(page)
    await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'true')
    await page.keyboard.press('p')
    await expect(page.locator('#view')).toHaveAttribute('data-xr-menu', 'false')
    await frames(page)
  }
  expect(await page.evaluate(() => !!(window as any).invalidSubmit)).toBe(false)
  await checkStereo(page, 'xr-recovered')
  await page.evaluate(() => (window as any).activeSession.end())
  await expect(page.locator('dialog[data-kind=pause]')).toBeVisible()
  expect(bad).toEqual([])
})
