import { expect, test } from '@playwright/test'
import { readPerformance } from './report'
import { exposureShader } from '../src/view/exposure'

// Capture allocation sizes at the browser API boundary. A smaller CSS
// canvas, a scaled HUD or a saved preference alone cannot pass this check.
test('FSR renders a 4× MSAA scene at the selected scale, keeps the HUD native and survives resize', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) errors.push(m.text().slice(0, 255))
  })
  await page.addInitScript(() => {
    const dimensions = new Set<string>()
    Object.assign(window, { targetDimensions: dimensions })
    const create = GPUDevice.prototype.createTexture
    GPUDevice.prototype.createTexture = function (info) {
      const t = create.call(this, info)
      if (t.usage & GPUTextureUsage.RENDER_ATTACHMENT) dimensions.add([t.width, t.height, t.sampleCount].join('/'))
      return t
    }
    if (!localStorage.getItem('soar.fpv.prefs'))
      localStorage.setItem(
        'soar.fpv.prefs',
        JSON.stringify({ quality: 'high', place: 'field', frame: 'spark5', muted: true, camera: 'fpv', air: true }),
      )
  })
  await page.goto('./')
  await page.click('.tools [data-do=options]')
  const selected = page.locator('[data-choice=upscale][data-val=fsr67]')
  await expect(page.locator('[data-choice=upscale][data-val=native]')).toHaveAttribute('aria-pressed', 'true')
  await selected.click()
  await page.fill('input[data-range=shutter]', '50')
  await expect(page.locator('[data-value=shutter]')).toHaveText('180° · 1/120 s')
  await expect(page.locator('input[data-toggle=temporal]')).toBeChecked()
  await page.click('dialog [data-do=apply]')
  await page.reload()
  await page.click('.tools [data-do=options]')
  await expect(selected).toHaveAttribute('aria-pressed', 'true')
  await page.click('dialog [data-do=apply]')
  await page.click('[data-do=go]')
  await expect(page.locator('.flight-info [data-flight-mode]')).toBeVisible({ timeout: 55000 })
  await expect(page.locator('dialog')).toBeHidden()
  const verify = async (width: number, height: number, scale = 2 / 3) => {
    await page.setViewportSize({ width, height })
    const targets = () =>
      page.evaluate(() => Array.from((window as unknown as { targetDimensions: Set<string> }).targetDimensions))
    // Configuration is tightened once the renderer has presented its
    // first monitor frame. Verify it survives an output or FSR resize.
    await expect
      .poll(() =>
        page.locator('#view').evaluate((node) => {
          const c = (node as HTMLCanvasElement).getContext('webgpu')!
          if (!c.getConfiguration) return true
          const config = c.getConfiguration()
          return config?.alphaMode === 'premultiplied' && config.usage === GPUTextureUsage.RENDER_ATTACHMENT
        }),
      )
      .toBe(true)
    const render = [Math.floor(width * scale), Math.floor(height * scale), 4]
    await expect.poll(targets).toContain(render.join('/'))
    await expect.poll(targets).toContain([width, height, 1].join('/'))
    await expect
      .poll(() =>
        page
          .locator('#flight canvas')
          .evaluateAll((items) =>
            items.map((node) => [(node as HTMLCanvasElement).width, (node as HTMLCanvasElement).height]),
          ),
      )
      .toEqual([
        [width, height],
        [width, height],
      ])
  }
  await verify(1280, 800)
  await verify(907, 627)
  await page.keyboard.press('c')
  await expect(page.locator('#cam')).toHaveText('Chase')
  await verify(1100, 708)
  for (const [setting, scale] of [
    ['fsr50', 0.5],
    ['native', 1],
    ['fsr77', 1 / 1.3],
  ] as const) {
    await page.keyboard.press('p')
    await page.click('dialog [data-do=options]')
    await page.click('[data-choice=upscale][data-val=' + setting + ']')
    if (setting === 'fsr50') await page.click('label.toggle:has([data-toggle=fps])')
    if (setting !== 'fsr77') await page.click('label.toggle:has([data-toggle=temporal])')
    await page.click('dialog [data-do=apply]')
    await expect(page.locator('dialog')).toBeHidden()
    await verify(1100, 708, scale)
    await page.waitForTimeout(350)
    await expect(page.locator('#cam')).toHaveText('Chase')
  }
  if (process.env.RADIO_PROOFS) {
    await page.waitForTimeout(1100)
    await page.screenshot({ path: process.env.RADIO_PROOFS + '/diagnostics.png' })
  }
  await page.keyboard.press('p')
  const report = await readPerformance(page)
  expect(report.scene).toBe('field')
  expect(report.xr).toBeNull()
  expect(report.desktop?.output).toEqual({ width: 1100, height: 708 })
  expect(report.desktop?.window.count).toBeGreaterThan(0)
  expect(report.desktop?.samples).toBe(4)
  expect(report.desktop?.lastRenderSize).toContain('FSR 77%')
  await page.click('dialog [data-do=resume]')
  await page.keyboard.press('r')
  await page.waitForTimeout(270)
  expect(errors).toEqual([])
})

