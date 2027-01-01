// Runs against the dev server. Each shot is a deterministic flight from
// tools/sorties.mjs. Browser screenshots include the real HUD and vehicle.
// The video clock and wall-clock performance measurements are independent.
import { chromium } from '@playwright/test'
import { browserOptions } from './browser.mjs'
import { sorties } from './sorties.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, writeFile, readFile, rename, rm, access } from 'node:fs/promises'
import { resolve, join } from 'node:path'
const dir = resolve(process.env.OUTPUT || 'build/flight')
const args = process.argv.slice(2)
const url = process.env.URL || 'http://127.0.0.1:8787/soarfpv/'
const stills = args.includes('--stills')
const resume = args.includes('--resume')
const fps = Number(process.env.FPS || 60)
const width = Number(process.env.WIDTH || 1920),
  height = Number(process.env.HEIGHT || 1080)
if (![30, 60].includes(fps)) throw Error('Set FPS to 30 or 60')
if (![width, height].every((n) => Number.isSafeInteger(n) && n >= 360 && n % 2 === 0))
  throw Error('Invalid capture size')
const ids = args.filter((x) => !x.startsWith('--'))
const shots = sorties.filter((s) => !ids.length || ids.includes(s.id))
if (!shots.length) throw Error('No matching sortie')
await mkdir(dir, { recursive: true })

const ff = (...flags) =>
  spawn('ffmpeg', ['-loglevel', 'error', '-y', ...flags], { stdio: ['pipe', 'ignore', 'inherit'] })
const finished = async (child) => {
  const [code] = await once(child, 'exit')
  if (code !== 0) throw Error('FFmpeg exited ' + code)
}
const present = async (path) =>
  access(path).then(
    () => true,
    () => false,
  )
