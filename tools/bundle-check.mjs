// A paired experiment, after the normal benchmark. At each pose only the
// WebGPU rock render bundle is toggled. Both paths draw the very same
// indirect buffers. Alternate order to balance first/second-frame effects.
export async function compareRockBundles(game, pairs, summary) {
  const { camera, scene, renderer, site } = game
  const bundle = scene.library.rocks
  if (!bundle.children.length) throw Error('Choose field, canyon, islands or sierra for the rock test')
  const direct = { cpu: [], complete: [] }
  const bundled = { cpu: [], complete: [] }
  const queue = renderer.device.queue
  const warmup = 10
  try {
    for (let i = -warmup; i < pairs; i++) {
      const t = (2 * Math.PI * i) / pairs
      const x = 235 * Math.sin(t),
        z = 314 * Math.cos(t)
      const y = Math.max(site.water ?? -Infinity, site.height(x, z))
      camera.position.set(x, y + 29, z)
      camera.rotation.set(-0.48, t + 0.27, 0.065 * Math.sin(t * 3), 'YXZ')
      camera.updateProjectionMatrix()
      scene.update(camera, 0)
      scene.cull(renderer)
      await queue.onSubmittedWorkDone()
      for (const enabled of i & 1 ? [true, false] : [false, true]) {
        const out = enabled ? bundled : direct
        await new Promise(requestAnimationFrame)
        bundle.isBundleGroup = enabled
        const begin = performance.now()
        game.lens.render()
        const cpu = performance.now() - begin
        await queue.onSubmittedWorkDone()
        const complete = performance.now() - begin
        if (i >= 0) {
          out.cpu.push(cpu)
          out.complete.push(complete)
        }
      }
    }
  } finally {
    bundle.isBundleGroup = true
  }
  const delta = (key) => direct[key].map((a, i) => a - bundled[key][i])
  return {
    pairs,
    warmup,
    direct: { cpuMs: summary(direct.cpu), completeMs: summary(direct.complete) },
    bundled: { cpuMs: summary(bundled.cpu), completeMs: summary(bundled.complete) },
    saved: { cpuMs: summary(delta('cpu')), completeMs: summary(delta('complete')) },
    raw: { direct, bundled },
  }
}
