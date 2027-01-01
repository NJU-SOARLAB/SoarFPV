import { lensShader } from '../src/view/lens'
import { test, expect, type Page } from '@playwright/test'

async function observe(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 180))
  })
  page.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push(new URL(r.url()).pathname)
  })
  await page.addInitScript(() => {
    localStorage.setItem(
      'soar.fpv.prefs',
      JSON.stringify({
        place: 'hangar',
        frame: 'whoop3',
        quality: 'high',
        volume: 50,
        musicVolume: 55,
        music: true,
      }),
    )
    const play = AudioBufferSourceNode.prototype.start
    const songs: number[] = []
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof play>) {
      if (this.buffer && this.loop && this.buffer.duration > 60) songs.push(this.buffer.duration)
      return Reflect.apply(play, this, args)
    }
    const link = AudioNode.prototype.connect
    // One analyser on the soundtrack master, with no additional audible output.
    let monitor: AnalyserNode | undefined
    AudioNode.prototype.connect = function (this: AudioNode, ...args: any[]) {
      if (this instanceof GainNode && args[0] instanceof AudioDestinationNode && !monitor) {
        monitor = this.context.createAnalyser()
        monitor.fftSize = 4096
        Reflect.apply(link, this, [monitor])
      }
      return Reflect.apply(link, this, args)
    } as typeof link
    Object.assign(window, {
      musicReading: () => {
        const data = new Float32Array(4096)
        monitor?.getFloatTimeDomainData(data)
        return { songs, peak: Math.max(...data.map(Math.abs)) }
      },
    })
  })
  return errors
}

test('lobby loops, music-only switch, dynamic cue change, master mute and return to menu', async ({ page }) => {
  const errors = await observe(page)
  const loads: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.pathname.includes('/music/')) loads.push(u.pathname)
  })
  const read = () => page.evaluate(() => (window as any).musicReading())
  const peak = async () => (await read()).peak
  await page.goto('./')
  const badge = page.locator('.score-switch')
  await expect(badge).toBeVisible()
  if ((await badge.getAttribute('aria-pressed')) !== 'true') await badge.click()
  await expect(badge).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(peak).toBeGreaterThan(0.005)
  expect(loads).toEqual(['/soarfpv/music/apron.mp3'])
  await badge.click()
  await expect.poll(peak).toBeLessThan(0.0001)
  await badge.click()
  await expect.poll(peak).toBeGreaterThan(0.005)
  await page.click('[data-mode=trial]')
  await page.click('[data-do=go]')
  // The shell exists during shader compilation. First-frame controls are populated after it.
  await expect(page.locator('.flight-info [data-flight-mode]')).toBeVisible({ timeout: 50000 })
  await expect(page.locator('dialog')).toBeHidden()
  await expect.poll(async () => (await read()).songs.length).toBe(2)
  expect(loads).toEqual(['/soarfpv/music/apron.mp3', '/soarfpv/music/apex.mp3'])
  await expect.poll(peak).toBeGreaterThan(0.001)
  await page.keyboard.press('v')
  await expect.poll(peak).toBeLessThan(0.0001)
  await page.keyboard.press('v')
  await expect.poll(peak).toBeGreaterThan(0.001)
  await page.keyboard.press('p')
  await page.click('[data-do=leave]')
  await expect(badge).toHaveAttribute('aria-pressed', 'true')
  expect((await read()).songs).toHaveLength(3)
  expect(loads).toHaveLength(2)
  expect(errors).toEqual([])
})

test('camera presets, fisheye, flare, shutter and music settings survive a reload and live lens changes', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 210))
  })
  await page.goto('./')
  await page.click('.tools [data-do=options]')
  expect((await page.locator('dialog').innerText()).replace('简体中文', '')).not.toMatch(/[一-龥]/u)
  await page.click('[data-choice=sensor][data-val=analog]')
  for (const [key, value] of [
    ['fisheye', '92'],
    ['flare', '20'],
    ['exposure', '-0.3'],
    ['shutter', '76'],
    ['musicVolume', '12'],
  ]) {
    await page.locator('[data-range=' + key + ']').fill(value)
  }
  await page.click('dialog [data-do=apply]')
  await page.reload()
  await page.click('.tools [data-do=options]')
  await expect(page.locator('[data-choice=sensor][data-val=analog]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-range=fisheye]')).toHaveValue('92')
  await expect(page.locator('[data-range=exposure]')).toHaveValue('-0.3')
  await expect(page.locator('[data-range=musicVolume]')).toHaveValue('12')
  await page.click('dialog [data-do=apply]')
  await page.click('[data-do=go]')
  await expect(page.locator('.flight-info [data-flight-mode]')).toBeVisible({ timeout: 50000 })
  await expect(page.locator('dialog')).toBeHidden()
  await page.keyboard.press('p')
  await page.click('dialog [data-do=options]')
  await page.click('[data-choice=sensor][data-val=clean]')
  await page.fill('[data-range=fisheye]', '0')
  await page.click('dialog [data-do=apply]')
  await expect(page.locator('dialog')).toBeHidden()
  await page.keyboard.press('c')
  await expect(page.locator('#cam')).toHaveText('Chase')
  expect(errors).toEqual([])
})