const locale = process.env.LOCALE || 'zh-CN'
const profile = (shot) => JSON.stringify({ width, height, fps, locale, shot })
const browser = await chromium.launch(browserOptions())
try {
  for (const shot of shots) {
    const target = join(dir, shot.id)
    if (
      resume &&
      !stills &&
      (await present(target + '.mp4')) &&
      (await present(target + '.pcm')) &&
      (await readFile(target + '.profile', 'utf8').catch(() => '')) === profile(shot)
    )
      continue
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
      locale,
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 600))
    })
    const count = Math.round(fps * shot.duration),
      pick = Math.min(count - 1, Math.round(fps * shot.still))
    let enc
    try {
      await page.goto(url)
      await page.evaluate(
        async ({ shot, fps }) => {
          const { Game } = await import('./src/view/game.ts')
          const { requestGpu } = await import('./src/view/gpu.ts')
          const { Inputs } = await import('./src/sim/input.ts')
          const { frameById } = await import('./src/sim/fleet.ts')
          const { Site } = await import('./src/world/site.ts')
          const { loadTerrain } = await import('./src/world/load.ts')
          const { placeById } = await import('./src/world/terrain.ts')
          const { prefs } = await import('./src/ui/common.ts')
          const { pilot, position } = await import('./tools/sorties.mjs')
          const { EngineSound } = await import('./src/view/sound.ts')
          const place = placeById(shot.map),
            frame = frameById(shot.type)
          Object.assign(prefs, {
            quality: 'high',
            frame: frame.id,
            place: place.id,
            camera: shot.camera || 'chase',
            mode: shot.mode || 'free',
            air: !shot.cold,
            assist: !['roll', 'inverted'].includes(shot.id),
            airflow: !!shot.weather,
            vario: true,
            tilt: shot.mount ?? null,
            hud: true,
            rates: 100,
            muted: false,
            fps: false,
            volume: 70,
          })
          const device = await requestGpu()
          await loadTerrain(place)
          const site = new Site(place, frame),
            controls = new Inputs()
          if (shot.weather) site.air.configure(shot.weather)
          controls.device = 'keyboard'
          const game = new Game(device, site, controls, prefs.mode)
          position(game.ship, shot)
          await game.launch()
          cancelAnimationFrame(game.frameHandle)
          game.renderer.frameAutoUpdate = false
          await document.fonts.ready
          let t = 0,
            events = [],
            input
          const signals = []
          controls.read = () => {
            controls.firing = shot.id === 'pad' && t >= 0.55 && t <= 1.03
            return Object.assign(controls.stick, pilot(game.ship, shot, t))
          }
          // Collect the exact inputs to the engine graph. There is no microphone,
          // soundtrack, network audio or capture of the user's other windows.
          game.audio = {
            volume: () => {},
            event: (e) => events.push(e),
            update: (state) => {
              input = structuredClone(state)
            },
            dispose: () => {},
          }
          window.advance = async (index, skip) => {
            t = index / fps
            if (shot.orbit && t <= shot.orbit + 1 / fps) {
              // Orbit with the chase camera's mouse-look controls during
              // the servo check. Release the camera before the takeoff roll.
              const u = Math.min(1, t / shot.orbit)
              game.camera.holding = u < 1
              game.camera.freeX = 2.46 * (1 - u * u * (3 - 2 * u))
              game.camera.freeY = 0.11 * (1 - u) + 0.18 * Math.sin(Math.PI * u)
            }
            if (skip) {
              const now = 1000 + (index * 1000) / fps
              game.fly(game.last ? (now - game.last) / 1000 : 0)
              game.last = now
            } else {
              if (game.frames.busy) await game.frames.next
              game.renderer.updateFrame(1 / fps)
              game.loop(1000 + (index * 1000) / fps)
              cancelAnimationFrame(game.frameHandle)
              await device.queue.onSubmittedWorkDone()
            }
            if (game.paused || game.ship.fault) throw Error(shot.id + ' at ' + t + ' ' + game.ship.fault)
            signals.push({ state: input, events })
            events = []
          }
          window.waitForScenery = () => game.scene.library.stream.ready()
          window.renderSound = async () => {
            const rate = 48000
            const ctx = new OfflineAudioContext(2, Math.round((signals.length * rate) / fps), rate)
            const sound = new EngineSound(ctx, frame, site.indoor)
            sound.volume(0.7)
            const apply = ({ state, events }) => {
              for (const e of events) sound.event(e)
              sound.update(state)
            }
            apply(signals[0])
            const jobs = []
            for (let i = 1; i < signals.length; i++)
              jobs.push(
                ctx.suspend(i / fps).then(() => {
                  apply(signals[i])
                  return ctx.resume()
                }),
              )
            const audio = await ctx.startRendering()
            await Promise.all(jobs)
            const pcm = new Int16Array(audio.length * 2)
            for (let k = 0; k < 2; k++) {
              const data = audio.getChannelData(k)
              for (let i = 0; i < data.length; i++)
                pcm[i * 2 + k] = Math.round(Math.max(-1, Math.min(1, data[i])) * 32767)
            }
            const bytes = new Uint8Array(pcm.buffer)
            let bin = ''
            for (let k = 0; k < bytes.length; k += 32768) bin += String.fromCharCode(...bytes.subarray(k, k + 32768))
            return {
              pcm: btoa(bin),
              events: signals.flatMap((x) => x.events),
              targets: game.mission?.index,
              distance: game.ship.distance,
            }
          }
          window.stopShot = () => game.dispose()
        },
        { shot, fps },
      )
      console.log(shot.id, 'ready')
      if (!stills) {
        enc = ff(
          '-f',
          'image2pipe',
          '-framerate',
          String(fps),
          '-vcodec',
          'mjpeg',
          '-i',
          'pipe:0',
          '-an',
          '-c:v',
          'libx264',
          '-preset',
          'fast',
          '-crf',
          '16',
          '-threads',
          '6',
          '-pix_fmt',
          'yuv420p',
          '-colorspace',
          'bt709',
          '-color_primaries',
          'bt709',
          '-color_trc',
          'bt709',
          '-vf',
          'scale=in_range=full:out_range=tv:out_color_matrix=bt709',
          target + '-silent.mp4',
        )
      }
      const done = enc ? finished(enc) : null
      if (stills) {
        await page.evaluate(async (pick) => {
          // Two eight-sample jitter cycles plus the requested exposure.
          // Match the reel's clock and retain motion in the last frames.
          const first = Math.max(0, pick - 16)
          for (let i = 0; i < first; i++) await window.advance(i, true)
          await window.waitForScenery()
          for (let i = first; i <= pick; i++) await window.advance(i, false)
        }, pick)
        await page.screenshot({ path: target + '.png' })
      } else {
        for (let i = 0; i < count; i++) {
          await page.evaluate((i) => window.advance(i, false), i)
          if (errors.length) throw Error(errors.join('\n'))
          if (i === pick) await page.screenshot({ path: target + '.png' })
          const data = await page.screenshot({ type: 'jpeg', quality: 96 })
          if (!enc.stdin.write(data)) await once(enc.stdin, 'drain')
        }
        enc.stdin.end()
        await done
        enc = undefined
        const { pcm, ...stats } = await page.evaluate(() => window.renderSound())
        // Fade each edge in linear PCM. The complete reel encodes the PCM
        // as a single track so AAC priming never accumulates between shots.
        const sound = Buffer.from(pcm, 'base64')
        const frames = sound.length / 4
        if (frames !== Math.round(shot.duration * 48000)) throw Error('Audio clock drift ' + shot.id)
        for (let i = 0; i < frames; i++) {
          const gain = Math.min(1, i / (0.045 * 48000), (frames - 1 - i) / (0.1 * 48000))
          if (gain >= 1) continue
          for (const pos of [i * 4, i * 4 + 2]) sound.writeInt16LE(Math.round(sound.readInt16LE(pos) * gain), pos)
        }
        await writeFile(target + '.pcm', sound)
        const mux = ff(
          '-i',
          target + '-silent.mp4',
          '-f',
          's16le',
          '-ar',
          '48000',
          '-ac',
          '2',
          '-i',
          'pipe:0',
          '-c:v',
          'copy',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-movflags',
          '+faststart',
          target + '-av.mp4',
        )
        const muxed = finished(mux)
        mux.stdin.end(sound)
        await muxed
        if (errors.length) throw Error(errors.join('\n'))
        await rename(target + '-av.mp4', target + '.mp4')
        await writeFile(target + '.profile', profile(shot))
        await rm(target + '-silent.mp4')
        console.log(shot.id, JSON.stringify(stats))
      }
      if (errors.length) throw Error(errors.join('\n'))
      await page.evaluate(() => window.stopShot())
    } finally {
      enc?.kill()
      await page.close()
    }
  }
} finally {
  await browser.close()
}
if (!stills && shots.length === sorties.length) {
  const list = join(dir, 'shots.txt')
  const chapterFile = join(dir, 'chapters.txt')
  const pcm = []
  let offset = 0
  let chapters = ';FFMETADATA1\ntitle=SoarFPV\n'
  for (const s of shots) {
    const next = offset + Math.round(1000 * s.duration)
    chapters +=
      '[CHAPTER]\nTIMEBASE=1/1000\nSTART=' +
      offset +
      '\nEND=' +
      next +
      '\ntitle=' +
      s.type +
      ' · ' +
      s.map +
      ' / ' +
      s.id +
      '\n'
    const bytes = await readFile(join(dir, s.id + '.pcm'))
    if (bytes.length !== Math.round(48000 * s.duration) * 4) throw Error('Invalid PCM length for ' + s.id)
    pcm.push(bytes)
    offset = next
  }
  await writeFile(chapterFile, chapters)
  await writeFile(list, shots.map((s) => "file '" + s.id + ".mp4'\nduration " + s.duration).join('\n') + '\n')
  // Keep each video's zero PTS. The concat input may report an earlier
  // start for a discarded, primed audio packet.
  const film = ff(
    '-copyts',
    '-f',
    'concat',
    '-safe',
    '1',
    '-i',
    list,
    '-f',
    's16le',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-i',
    'pipe:0',
    '-f',
    'ffmetadata',
    '-i',
    chapterFile,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-map_metadata',
    '2',
    '-map_chapters',
    '2',
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    join(dir, 'SoarFPV-av.mp4'),
  )
  const done = finished(film)
  film.stdin.end(Buffer.concat(pcm))
  await done
  await rename(join(dir, 'SoarFPV-av.mp4'), join(dir, 'SoarFPV.mp4'))
  console.log('Wrote ' + offset / 1000 + ' s · ' + fps + ' fps · ' + width + '×' + height + ' to ' + dir)
}
