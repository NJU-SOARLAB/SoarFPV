// Run the desktop survey using a fresh Chromium process for each cell.
// Alternate resolution order between sites. Rendering to a texture bypasses
// presentation. Keep those throughput results separate from window runs.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const engine = fileURLToPath(new URL('./benchmark.mjs', import.meta.url))
const sites = process.argv.slice(2)
if (sites.includes('--help')) {
  console.log(
    'Run npm run dev, then npm run bench:sites -- [hangar field ...]\n' +
      'Default is the eight-site scripted survey at 1440p and 2160p with native Ultra and 210 frames.\n' +
      'Use FRAME=cirrus FORECAST=cumulus FLOW=1 for an integrated glide over meadow with the airflow HUD.\n' +
      'Use FORECAST=calm for a still-air control and separate OUTPUT directories for each run.\n' +
      'Use UNPACED=0 for normal browser pacing. FRAME_TARGET=canvas or texture limits the scope.\n' +
      'Use OUTPUT=build/benchmarks for the result directory, HEIGHT=1440 or 2160 for one resolution.\n' +
      'See docs/webgpu.md for environment, profile settings and interpretation.',
  )
  process.exit(0)
}
if (!['0', '1'].includes(process.env.FLOW ?? '0')) throw Error('FLOW must be 0 or 1')
const live = !!(process.env.FRAME || process.env.FORECAST || process.env.FLOW === '1')
if (!sites.length)
  sites.push(...(live ? ['meadow'] : ['hangar', 'field', 'garage', 'sierra', 'docks', 'islands', 'canyon', 'metro']))
if (sites.some((s) => !/^[a-z]+$/.test(s)) || new Set(sites).size !== sites.length)
  throw Error('Expected separate site IDs')
const out = resolve(process.env.OUTPUT || 'build/benchmarks')
const targets = process.env.FRAME_TARGET ? [process.env.FRAME_TARGET] : ['canvas', 'texture']
const heights = process.env.HEIGHT ? [Number(process.env.HEIGHT)] : [1440, 2160]
if (targets.some((t) => !['canvas', 'texture'].includes(t)) || heights.some((h) => ![1440, 2160].includes(h)))
  throw Error('Expected canvas or texture and HEIGHT=1440 or 2160')
const unpaced = process.env.UNPACED ?? '1'
if (!['0', '1'].includes(unpaced)) throw Error('UNPACED must be 0 or 1')
for (const target of targets) {
  const dir = join(out, target)
  await mkdir(dir, { recursive: true })
  const results = []
  for (const [index, site] of sites.entries()) {
    for (const height of index % 2 ? heights.toReversed() : heights) {
      const file = join(dir, site + '-' + height + '.json')
      const temp = file + '.' + process.pid + '.tmp'
      const width = (height * 16) / 9
      const child = spawn(process.execPath, [engine, site], {
        env: {
          ...process.env,
          OUTPUT: temp,
          HEIGHT: String(height),
          WIDTH: String(width),
          UNPACED: unpaced,
          FRAME_TARGET: target,
          CAMERA: 'fpv',
          ROLL_DPS: live ? '0' : '180',
          FRAMES: process.env.FRAMES ?? '210',
          SAMPLE_EVERY: '4',
          PROFILE: '1',
          GPU_PASSES: '1',
          TEMPORAL: '1',
          UPSCALE: 'native',
          SHUTTER: '18',
        },
        stdio: ['ignore', 'ignore', 'inherit'],
      })
      const [exit] = await once(child, 'exit')
      if (exit !== 0) throw Error('Failed to measure ' + file)
      const sample = JSON.parse(await readFile(temp, 'utf8'))
      const r = sample.runs[0]
      const result = target === 'canvas' ? r.completedFps : r.completedPerSecond
      if (
        sample.runs.length !== 1 ||
        sample.frameTarget !== target ||
        r.frameTarget !== target ||
        r.site !== site ||
        r.height !== height ||
        r.width !== width ||
        !r.profile ||
        (live &&
          (!r.flight ||
            r.flight.frames !== r.cycles ||
            r.flight.steps !== r.cycles * 2 ||
            r.flight.forecast !== (process.env.FORECAST ?? 'calm') ||
            r.flight.airflow !== (process.env.FLOW === '1') ||
            (process.env.FRAME && r.frame !== process.env.FRAME))) ||
        !r.pipeline?.hud ||
        r.adapter?.isFallbackAdapter ||
        r.pipeline?.samples !== 4 ||
        !r.pipeline.internal?.temporal ||
        r.pipeline.internal.scale !== 1 ||
        !Number.isFinite(result) ||
        result <= 0
      )
        throw Error('Incomplete Ultra result for ' + file)
      const passes = r.gpuPasses
      if (!passes?.supported) console.warn('GPU timestamps unavailable: ' + site)
      else if (
        passes.missing ||
        passes.completeFrames !== r.gpuSamples ||
        r.gpuSamples !== Math.ceil(r.cycles / r.sampleEvery)
      )
        console.warn('Incomplete GPU timing coverage: ' + site)
      await rename(temp, file)
      results.push(r)
      console.log(
        site,
        width + '×' + height,
        result,
        target === 'canvas' ? 'canvas FPS' : 'offscreen frames/s',
        'P95',
        r.frameMs.p95 + 'ms',
        'CPU',
        r.cpuMs.p50 + 'ms',
        'GPU',
        r.gpuMs.p50 === null ? 'n/a' : r.gpuMs.p50 + 'ms',
        'Renderer',
        r.profile.rendererMiB.max + 'MiB',
      )
      await writeFile(join(out, target + '.json'), JSON.stringify({ ...sample, runs: results }, null, 2) + '\n')
    }
  }
}
