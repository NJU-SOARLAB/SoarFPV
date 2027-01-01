import type { Activity } from '../sim/mission'
import { clamp } from '../sim/math'

export const cues = { apron: 'Apron Lights', thermals: 'Thermals', apex: 'Late Apex', vector: 'Vector Shift' }
export type Cue = keyof typeof cues
export function soundtrack(mode?: Activity, selection: Cue | 'auto' = 'auto'): Cue {
  if (selection !== 'auto' && Object.hasOwn(cues, selection)) return selection
  if (!mode) return 'apron'
  if (mode === 'target' || mode === 'battle') return 'vector'
  return mode === 'trial' || mode === 'race' ? 'apex' : 'thermals'
}
type Voice = { source: AudioBufferSourceNode; volume: GainNode; cue: Cue }
export class Music {
  private voice?: Voice
  private pending?: { cue: Cue; controller: AbortController }
  private cached?: { cue: Cue; buffer: AudioBuffer }
  private master: GainNode
  private failed?: Cue
  private level = -1
  private target?: Cue
  constructor(
    private ctx: AudioContext,
    private change: () => void,
  ) {
    this.master = ctx.createGain()
    this.master.gain.value = 0
    this.master.connect(ctx.destination)
  }
  get playing() {
    return this.voice?.cue
  }
  get error() {
    return this.failed === this.target && !!this.failed
  }
  private ramp(node: GainNode, value: number, duration: number) {
    const now = this.ctx.currentTime
    const gain = node.gain
    gain.cancelScheduledValues(now)
    gain.setValueAtTime(gain.value, now)
    gain.linearRampToValueAtTime(value, now + duration)
  }
  private fade(duration: number) {
    const old = this.voice
    if (!old) return
    this.voice = undefined
    this.ramp(old.volume, 0, duration)
    old.source.stop(this.ctx.currentTime + duration + 0.02)
  }
  private async start(cue: Cue) {
    const controller = new AbortController()
    this.pending = { cue, controller }
    try {
      let buffer = this.cached?.cue === cue ? this.cached.buffer : null
      if (!buffer) {
        const file = await fetch('./music/' + cue + '.mp3', { signal: controller.signal, priority: 'low' })
        if (!file.ok) throw Error('Music unavailable')
        const bytes = await file.arrayBuffer()
        if (controller.signal.aborted) return
        buffer = await this.ctx.decodeAudioData(bytes)
      }
      if (controller.signal.aborted || this.ctx.state === 'closed') return
      // Keep only the lobby for the return trip. Level audio may be freed as
      // soon as the crossfade ends, even on long sessions with many maps.
      if (cue === 'apron') this.cached = { cue, buffer }
      const source = this.ctx.createBufferSource(),
        volume = this.ctx.createGain()
      source.buffer = buffer
      source.loop = true
      source.loopStart = 0
      source.loopEnd = buffer.duration
      volume.gain.value = 0
      source.connect(volume).connect(this.master)
      source.onended = () => {
        source.disconnect()
        volume.disconnect()
      }
      const fade = this.voice ? 1.15 : 0.45
      this.fade(fade)
      // Bring the opening figure into a typical short lobby visit. Looping
      // still covers the whole recording, including its sparse interlude.
      source.start(0, cue === 'apron' ? 16 : 0)
      this.ramp(volume, 1, fade)
      this.voice = { cue, source, volume }
    } catch {
      if (!controller.signal.aborted) {
        this.failed = cue
        this.fade(0.35)
      }
    } finally {
      if (this.pending?.controller === controller) {
        this.pending = undefined
        this.change()
      }
    }
  }
  update(cue: Cue, level: number) {
    const v = clamp(level)
    if (v !== this.level) {
      this.level = v
      this.ramp(this.master, v, v === 0 ? 0.06 : 0.31)
    }
    if (this.target !== cue || v === 0) {
      this.pending?.controller.abort()
      this.pending = undefined
      this.target = cue
      this.failed = undefined
    }
    if (v === 0) return
    if (this.voice?.cue !== cue && !this.pending && this.failed !== cue) void this.start(cue)
  }
  retry() {
    this.failed = undefined
  }
  dispose() {
    this.pending?.controller.abort()
    this.pending = undefined
    this.cached = undefined
    this.fade(0.02)
    this.master.disconnect()
  }
}
