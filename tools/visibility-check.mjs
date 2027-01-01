// CPU reference for the GPU compactor. This module is loaded only by the
// development benchmark and is called strictly AFTER its timing window.
// Atomic appends have no ordering guarantee, so compare multisets, not rows.
const f32 = async (renderer, attr) => new Float32Array(await renderer.getArrayBufferAsync(attr))
const key = (m, i, c) => {
  let s = m.subarray(i * 16, i * 16 + 16).join(',')
  if (c) s += ':' + c.subarray(i * 4, i * 4 + 3).join(',')
  return s
}
function reference(bounds, planes, band, eye, occlusion) {
  const accepted = []
  for (let i = 0; i < bounds.length; i += 4) {
    const x = bounds[i],
      y = bounds[i + 1],
      z = bounds[i + 2],
      r = bounds[i + 3]
    let d = Infinity
    for (const p of planes) d = Math.min(d, p.x * x + p.y * y + p.z * z + p.w + r)
    if (band) {
      const dist = Math.hypot(x - eye.x, y - eye.y, z - eye.z)
      d = Math.min(d, dist - band.min, band.max - dist)
    }
    if (occlusion)
      for (let g = 0; g < occlusion.count; g++) {
        let covered = Infinity
        for (let j = 0; j < 5; j++) {
          const p = occlusion.planes[5 * g + j]
          covered = Math.min(covered, p.x * x + p.y * y + p.z * z + p.w - r)
        }
        d = Math.min(d, -covered)
      }
    // GPU plane coefficients and sphere coordinates use f32. Within this
    // narrow strip both results are valid at the maps' kilometre scale.
    accepted.push(d > 0.002 ? 1 : d < -0.002 ? -1 : 0)
  }
  return accepted
}

async function validate(renderer, b, mesh, n, planes, withColor, deep, eye) {
  const bounds = b.bounds.array.slice()
  const matrices = b.matrices.array.slice()
  if (b.shifts)
    for (let i = 0; i < b.bounds.count; i++) {
      const dy = b.shifts.array[b.colors.array[i * 4 + 3]]
      bounds[4 * i + 1] += dy
      matrices[16 * i + 13] += dy
    }
  const ref = reference(bounds, planes, b.band, eye, withColor ? b.occlusion : undefined)
  const min = ref.filter((x) => x === 1).length,
    max = ref.filter((x) => x !== -1).length
  if (n < min || n > max)
    throw Error(
      'Visibility ' +
        (withColor ? 'camera' : 'shadow') +
        ': ' +
        n +
        ' outside ' +
        min +
        '..' +
        max +
        ' / ' +
        ref.length,
    )
  if (!deep || n === 0) return
  const [models, colors] = await Promise.all([
    f32(renderer, mesh.instanceMatrix),
    withColor ? f32(renderer, mesh.instanceColor) : null,
  ])
  if (models.length !== 16 * ref.length || (colors && colors.length !== 4 * ref.length))
    throw Error('Unexpected storage alignment')
  const pool = new Map()
  for (let i = 0; i < ref.length; i++) {
    if (ref[i] === -1) continue
    const k = key(matrices, i, withColor ? b.colors.array : null)
    const item = pool.get(k) ?? { min: 0, max: 0 }
    item.max++
    if (ref[i] === 1) item.min++
    pool.set(k, item)
  }
  for (let i = 0; i < n; i++) {
    const k = key(models, i, colors)
    const item = pool.get(k)
    if (!item || item.max === 0)
      throw Error('Unexpected or duplicate instance in ' + (withColor ? 'view' : 'shadow') + ': ' + k)
    item.max--
    item.min--
  }
  for (const [k, item] of pool) if (item.min > 0) throw Error('Missing instance: ' + k)
}

export async function readVisibility(game, deep = false) {
  const v = game.scene.decor.visibility
  const totals = { batches: v.batches.length, draws: 0, testedInstances: 0, camera: 0, shadow: 0, triangles: 0 }
  await Promise.all(
    v.batches.map(async (b) => {
      const a = new Uint32Array(await game.renderer.getArrayBufferAsync(b.args))
      for (let i = 0; i < 10; i++)
        if (i !== 1 && i !== 6 && a[i] !== b.args.array[i]) throw Error('Corrupt indirect arguments')
      await validate(game.renderer, b, b.view, a[1], v.eye, true, deep, v.origin)
      if (b.caster) await validate(game.renderer, b, b.caster, a[6], v.light, false, deep, v.origin)
      else if (a[6] !== 0) throw Error('Unexpected shadow count')
      totals.draws += b.caster ? 2 : 1
      totals.testedInstances += b.bounds.count
      totals.camera += a[1]
      totals.shadow += a[6]
      totals.triangles += (a[0] * a[1] + a[5] * a[6]) / 3
    }),
  )
  return totals
}

export async function checkTurns(game) {
  const seen = []
  const { camera, scene, renderer } = game
  const bundle = scene.library.rocks
  const read = document.createElement('canvas')
  read.width = game.canvas.width
  read.height = game.canvas.height
  const copy = read.getContext('2d', { willReadFrequently: true })
  const pixels = async (enabled) => {
    bundle.isBundleGroup = enabled
    game.lens.render()
    await new Promise(requestAnimationFrame)
    game.lens.render()
    copy.drawImage(game.canvas, 0, 0)
    return copy.getImageData(0, 0, read.width, read.height).data
  }
  let peak = 0,
    mean = 0,
    frames = 0,
    over3 = 0,
    stablePeak = 0
  for (let i = 0; i < 5; i++) {
    camera.rotation.set(-0.17, i * 1.42, i * 0.07, 'YXZ')
    camera.position.x += scene.site.indoor ? 1 : 100
    camera.updateProjectionMatrix()
    scene.update(camera, 0)
    scene.cull(renderer)
    const counts = await readVisibility(game, true)
    seen.push(counts.camera)
    if (bundle.children.length) {
      // Run both render paths on the same GPU buffers. Do not advance
      // physics, camera, lighting or water between the two samples.
      const bundled = await pixels(true)
      const direct = await pixels(false)
      const repeat = await pixels(false)
      let error = 0,
        changed = 0
      for (let j = 0; j < direct.length; j++) {
        const d = Math.abs(bundled[j] - direct[j])
        error += d
        peak = Math.max(peak, d)
        stablePeak = Math.max(stablePeak, Math.abs(direct[j] - repeat[j]))
        if (d > 3) changed++
      }
      mean = Math.max(mean, error / direct.length)
      over3 = Math.max(over3, changed / direct.length)
      frames++
      bundle.isBundleGroup = true
    }
  }
  if (seen[0] > 0 && new Set(seen).size === 1) throw Error('Camera turns did not change visibility')
  // Measure edge rounding separately from changes over a visible area.
  if (over3 > 0.00001 || mean > 0.0002)
    throw Error('Render bundle pixel mismatch ' + JSON.stringify({ peak, over3, mean, stablePeak, frames }))
  return { camera: seen, bundlePixels: { peak, over3, mean, stablePeak, frames } }
}
