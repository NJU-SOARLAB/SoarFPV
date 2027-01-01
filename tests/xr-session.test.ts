import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { ArrayCamera, Matrix4, PerspectiveCamera, RenderTarget } from 'three'
import type { Stage } from '../src/view/scene'
import { cold } from '../src/sim/aero'
import { frameById } from '../src/sim/fleet'
import type { Flight } from '../src/sim/flight'
import type { Inputs } from '../src/sim/input'
import type { FlightRenderer } from '../src/view/gpu'
import { createOutput } from '../src/view/xr/layer'
import { Headset } from '../src/view/xr/session'

const noop = () => {}
function define(t: TestContext, object: object, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(object, key)
  Object.defineProperty(object, key, { configurable: true, value })
  t.after(() => {
    if (previous) Object.defineProperty(object, key, previous)
    else Reflect.deleteProperty(object, key)
  })
}
function pose(ipd = 0.064) {
  const rigid = (x: number) => ({ matrix: new Float32Array(new Matrix4().makeTranslation(x, 0, 0).elements) })
  const projectionMatrix = new Float32Array(new PerspectiveCamera(90, 1, 0.024, 8000).projectionMatrix.elements)
  return {
    transform: rigid(0),
    views: [
      { eye: 'left', transform: rigid(-ipd / 2), projectionMatrix },
      { eye: 'right', transform: rigid(ipd / 2), projectionMatrix },
    ],
  } as unknown as XRViewerPose
}

function controller(handedness: string) {
  return {
    handedness,
    targetRayMode: 'tracked-pointer',
    gamepad: {
      connected: true,
      mapping: 'xr-standard',
      axes: [0, 0, 0, 0],
      buttons: [{ pressed: false, value: 0 }],
    },
  }
}

// The session clock is the only clock. No browser RAF or graphics driver.
function fixture(t: TestContext) {
  const left = controller('left'),
    right = controller('right')
  const tracker = { x: 0, width: 640, layer: 1 }
  let views = 0,
    ends = 0,
    next: XRFrameRequestCallback
  const session = Object.assign(new EventTarget(), {
    enabledFeatures: ['webgpu'],
    inputSources: [left, right],
    visibilityState: 'visible',
    requestReferenceSpace: async () => new EventTarget(),
    updateRenderState: noop,
    requestAnimationFrame: (cb: XRFrameRequestCallback) => {
      next = cb
      return 7
    },
    cancelAnimationFrame: noop,
    end: async () => {
      ends++
    },
  }) as unknown as XRSession
  const texture = {
    width: 1280,
    height: 720,
    depthOrArrayLayers: 2,
    mipLevelCount: 1,
    createView: () => ({ id: ++views }),
  }
  class Binding {
    getPreferredColorFormat() {
      return 'rgba8unorm'
    }
    createProjectionLayer() {
      return {}
    }
    getViewSubImage(_layer: unknown, view: XRView) {
      const other = view.eye === 'right'
      return {
        colorTexture: texture,
        viewport: { x: other ? tracker.x : 0, y: 0, width: other ? tracker.width : 640, height: 720 },
        getViewDescriptor: () => ({ baseArrayLayer: other ? tracker.layer : 0, arrayLayerCount: 1 }),
      }
    }
  }
  define(t, globalThis, 'XRGPUBinding', Binding)
  define(t, globalThis, 'GPUTextureUsage', { RENDER_ATTACHMENT: 1, TEXTURE_BINDING: 2, COPY_DST: 4 })
  define(t, globalThis, 'GPUBufferUsage', { UNIFORM: 1, COPY_DST: 2 })
  define(t, globalThis, 'document', { createElement: () => ({ getContext: () => ({}) }) })
  const renderer = {
    device: {
      limits: { maxTextureDimension2D: 8192 },
      createShaderModule: noop,
      createRenderPipeline: noop,
      createSampler: noop,
      createBuffer: () => ({ destroy: noop }),
      createTexture: () => ({ destroy: noop, createView: noop }),
    },
  } as unknown as FlightRenderer
  const frame = (time: number, p: XRViewerPose | null) =>
    next(time, { getViewerPose: () => p } as unknown as XRFrame)
  return {
    tracker,
    session,
    renderer,
    frame,
    left,
    right,
    get views() {
      return views
    },
    get ended() {
      return ends
    },
  }
}

