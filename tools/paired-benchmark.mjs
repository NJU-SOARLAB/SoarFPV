// Compare browser scheduling at one site at a time, with a fresh browser
// process for every run. Swap order on alternating maps. Keep every run.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'

const engine = fileURLToPath(new URL('./benchmark.mjs', import.meta.url))
const sites = process.argv.slice(2)
if (!sites.length) sites.push('hangar', 'garage', 'field', 'sierra', 'canyon', 'islands', 'docks', 'metro')
const out = resolve(process.env.OUTPUT || 'build/paired.json')
const temp = await mkdtemp(join(tmpdir(), 'soarfpv-'))
const file = join(temp, 'run.json')
const runs = []

// Optional Linux PSI readings describe host contention at the boundaries.
// Other platforms leave them null. These samples never change run selection.
async function pressure() {
  if (process.platform !== 'linux') return null
  try {
    const raw = await readFile('/proc/pressure/cpu', 'utf8')
    const m = raw.match(/^some avg10=([0-9.]+)/)
    return m ? Number(m[1]) : null
  } catch {
    return null
  }
}

try {
  await mkdir(dirname(out), { recursive: true })
  for (const [index, site] of sites.entries()) {
    for (const unpaced of index % 2 ? [true, false] : [false, true]) {
      const check = await pressure()
      const child = spawn(process.execPath, [engine, site], {
        env: { ...process.env, OUTPUT: file, FRAMES: process.env.FRAMES || '240', UNPACED: unpaced ? '1' : '0' },
        stdio: ['ignore', 'inherit', 'inherit'],
      })
      const [code] = await once(child, 'exit')
      if (code !== 0) throw Error('Failed to benchmark ' + site)
      const sample = JSON.parse(await readFile(file, 'utf8'))
      if (sample.runs.length !== 1 || sample.runs[0].site !== site || sample.unpaced !== unpaced)
        throw Error('Unexpected result for ' + site)
      runs.push({ browser: sample.browser, unpaced, cpuPsiAvg10: [check, await pressure()], ...sample.runs[0] })
      await writeFile(out, JSON.stringify({ runs }, null, 2) + '\n')
    }
  }
} finally {
  await rm(temp, { recursive: true, force: true })
}