test('WebGPU shutter follows depth and tangential rotation, preserving a fixed cowl, sky and stationary lens', async ({
  page,
}) => {
  await page.goto('./')
  const values = await page.evaluate(
    async (shader) => {
      const gpu = await (await navigator.gpu.requestAdapter())!.requestDevice()
      try {
        const side = 128
        const colour = gpu.createTexture({
          size: [side, side],
          format: 'rgba8unorm',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        })
        const gradient = new Uint8Array(side * side * 4)
        for (let y = 0; y < side; y++)
          for (let x = 0; x < side; x++) {
            const i = 4 * (y * side + x)
            gradient[i] = x === 64 ? 255 : 0
            gradient[i + 1] = y === 64 ? 255 : 0
            gradient[i + 3] = 255
          }
        gpu.queue.writeTexture({ texture: colour }, gradient, { bytesPerRow: 4 * side }, [side, side])
        const sample = gpu.createSampler({ magFilter: 'linear', minFilter: 'linear' })
        const size = 3 * 4 * 4
        const out = gpu.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC })
        const read = gpu.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
        const module = gpu.createShaderModule({
          code:
            shader +
            `
       @group(0) @binding(0) var<storage,read_write> result:array<vec4f>;
       @group(0) @binding(1) var pic:texture_2d<f32>;
       @group(0) @binding(2) var filterTap:sampler;
       @group(0) @binding(3) var zMap:texture_depth_2d;
       @compute @workgroup_size(1)
       fn probe() {
         let z=textureLoad(zMap,vec2i(64),0);
         let row=select(select(0u,1u,z>.001),2u,z>.1);
         let p=vec4f(1.,1.,40.,0.);
         let center=vec2f(64.5)/128.;
         let edge=vec2f(64.5,16.5)/128.;
         let rest=vec3f(0.);
         let spin=vec3f(0.,0.,.224);
         let travel=vec3f(.28,0.,0.);
         let base=textureSampleLevel(pic,filterTap,center,0.).rgb;
         let atEdge=textureSampleLevel(pic,filterTap,edge,0.).rgb;
         let a=cameraExposure(pic,filterTap,zMap,center,base,p,rest,travel,0.);
         let b=cameraExposure(pic,filterTap,zMap,center,base,p,spin,rest,0.);
         let c=cameraExposure(pic,filterTap,zMap,edge,atEdge,p,spin,rest,0.);
         let d=cameraExposure(pic,filterTap,zMap,center,base,p,rest,travel,.3);
         result[row]=vec4f(a.r,b.r,c.r,d.r);
       }`,
        })
        const program = await gpu.createComputePipelineAsync({
          layout: 'auto',
          compute: { module, entryPoint: 'probe' },
        })
        const encoder = gpu.createCommandEncoder()
        for (const z of [0, 0.025, 0.133]) {
          const view = gpu
            .createTexture({
              size: [side, side],
              format: 'depth32float',
              usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
            })
            .createView()
          encoder
            .beginRenderPass({
              colorAttachments: [],
              depthStencilAttachment: { view, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: z },
            })
            .end()
          const pass = encoder.beginComputePass()
          pass.setPipeline(program)
          pass.setBindGroup(
            0,
            gpu.createBindGroup({
              layout: program.getBindGroupLayout(0),
              entries: [
                { binding: 0, resource: { buffer: out } },
                { binding: 1, resource: colour.createView() },
                { binding: 2, resource: sample },
                { binding: 3, resource: view },
              ],
            }),
          )
          pass.dispatchWorkgroups(1)
          pass.end()
        }
        encoder.copyBufferToBuffer(out, 0, read, 0, size)
        gpu.queue.submit([encoder.finish()])
        await read.mapAsync(GPUMapMode.READ)
        const result = Array.from(new Float32Array(read.getMappedRange()))
        read.unmap()
        return result
      } finally {
        gpu.destroy()
      }
    },
    exposureShader(15, false),
  )
  expect(values[0]).toBe(1)
  expect(values[4]).toBeLessThan(0.16)
  expect(values[8]).toBeLessThan(values[4])
  for (const index of [1, 5, 9]) expect(values[index]).toBe(1)
  for (const index of [2, 6, 10]) expect(values[index]).toBeLessThan(0.25)
  expect(values[11]).toBe(1)
  expect(values[7]).toEqual(values[4])
})