test('native texture array layers can share viewport coordinates, but two eyes cannot overwrite the same pixels', (t) => {
  const f = fixture(t)
  const output = createOutput(f.session, f.renderer.device, 0.024, 8000)
  const [l, r] = pose().views
  const array = output.acquire(l, r)!
  assert.notEqual(array[0].target, array[1].target)
  f.tracker.layer = 0
  assert.equal(output.acquire(l, r), null)
  f.tracker.x = 640
  const sideBySide = output.acquire(l, r)!
  assert.equal(sideBySide[0].target, sideBySide[1].target)
  assert.equal(f.views, 3)
  for (const x of [-1, 639, 640.5, 641, NaN]) {
    f.tracker.x = x
    assert.equal(output.acquire(l, r), null)
  }
  f.tracker.x = 0
  f.tracker.layer = 2
  assert.equal(output.acquire(l, r), null)
  assert.equal(f.views, 3)
  output.release()
})

test('every rejected pair feeds one tracking-loss clock before simulation, then a valid frame re-anchors once', async (t) => {
  const f = fixture(t),
    camera = new PerspectiveCamera()
  const effects: string[] = []
  const headset = await Headset.start(
    f.session,
    f.renderer,
    camera,
    { source: 'pilot', travel: 'fixed', horizon: 'rigid', throttle: 'incremental' },
    {
      act: noop,
      choose: noop,
      pause() {
        effects.push('pause')
        headset.setMenu(true)
      },
      exit(error) {
        effects.push(error instanceof Error ? 'timeout' : 'exit')
      },
      draw(now, good) {
        effects.push('step')
        camera.position.x = now
        camera.updateMatrixWorld()
        assert.ok(headset.stereo.track(camera, good, headset.menu, 0))
        assert.equal(headset.stereo.rig.head.position.x, now)
      },
    },
  )
  headset.run()
  const valid = pose(),
    mono = pose(0),
    bad = pose()
  bad.views[1].projectionMatrix[0] = NaN
  f.frame(0, null)
  f.frame(90, mono)
  f.frame(180, { ...valid, views: [valid.views[0], valid.views[0]] })
  f.frame(245, bad)
  assert.deepEqual(effects, [])
  f.tracker.width = 0
  f.frame(250, valid)
  assert.deepEqual(effects, ['pause'])
  assert.equal(f.views, 0)
  f.tracker.width = 640
  f.frame(4900, valid)
  assert.deepEqual(effects, ['pause', 'step'])
  assert.equal(f.views, 2)
  assert.equal(headset.stereo.track(camera, valid, true, 0), false)
  headset.setMenu(false)
  f.frame(5000, mono)
  f.frame(9999, bad)
  assert.equal(f.ended, 0)
  f.frame(10000, mono)
  await Promise.resolve()
  assert.equal(f.ended, 1)
  assert.deepEqual(effects, ['pause', 'step', 'pause', 'timeout'])
  assert.equal(f.views, 2)
})

test('a disconnected, reconnected or replaced trigger cannot confirm a menu without release', async (t) => {
  const f = fixture(t)
  const choices: string[] = []
  const headset = await Headset.start(
    f.session,
    f.renderer,
    new PerspectiveCamera(),
    { source: 'hands', travel: 'seated', horizon: 'rigid', throttle: 'incremental' },
    {
      draw: noop,
      act: noop,
      choose: (action) => choices.push(action),
      pause: noop,
      exit: noop,
    },
  )
  const a = { f: frameById('spark5'), phase: 'live', dyn: { onGround: false } } as Flight
  const poll = () => headset.poll(0.01, a, { stick: cold() } as Inputs)
  headset.setMenu(true)
  headset.stereo.hover = 'exit'
  poll()
  f.left.gamepad.connected = false
  f.left.gamepad.buttons[0].pressed = true
  poll()
  f.left.gamepad.connected = true
  poll()
  poll()
  assert.deepEqual(choices, [])
  f.left.gamepad.buttons[0].pressed = false
  poll()
  f.left.gamepad.buttons[0].pressed = true
  poll()
  poll()
  assert.deepEqual(choices, ['exit'])
  headset.dispose()
})

