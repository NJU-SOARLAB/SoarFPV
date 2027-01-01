// Exercise the real browser Web Audio nodes with a deterministic time axis.
// Run against the development server. OUTPUT writes stereo, 48 kHz WAV clips.
import { chromium } from '@playwright/test'
import { browserOptions } from './browser.mjs'
import { writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const url = process.env.URL || 'http://127.0.0.1:8787/soarfpv/'
const browser = await chromium.launch(browserOptions())
const save = process.env.OUTPUT
try {
  const page = await browser.newPage()
  if (save) await mkdir(save, { recursive: true })
  await page.exposeFunction('sample', async (id, b64) => {
    if (!save || !/^[0-9a-z]+$/.test(id)) return
    const data = Buffer.from(b64, 'base64')
    const header = Buffer.alloc(44)
    header.write('RIFF')
    header.writeUInt32LE(36 + data.length, 4)
    header.write('WAVEfmt ', 8)
    header.writeUInt32LE(16, 16)
    header.writeUInt16LE(1, 20)
    header.writeUInt16LE(2, 22)
    header.writeUInt32LE(48000, 24)
    header.writeUInt32LE(192000, 28)
    header.writeUInt16LE(4, 32)
    header.writeUInt16LE(16, 34)
    header.write('data', 36)
    header.writeUInt32LE(data.length, 40)
    await writeFile(join(save, id + '.wav'), Buffer.concat([header, data]))
  })
  await page.goto(url)
  const levels = await page.evaluate(async (save) => {
    const { EngineSound } = await import('./src/view/sound.ts')
    const { fleet } = await import('./src/sim/fleet.ts')
    const results = []
    for (const f of fleet) {
      const rate = 48000,
        duration = 6.0
      const ctx = new OfflineAudioContext(2, rate * duration, rate)
      const sound = new EngineSound(ctx, f, f.guarded === true)
      const input = {
        rotor: 0,
        load: 1,
        phase: 'off',
        outside: false,
        distance: 0,
        airspeed: 0,
        stall: false,
        onGround: true,
      }
      sound.volume(1)
      sound.update(input)
      // Schedule state changes via offline render suspensions, so each
      // section uses the same real update() call as a frame in flight.
      const events = []
      for (let i = 0; i < 108; i++) {
        const t = 0.5 + i * 0.05
        events.push(
          ctx.suspend(t).then(() => {
            const phase = t < 0.9 ? 'check' : t < 1.9 ? 'start' : 'live'
            const up = Math.min(1, Math.max(0, (t - 1.9) / 2))
            const rpm =
              t < 0.9 ? 0 : f.kind === 'heli' ? Math.min(1, t - 0.9) : t < 1.9 ? (t - 0.9) * 0.16 : 0.16 + 0.71 * up
            const motion = [rpm, rpm * 0.94, rpm * 1.02, rpm * 0.978]
            if (f.tiltrotor) motion[2] *= 1 - up
            sound.update({
              ...input,
              phase,
              rotor: rpm,
              motors: motion,
              airspeed: up * 26,
              load: 1 + up,
              collective: up,
              gear: f.engine === 'jet' || f.engine === 'edf' ? Math.max(0, Math.min(1, 1 - (t - 2.6) / 1.6)) : 1,
              flap: t < 2.9 ? 0 : 0.7,
              onGround: t < 2.5,
              groundSpeed: up * 20,
              radialSpeed: t > 4.75 ? 14 : 0,
            })
            if (i === 98) sound.volume(0)
            return ctx.resume()
          }),
        )
      }
      const buffer = await ctx.startRendering()
      await Promise.all(events)
      const a = buffer.getChannelData(0),
        b = buffer.getChannelData(1)
      const rms = (from, to) => {
        let v = 0
        for (let k = Math.round(from * rate); k < Math.round(to * rate); k++) v += (a[k] ** 2 + b[k] ** 2) * 0.5
        return Math.sqrt(v / ((to - from) * rate))
      }
      let peak = 0
      const interleaved = new Int16Array(a.length * 2)
      for (let i = 0; i < a.length; i++) {
        peak = Math.max(peak, Math.abs(a[i]), Math.abs(b[i]))
        interleaved[i * 2] = a[i] * 32767
        interleaved[i * 2 + 1] = b[i] * 32767
      }
      if (save) {
        const bytes = new Uint8Array(interleaved.buffer)
        let binary = ''
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
        await window.sample(f.id, btoa(binary))
      }
      results.push({ id: f.id, off: rms(0, 0.45), low: rms(2.1, 2.4), full: rms(4, 5.2), muted: rms(5.85, 6), peak })
      sound.dispose()
    }
    return results
  }, !!save)
  console.table(levels)
  for (const { id, off, low, full, muted, peak } of levels) {
    assert.ok(off < 1e-6, id + ' leaked audio at rest')
    assert.ok(full > 0.002 && full > low, id + ' throttle did not change the output')
    assert.ok(muted < 1e-5, id + ' mute did not settle')
    assert.ok(peak < 1, id + ' clips')
  }
} finally {
  await browser.close()
}