test('preview each cue and restore automatic scoring after a muted reload', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const loads: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path.includes('/music/')) loads.push(path.split('/').pop()!)
  })
  await page.goto('./')
  await page.evaluate(() => localStorage.setItem('soar.fpv.prefs', JSON.stringify({ music: false })))
  await page.reload()
  const badge = page.locator('.score-switch')
  await page.click('.tools [data-do=options]')
  await page.selectOption('#soundtrack', 'vector')
  expect(loads).toEqual([])
  await page
    .locator('label.toggle')
    .filter({ has: page.locator('[data-toggle=music]') })
    .click()
  await expect(badge).toContainText('Vector Shift')
  await page.selectOption('#soundtrack', 'thermals')
  await expect(badge).toContainText('Thermals')
  await page.selectOption('#soundtrack', 'auto')
  await expect(badge).toContainText('Apron Lights')
  expect(loads).toEqual(['vector.mp3', 'thermals.mp3', 'apron.mp3'])
  await page.click('dialog [data-do=apply]')
  await page.keyboard.press('v')
  await expect(badge).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('v')
  await expect(badge).toHaveAttribute('aria-pressed', 'true')
  expect(errors).toEqual([])
})

// Exercise the actual WebGPU shader. A CPU projection round-trip cannot
// detect precision lost in a device's fast implementation of tan().
test('a flat lens samples exact texel centres at 4K and a curved lens follows the radial model', async ({
  page,
}) => {
  await page.goto('./')
  const errors = await page.evaluate(async (shader) => {
    const gpu = await (await navigator.gpu.requestAdapter())!.requestDevice()
    try {
      const field = 64,
        dims = [3840, 2160],
        angles = [0, 0.075, 0.84, 1.26]
      const size = angles.length * field * field * 8
      const output = gpu.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC })
      const read = gpu.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
      const module = gpu.createShaderModule({
        code:
          shader +
          `
      @group(0) @binding(0) var<storage,read_write> offsets:array<vec2f>;
      @compute @workgroup_size(8,8)
      fn probe(@builtin(global_invocation_id) id:vec3u) {
        let dims=vec2f(3840.,2160.);
        let pixel=floor(vec2f(id.xy)*(dims-1.)/63.)+.5;
        let uv=pixel/dims;
        let angle=array<f32,4>(0.,.075,.84,1.26)[id.z];
        offsets[id.z*4096u+id.y*64u+id.x]=(lensRay(uv,dims,angle,0.,0.).xy-uv)*dims;
      }`,
      })
      const pipeline = await gpu.createComputePipelineAsync({
        layout: 'auto',
        compute: { module, entryPoint: 'probe' },
      })
      const encoder = gpu.createCommandEncoder()
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(
        0,
        gpu.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: output } }],
        }),
      )
      pass.dispatchWorkgroups(field / 8, field / 8, angles.length)
      pass.end()
      encoder.copyBufferToBuffer(output, 0, read, 0, size)
      gpu.queue.submit([encoder.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const result = new Float32Array(read.getMappedRange())
      const deviations = angles.map((angle, layer) => {
        let worst = 0
        for (let y = 0; y < field; y++)
          for (let x = 0; x < field; x++) {
            const coord = (i: number, w: number) => Math.floor((i * (w - 1)) / (field - 1)) + 0.5 - w * 0.5
            const px = coord(x, dims[0]),
              py = coord(y, dims[1])
            const radius = (2 * Math.hypot(px, py)) / Math.hypot(...dims)
            const scale = angle ? Math.tan(radius * angle) / (radius * Math.tan(angle)) - 1 : 0
            const i = 2 * ((layer * field + y) * field + x)
            worst = Math.max(worst, Math.hypot(px * scale - result[i], py * scale - result[i + 1]))
          }
        return worst
      })
      read.unmap()
      return deviations
    } finally {
      gpu.destroy()
    }
  }, lensShader)
  expect(errors[0]).toBe(0)
  for (const error of errors.slice(1)) expect(error).toBeLessThan(0.05)
})