test('the bridge acquires a fresh canvas target only after validating both viewports', (t) => {
  let acquisitions = 0,
    validRight = true
  const gpu = {
    configure: noop,
    unconfigure: noop,
    getCurrentTexture: () => ({ createView: () => ({ index: ++acquisitions }) }),
  }
  const gl = new Proxy(
    { FRAMEBUFFER_COMPLETE: 1, checkFramebufferStatus: () => 1, getExtension: () => null },
    {
      get: (target, key) => Reflect.get(target, key) ?? noop,
    },
  )
  class Layer {
    framebufferWidth = 1400
    framebufferHeight = 800
    getViewport(view: XRView) {
      if (view.eye === 'right' && !validRight) return null
      return { x: view.eye === 'left' ? 0 : 700, y: 20, width: 700, height: 730 }
    }
  }
  define(t, globalThis, 'XRWebGLLayer', Layer)
  define(t, globalThis, 'window', { innerWidth: 1000, innerHeight: 700 })
  define(t, globalThis, 'document', {
    createElement: () => ({ getContext: (type: string) => (type === 'webgpu' ? gpu : gl) }),
  })
  define(t, globalThis, 'GPUTextureUsage', { RENDER_ATTACHMENT: 1, COPY_SRC: 2 })
  define(t, navigator, 'gpu', { getPreferredCanvasFormat: () => 'rgba8unorm' })
  const output = createOutput({ updateRenderState: noop } as unknown as XRSession, {} as GPUDevice, 0.024, 8000)
  const [l, r] = pose().views
  const first = output.acquire(l, r)!
  assert.equal(first[0].target, first[1].target)
  assert.equal(first[1].y, 50)
  // No present for this frame. A missing right eye on the following frame
  // must not leave the first canvas target alive for the third frame.
  validRight = false
  assert.equal(output.acquire(l, r), null)
  assert.equal(acquisitions, 1)
  validRight = true
  const next = output.acquire(l, r)!
  assert.notEqual(first[0].target, next[0].target)
  assert.equal(next[0].target, next[1].target)
  assert.equal(acquisitions, 2)
  output.release()
})

test('a stereo warm-up restores the monitor target on cancellation and a rejected draw', async (t) => {
  define(t, navigator, 'gpu', { getPreferredCanvasFormat: () => 'rgba8unorm' })
  const monitor = new RenderTarget(20, 10)
  t.after(() => monitor.dispose())
  let target = monitor
  const calls: string[] = []
  const scene = { library: { setStereo: (v: boolean) => calls.push(v ? 'eyes' : 'monitor') } } as unknown as Stage
  const renderer = {
    sceneSamples: 4,
    getRenderTarget: () => target,
    setRenderTarget: (next: RenderTarget) => {
      target = next
      if (next !== monitor) next.addEventListener('dispose', () => calls.push('release'))
    },
    compileAsync: async () => {
      calls.push('compile')
    },
    render: () => {
      throw Error('interrupted')
    },
  } as unknown as FlightRenderer
  const base = new PerspectiveCamera()
  assert.equal(await Headset.prepare(renderer, scene, base, () => false), undefined)
  assert.equal(target, monitor)
  assert.deepEqual(calls, ['eyes', 'compile', 'monitor', 'release'])
  calls.length = 0
  const rejected = Headset.prepare(renderer, scene, base)
  // A paused game can be resumed before the promise settles.
  assert.equal(target, monitor)
  assert.deepEqual(calls, ['eyes', 'monitor', 'release'])
  await assert.rejects(rejected, /interrupted/)
})

