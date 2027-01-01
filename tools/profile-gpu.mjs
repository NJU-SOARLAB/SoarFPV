// Benchmark only, for the Three r188 WebGPU backend. A timestamp pair is
// allocated once per logical render pass or compute group. A split pass
// shares that pair. Clears, copies and queue gaps have no separate pair.
import { GPUTimer } from 'three/webgpu'

function summarize(values) {
  // Use benchmark-client's quantile convention and keep zero-duration
  // samples (short passes can fall below the timestamp resolution).
  const sorted = values.slice().sort((a, b) => a - b)
  const at = (p) => (sorted.length ? +sorted[Math.floor((sorted.length - 1) * p)].toFixed(6) : null)
  return { p50: at(0.5), p95: at(0.95), max: at(1) }
}

// Snapshot names immediately. Three reuses the same QuadMesh, render
// context and pass descriptor for different effects and bloom mip levels.
function describe(game, context, descriptor) {
  if (!context.isRenderContext) {
    const nodes = Array.isArray(context) ? context : [context]
    const names = new Set()
    for (const node of nodes) if (node.name) names.add(node.name)
    const label = descriptor.label === 'computeGroup_undefined' ? '' : descriptor.label
    return { kind: 'compute', name: [...names].join(' + ') || label || 'Compute', nodes: nodes.length }
  }
  const { renderer } = game
  const scene = renderer.info?.currentCall?.scene
  const canvas = context.textures === null
  const width = context.width || (canvas && game.canvas?.width) || 0
  const height = context.height || (canvas && game.canvas?.height) || 0
  const samples = Math.max(
    1,
    (canvas ? renderer.samples : context.sampleCount) ?? context.renderTarget?.samples ?? 1,
  )
  const target = canvas
    ? 'Canvas'
    : context.textures
        ?.map((t) => t?.name)
        .filter(Boolean)
        .join(' + ') ||
      context.depthTexture?.name ||
      context.renderTarget?.texture?.name ||
      'Offscreen'
  const name =
    scene?.name ||
    scene?.material?.name ||
    (scene && scene === game.scene ? 'Scene' : '') ||
    descriptor.label ||
    target
  return {
    kind: 'render',
    name,
    target,
    width,
    height,
    pixels: width * height,
    samples,
    fullscreen: !!context.fullscreenPass,
  }
}

export function profileGPU(game) {
  const { renderer } = game
  const backend = renderer.backend
  const hookable = backend?.isWebGPUBackend === true && typeof backend.initTimestampQuery === 'function'
  const supported = hookable && backend.hasTimestamp === true && renderer._initialized !== false
  const timer = supported ? new GPUTimer(renderer) : null
  const rows = new Map()
  const totals = []
  let frames = 0,
    missing = 0,
    disposed = false,
    active = null

  function detach() {
    const frame = active
    active = null
    if (frame && backend?.initTimestampQuery === record) {
      if (frame.own) Object.defineProperty(backend, 'initTimestampQuery', frame.own)
      else delete backend.initTimestampQuery
    }
    return frame
  }

  function record(context, descriptor) {
    const frame = active
    const info = describe(game, context, descriptor)
    const key = JSON.stringify(info)
    const occurrence = 1 + (frame.occurrences.get(key) ?? 0)
    frame.occurrences.set(key, occurrence)

    // WebGPUTimestampQueryPool retains every active timer when it assigns
    // this descriptor. End the timer immediately after allocation so it
    // owns exactly one pair, even if a shadow pass is submitted first.
    // Outer timers stay active and share the same GPU query and readback.
    timer?.begin()
    try {
      return frame.original.call(this, context, descriptor)
    } finally {
      frame.entries.push({
        key: key + occurrence,
        info,
        occurrence,
        measurement: timer?.end().catch(() => null) ?? null,
      })
    }
  }

  return {
    begin() {
      if (disposed) return
      if (active) throw Error('GPU pass sampling is already active')
      active = { entries: [], occurrences: new Map() }
      if (hookable) {
        active.original = backend.initTimestampQuery
        active.own = Object.getOwnPropertyDescriptor(backend, 'initTimestampQuery')
        backend.initTimestampQuery = record
      }
    },
    async end() {
      const frame = detach()
      if (!frame) return
      // The benchmark uses Three's regular animation frame readback. If
      // automatic frames are disabled, request a single batched readback.
      if (timer && renderer.frameAutoUpdate === false && frame.entries.length) {
        const pool = backend.timestampQueryPool
        if (pool?.pendingResolve) await pool.pendingResolve
        backend.resolveTimestamps()
      }
      const readings = await Promise.all(frame.entries.map((e) => e.measurement))
      frames++
      let complete = readings.length > 0,
        total = 0
      for (const [i, { key, info, occurrence }] of frame.entries.entries()) {
        let row = rows.get(key)
        if (!row) {
          row = { ...info, occurrence, count: 0, values: [] }
          rows.set(key, row)
        }
        row.count++
        const reading = readings[i]
        if (reading?.start == null || reading.end == null || !Number.isFinite(reading.delta) || reading.delta < 0) {
          complete = false
          missing++
          continue
        }
        row.values.push(reading.delta)
        total += reading.delta
      }
      // Summing pass medians would not give the median of per-frame sums.
      if (complete) totals.push(total)
    },
    result() {
      const passes = Array.from(rows.values(), ({ values, ...info }) => ({
        ...info,
        timed: values.length,
        ms: summarize(values),
      }))
      return { supported, frames, completeFrames: totals.length, missing, frameSumMs: summarize(totals), passes }
    },
    dispose() {
      disposed = true
      detach()
    },
  }
}
