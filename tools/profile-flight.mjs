// Optional stage spans for a controlled flight. Keep these hooks out of
// the released client. All values in milliseconds run on the main thread.
// Scene update is nested inside fly. Neither is added to GPU elapsed time.
export function profileFlight(game, summarize) {
  const metrics = {}
  const time = (owner, name, id) => {
    const invoke = owner[name].bind(owner)
    const samples = (metrics[id] = [])
    owner[name] = (...args) => {
      const start = performance.now()
      const result = invoke(...args)
      if (active) samples.push(performance.now() - start)
      return result
    }
  }
  let active = false
  time(game, 'fly', 'simulationAndScene')
  time(game.scene, 'update', 'sceneUpdate')
  time(game.scene, 'cull', 'visibilitySubmit')
  time(game.lens, 'render', 'drawSubmit')
  time(game.hud, 'draw', 'instruments')
  const mebibytes = (bytes) => +(bytes / 1048576).toFixed(2)
  const assets = () =>
    performance
      .getEntriesByType('resource')
      .filter((q) => /\/(?:textures|sky|models|regions|codec|light|dem)\//.test(new URL(q.name).pathname))
  const before = assets()
  let peak = 0
  const names = new Set(before.map((a) => a.name))
  return {
    start() {
      active = true
    },
    sample() {
      const bytes = game.renderer.info.memory.total
      peak = Math.max(peak, bytes)
    },
    result() {
      const m = game.renderer.info.memory
      const after = assets()
      const sum = (items) => items.reduce((n, q) => n + q.decodedBodySize, 0)
      const layers = {}
      for (const q of after) {
        const key = new URL(q.name).pathname.match(/\/(textures|sky|models|regions|codec|light|dem)\//)[1]
        layers[key] = (layers[key] || 0) + q.decodedBodySize
      }
      const size = (n) => mebibytes(n)
      return {
        mainMs: Object.fromEntries(Object.entries(metrics).map(([id, v]) => [id, summarize(v)])),
        rendererMiB: {
          max: mebibytes(peak),
          textures: size(m.texturesSize),
          attributes: size(m.attributesSize + m.indexAttributesSize),
          storage: size(m.indirectStorageAttributesSize + m.storageAttributesSize),
          buffers: size(m.readbackBuffersSize + m.uniformBuffersSize),
        },
        textures: m.textures,
        geometries: m.geometries,
        programs: m.programs,
        heapMiB: performance.memory ? mebibytes(performance.memory.usedJSHeapSize) : null,
        content: {
          beforeFirstFrame: before.length,
          beforeBytes: sum(before),
          end: after.length,
          additionalFiles: new Set(after.filter((q) => !names.has(q.name)).map((q) => q.name)).size,
          endBytes: sum(after),
          layers,
        },
        ...(game.scene.profile?.() || {}),
      }
    },
  }
}