test('stereo preparation compiles both viewports without requesting a pose and waits for the GPU', async (t) => {
  define(t, navigator, 'gpu', { getPreferredCanvasFormat: () => 'rgba8unorm' })
  const base = new PerspectiveCamera()
  base.position.set(2, 5, 7)
  base.updateMatrixWorld()
  let target: RenderTarget | null = null,
    renders = 0,
    drained = false,
    stereo = false
  const pipeline = {}
  const scene = {
    library: {
      setStereo: (v: boolean) => {
        stereo = v
      },
    },
  } as unknown as Stage
  const renderer = {
    device: {
      createShaderModule: noop,
      createRenderPipelineAsync: async (d: GPURenderPipelineDescriptor) => {
        assert.equal(d.label, 'SoarFPV headset output')
        return pipeline
      },
      queue: {
        onSubmittedWorkDone: async () => {
          assert.equal(target, null)
          drained = true
        },
      },
    },
    sceneSamples: 4,
    getRenderTarget: () => target,
    setRenderTarget: (next: RenderTarget | null) => {
      target = next
    },
    compileAsync: async () => {},
    render: (world: Stage, camera: ArrayCamera) => {
      assert.equal(world, scene)
      assert.ok(stereo && target)
      assert.equal(target.samples, 4)
      assert.ok(camera instanceof ArrayCamera)
      assert.equal(camera.cameras.length, 2)
      for (const [i, eye] of camera.cameras.entries()) {
        assert.ok(eye.position.equals(base.position))
        assert.deepEqual(eye.viewport!.toArray(), [(i * target.width) / 2, 0, target.width / 2, target.height])
      }
      renders++
    },
  } as unknown as FlightRenderer
  const plan = await Headset.prepare(renderer, scene, base, () => true)
  assert.equal(plan?.pipeline, pipeline)
  assert.equal(plan?.format, 'rgba8unorm')
  assert.equal(renders, 1)
  assert.equal(stereo, false)
  assert.equal(drained, true)
  assert.equal(target, null)
})

test('the XR bridge releases its bitmap on delivery and on an interrupted upload', (t) => {
  const log: string[] = []
  const gpu = {
    configure: (desc: GPUCanvasConfiguration) => assert.equal(desc.alphaMode, 'premultiplied'),
    unconfigure: noop,
    getCurrentTexture: () => ({ createView: () => ({}) }),
  }
  const bitmap = { close: () => log.push('close') }
  class Surface {
    getContext() {
      return gpu
    }
    transferToImageBitmap() {
      log.push('transfer')
      return bitmap
    }
  }
  class Layer {
    framebufferWidth = 800
    framebufferHeight = 300
    getViewport(v: XRView) {
      return { x: v.eye === 'left' ? 0 : 400, y: 0, width: 400, height: 300 }
    }
  }
  let interrupt = false
  const gl = new Proxy(
    {
      FRAMEBUFFER_COMPLETE: 1,
      checkFramebufferStatus: () => 1,
      getExtension: () => null,
      texSubImage2D: (...args: unknown[]) => {
        assert.equal(args.at(-1), bitmap)
        log.push('upload')
        if (interrupt) throw Error('upload interrupted')
      },
      blitFramebuffer: (...args: number[]) => {
        assert.deepEqual(args.slice(0, 8), [0, 300, 800, 0, 0, 0, 800, 300])
        log.push('present')
      },
    },
    { get: (obj, key) => Reflect.get(obj, key) ?? noop },
  )
  define(t, globalThis, 'OffscreenCanvas', Surface)
  define(t, globalThis, 'XRWebGLLayer', Layer)
  define(t, globalThis, 'window', { innerWidth: 1000, innerHeight: 700 })
  define(t, globalThis, 'document', { createElement: () => ({ getContext: () => gl }) })
  define(t, globalThis, 'GPUTextureUsage', { RENDER_ATTACHMENT: 1, COPY_SRC: 2 })
  define(t, navigator, 'gpu', { getPreferredCanvasFormat: () => 'rgba8unorm' })
  const output = createOutput({ updateRenderState: noop } as unknown as XRSession, {} as GPUDevice, 0.024, 8000)
  const [l, r] = pose().views
  assert.ok(output.acquire(l, r))
  output.present()
  assert.deepEqual(log, ['transfer', 'upload', 'close', 'present'])
  interrupt = true
  log.length = 0
  assert.ok(output.acquire(l, r))
  assert.throws(() => output.present(), /upload interrupted/)
  assert.deepEqual(log, ['transfer', 'upload', 'close'])
  output.release()
})
