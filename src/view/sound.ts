import { varioCue } from '../sim/telemetry'
import { isTiltrotor, type Frame } from '../sim/fleet'
import { clamp } from '../sim/math'
import type { Phase } from '../sim/flight'

// Fundamental and first harmonic for each prop, then the two front shafts.
// The aft rotor stops in cruise and its channels must be completely silent.
const tiltChannels = [0, 1, 2, 0, 1, 2, 0, 1]
const tiltHarmonics = [1, 1, 1, 2, 2, 2, 0.5, 0.5]
const tiltLevels = [0.091, 0.087, 0.075, 0.044, 0.043, 0.034, 0.036, 0.035]

interface Voice {
  osc: OscillatorNode
  gain: GainNode
}
interface Air {
  src: AudioBufferSourceNode
  filter: BiquadFilterNode
  gain: GainNode
}

export function bladeFrequency(f: Frame, rpm: number) {
  return f.kind === 'heli'
    ? (rpm * 2) / 60
    : f.kind === 'quad'
      ? (rpm * (f.propCount ?? 3)) / 60
      : f.engine === 'jet'
        ? rpm / 60
        : f.engine === 'edf'
          ? (rpm * 12) / 60
          : (rpm * 2) / 60
}
export function doppler(radialSpeed: number) {
  // Positive distance derivative is recession. Limit extreme game camera
  // teleports and avoid an artificial pitch jump on view changes.
  return 343 / (343 + clamp(radialSpeed, -125, 125))
}
export type SonicState = {
  phase: Phase
  rotor: number
  motors?: number[]
  airspeed: number
  load: number
  distance: number
  outside: boolean
  stall: boolean
  radialSpeed?: number
  groundSpeed?: number
  touchdown?: number
  vario?: number
  onGround?: boolean
  collective?: number
  flap?: number
  gear?: number
}

// Audio-rate oscillators run independently of display refresh. Frame updates
// steer their frequency and gain continuously, including each differential RPM.
export class EngineSound {
  private voices: Voice[] = []
  private noise: AudioBuffer
  private wind: Air
  private wash: Air
  private intake: Air
  private wheels?: Air
  private slap?: GainNode
  private airLoss: BiquadFilterNode
  private lastVolume = -1
  private lastEngineVolume = 1
  private propulsion: GainNode
  private grounded = true
  private flap = 0
  private gear?: number
  private readonly dirtyAir: OscillatorNode
  private readonly washDepth: GainNode
  private master: GainNode
  private delay: DelayNode
  private mix: GainNode
  private compressor: DynamicsCompressorNode
  private limiter: WaveShaperNode
  private engine: StereoPannerNode
  private lastPhase: Phase = 'off'
  private warning = 0
  private nextVario = 0
  private alive = true
  constructor(
    private ctx: AudioContext,
    readonly f: Frame,
    inside: boolean,
  ) {
    const master = (this.master = ctx.createGain())
    master.gain.value = 0
    this.compressor = ctx.createDynamicsCompressor()
    this.compressor.threshold.value = -14
    this.compressor.knee.value = 14
    this.compressor.ratio.value = 5
    this.compressor.attack.value = 0.006
    // Keep headroom for simultaneous engine, contact and arena transients.
    // Linear below the knee, then progressively soften the largest peaks.
    this.limiter = ctx.createWaveShaper()
    this.limiter.curve = Float32Array.from({ length: 2049 }, (_, i) => {
      const x = i / 1024 - 1,
        a = Math.abs(x)
      return a <= 0.68 ? x : Math.sign(x) * (0.68 + 0.3 * Math.tanh((a - 0.68) / 0.3))
    })
    master.connect(this.compressor).connect(this.limiter).connect(ctx.destination)
    this.mix = ctx.createGain()
    this.mix.connect(master)
    this.engine = ctx.createStereoPanner()
    this.airLoss = ctx.createBiquadFilter()
    this.airLoss.frequency.value = 19000
    this.airLoss.Q.value = 0.47
    // The continuous motor and wind loop has its own fader. Switching,
    // gate cues, hits and stall warnings feed the main mix directly.
    this.propulsion = ctx.createGain()
    this.engine.connect(this.airLoss).connect(this.propulsion).connect(this.mix)
    this.delay = ctx.createDelay(0.3)
    this.delay.delayTime.value = inside ? 0.071 : 0.168
    const refl = ctx.createGain()
    refl.gain.value = inside ? 0.18 : 0.036
    const roof = ctx.createBiquadFilter()
    roof.frequency.value = 2000
    this.mix.connect(this.delay).connect(roof).connect(refl).connect(master)
    this.noise = ctx.createBuffer(2, ctx.sampleRate * 3, ctx.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const n = this.noise.getChannelData(ch)
      for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1
    }
    this.wind = this.air(this.propulsion, 'lowpass')
    this.intake = this.air(this.engine, 'bandpass')
    this.wash = this.air(this.engine, 'lowpass')
    this.wash.src.playbackRate.value = 0.734
    if (f.kind === 'wing') this.wheels = this.air(this.engine, 'lowpass')
    // A slow modulation of the intake models irregular turbulent loading.
    // Modulation goes to the filter, never straight to the loudspeaker.
    this.dirtyAir = ctx.createOscillator()
    this.washDepth = ctx.createGain()
    this.washDepth.gain.value = 0
    this.dirtyAir.connect(this.washDepth).connect(this.intake.filter.frequency)
    this.dirtyAir.start()
    for (let i = 0; i < 8; i++) {
      const osc = ctx.createOscillator(),
        gain = ctx.createGain()
      gain.gain.value = 0
      osc.type = f.kind === 'quad' && i < 4 ? 'triangle' : i === 1 ? 'triangle' : 'sine'
      osc.connect(gain)
      if (f.kind === 'quad' || isTiltrotor(f)) {
        const pan = ctx.createStereoPanner()
        pan.pan.value = isTiltrotor(f) ? [-0.49, 0.49, 0][tiltChannels[i]] : i % 2 ? 0.42 : -0.42
        gain.connect(pan).connect(this.engine)
      } else gain.connect(this.engine)
      osc.start()
      this.voices.push({ osc, gain })
    }
    if (f.kind === 'heli') {
      // Main-rotor passage modulates broadband rotor wash, so blade slap
      // remains audible even when small speakers cannot reproduce the bass.
      const mod = (this.slap = ctx.createGain())
      mod.gain.value = 0
      const pulse = ctx.createWaveShaper()
      pulse.curve = Float32Array.from({ length: 513 }, (_, i) => Math.max(0, i / 256 - 1) ** 6)
      this.voices[0].osc.connect(pulse).connect(mod).connect(this.wash.gain.gain)
    }
  }
  private air(out: AudioNode, type: BiquadFilterType) {
    const { ctx } = this
    const src = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      gain = ctx.createGain()
    src.buffer = this.noise
    src.loop = true
    filter.type = type
    filter.Q.value = 0.53
    gain.gain.value = 0
    src.connect(filter).connect(gain).connect(out)
    src.start()
    return { src, filter, gain }
  }
  volume(v: number, engine = this.lastEngineVolume) {
    if (engine !== this.lastEngineVolume) {
      this.lastEngineVolume = engine
      this.propulsion.gain.setTargetAtTime(clamp(engine), this.ctx.currentTime, 0.025)
    }
    if (v === this.lastVolume) return
    this.lastVolume = v
    this.master.gain.setTargetAtTime(clamp(v) * 0.88, this.ctx.currentTime, 0.025)
  }
  // Spatialised short events for opponents. Horizontal angle and distance
  // are measured in the listener's camera, including in chase view.
  remoteShot(pan: number, dist: number) {
    if (!this.alive || dist > 230) return
    const ctx = this.ctx,
      at = ctx.currentTime + Math.min(dist / 343, 0.35)
    const out = ctx.createStereoPanner()
    out.pan.value = clamp(pan, -1, 1)
    out.connect(this.mix)
    const pulse = this.air(out, 'bandpass')
    pulse.filter.Q.value = 3.5
    pulse.filter.frequency.setValueAtTime(2400, at)
    pulse.filter.frequency.exponentialRampToValueAtTime(134, at + 0.18)
    pulse.gain.gain.setValueAtTime(0.0001, at)
    pulse.gain.gain.linearRampToValueAtTime(0.57 / (1 + dist * 0.042), at + 0.004)
    pulse.gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.23)
    pulse.src.stop(at + 0.24)
    pulse.src.onended = () => out.disconnect()
  }
  private chirp(from: number, to: number, time: number, level: number, delay = 0, type: OscillatorType = 'sine') {
    const { ctx } = this
    const t = ctx.currentTime + delay
    const osc = ctx.createOscillator(),
      gain = ctx.createGain()
    osc.type = type
    osc.connect(gain).connect(this.mix)
    osc.frequency.setValueAtTime(from, t)
    osc.frequency.exponentialRampToValueAtTime(to, t + time)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(level, t + 0.006)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + time)
    osc.start(t)
    osc.stop(t + time + 0.012)
  }
  private burst(cutoff: number, seconds: number, level: number) {
    const air = this.air(this.mix, 'lowpass'),
      t = this.ctx.currentTime
    air.filter.frequency.setValueAtTime(cutoff, t)
    air.filter.frequency.exponentialRampToValueAtTime(90, t + seconds)
    air.gain.gain.setValueAtTime(level, t)
    air.gain.gain.exponentialRampToValueAtTime(0.001, t + seconds)
    air.src.stop(t + seconds)
  }
  event(type: 'shot' | 'hit' | 'impact' | 'gate' | 'ready' | 'switch' | 'damage') {
    if (!this.alive) return
    if (type === 'shot') {
      this.chirp(1280, 130, 0.19, 0.32, 0, 'triangle')
      this.burst(3700, 0.085, 0.28)
    }
    if (type === 'hit') {
      this.chirp(1760, 712, 0.11, 0.26)
      this.burst(3100, 0.15, 0.27)
    }
    if (type === 'impact' || type === 'damage') {
      const size = type === 'impact' ? 1 : 0.43
      this.chirp(153, 27, 0.52, 0.67 * size, 0, 'triangle')
      this.burst(8000, 0.79, 0.99 * size)
    }
    if (type === 'gate') this.chirp(810, 1860, 0.22, 0.19)
    if (type === 'ready') this.chirp(1410, 1400, 0.17, 0.2)
    if (type === 'switch') this.burst(3200, 0.053, 0.28)
  }
  update(s: SonicState) {
    const { ctx, f } = this
    const t = ctx.currentTime
    if (
      s.vario !== undefined &&
      t >= this.nextVario &&
      f.kind === 'wing' &&
      f.sailplane &&
      !s.onGround &&
      s.rotor < 0.07 &&
      s.phase !== 'crashed'
    ) {
      const cue = varioCue(s.vario)
      if (cue) {
        this.chirp(cue.frequency, cue.frequency, cue.duration, 0.149)
        this.nextVario = t + cue.period
      }
    }
    if (this.lastPhase !== s.phase) {
      if (s.phase === 'check') {
        this.chirp(1840, 1780, 0.1, 0.21)
        this.chirp(1840, 1780, 0.1, 0.21, 0.15)
      }
      if (s.phase === 'start') {
        if (f.kind === 'wing' && f.engine === 'jet') this.burst(650, 0.41, 0.47)
        else this.chirp(620, 1130, 0.29, 0.18)
      }
      if (s.phase === 'live') this.event('ready')
      if (s.phase === 'crashed') this.event('impact')
      this.lastPhase = s.phase
    }
    if (s.onGround && !this.grounded && s.phase !== 'crashed') {
      const impulse = clamp(Math.abs(s.touchdown ?? 0) * 0.24, 0.07, 0.85)
      this.burst(350, 0.143, impulse)
      if (f.kind === 'wing' && (s.groundSpeed ?? 0) > 5) this.chirp(510, 1480, 0.084, 0.17 * impulse)
    }
    this.grounded = !!s.onGround
    if (s.gear !== undefined) {
      const wasMoving = this.gear !== undefined && this.gear > 0 && this.gear < 1
      const moving = s.gear > 0 && s.gear < 1
      if (!wasMoving && moving) this.chirp(178, 590, 0.82, 0.035, 0.03, 'triangle')
      if (wasMoving && !moving) {
        this.burst(583, 0.17, 0.34)
        this.chirp(210, 112, 0.096, 0.13)
      }
      this.gear = s.gear
    }
    if (f.kind === 'wing' && s.flap !== undefined) {
      if (this.flap < 0.05 && s.flap >= 0.05) this.chirp(350, 530, 0.39, 0.041, 0.008, 'triangle')
      if (this.flap > 0.95 && s.flap <= 0.95) this.chirp(510, 353, 0.39, 0.039, 0.008, 'triangle')
      this.flap = s.flap
    }
    if (s.stall && t - this.warning > 0.68) {
      this.chirp(550, 525, 0.32, 0.22, 0, 'triangle')
      this.warning = t
    }
    const rpm = s.rotor * f.maxRPM
    const audible = clamp(s.rotor * 24)
    const prop = f.kind === 'wing' && f.engine === 'prop'
    const jet = f.kind === 'wing' && f.engine === 'jet'
    const edf = f.kind === 'wing' && f.engine === 'edf'
    const governorLoad =
      f.kind === 'heli' ? 0.31 + 0.54 * clamp(Math.abs(s.collective ?? 0)) + 0.075 * clamp(Math.abs(s.load)) : 1
    const gain =
      audible * (0.19 + 0.81 * s.rotor) * (s.outside ? 1.15 : 1) * Math.min(1, 7 / (s.distance + 1)) * governorLoad
    const shift = doppler(s.radialSpeed ?? 0)
    const freq = bladeFrequency(f, rpm)
    const loading = clamp(Math.abs(s.load) * 0.39 + 0.4 * Math.abs(s.collective ?? 0))
    const set = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, 0.031)
    const tilt = isTiltrotor(f)
    this.voices.forEach(({ osc, gain: source }, i) => {
      const q = f.kind === 'quad',
        rotor = f.kind === 'heli'
      const turn = s.motors?.[tilt ? tiltChannels[i] : i % 4] ?? s.rotor
      const base = q || tilt ? bladeFrequency(f, turn * f.maxRPM) : freq
      const multiples = tilt
        ? tiltHarmonics[i]
        : q
          ? i < 4
            ? 1
            : i < 6
              ? 1 / 3
              : 2
          : rotor
            ? [1, 0.5, 2, 3, 4.7, 5, 9.4, 12][i]
            : prop
              ? [1, 0.5, 2, 3, 4, 5, 7, 9][i]
              : edf
                ? [1, 1.009, 1 / 12, 1 / 6, 0.25, 0.5, 2 / 3, 5 / 12][i]
                : [1, 1.012, 0.5, 0.25, 0.125, 1.5, 2, 3][i]
      const hz = base * shift * multiples * (1 + i * 0.0018 + Math.sin(t * 8.4 + i) * 0.0011)
      const level = tilt
        ? tiltLevels[i]
        : q
          ? [0.07, 0.063, 0.069, 0.057, 0.054, 0.051, 0.023, 0.022][i]
          : rotor
            ? [0.235, 0.102, 0.15, 0.098, 0.07, 0.056, 0.033, 0.019][i]
            : prop
              ? [0.142, 0.074, 0.073, 0.046, 0.036, 0.028, 0.023, 0.019][i]
              : edf
                ? [0.037, 0.014, 0.074, 0.065, 0.041, 0.032, 0.015, 0.024][i]
                : [0.045, 0.014, 0.018, 0.021, 0.018, 0.013, 0.009, 0.011][i]
      set(osc.frequency, clamp(hz, 12, 8200))
      const amplitude = q || tilt ? clamp(turn / Math.max(0.04, s.rotor), 0, 1.63) : 1
      // The unpowered head still makes blade passage and collective-dependent
      // slap. Drop the two high drive harmonics as the clutch freewheels.
      const drive = rotor && i >= 6 && s.phase !== 'live' && s.phase !== 'start'
      set(source.gain, drive ? 0 : gain * level * amplitude)
    })
    set(this.airLoss.frequency, Math.max(1440, 18400 / (1 + 0.031 * s.distance)))
    set(this.dirtyAir.frequency, 4.7 + 13 * s.rotor)
    set(this.washDepth.gain, gain * (28 + 61 * loading))
    if (this.slap) set(this.slap.gain, gain * (0.37 + 1.26 * loading))
    const washBand = jet
      ? 420 + 1380 * s.rotor
      : edf
        ? 320 + 1300 * s.rotor
        : f.kind === 'heli'
          ? 490 + 490 * loading
          : 350 + 662 * s.rotor
    set(this.wash.filter.frequency, washBand * shift)
    set(this.wash.gain.gain, gain * (jet ? 1.15 : edf ? 0.58 : prop ? 0.49 : 0.32) * (0.64 + 0.36 * loading))
    if (this.wheels) {
      const roll = s.onGround ? (s.groundSpeed ?? 0) : 0
      set(this.wheels.filter.frequency, 100 + clamp(roll * 8, 0, 950))
      set(this.wheels.gain.gain, clamp(roll * 0.019) * 0.44)
    }
    set(this.intake.filter.frequency, 210 + Math.min(freq, 3000) * 0.81)
    set(this.intake.gain.gain, gain * (jet ? 0.85 : edf ? 0.46 : prop ? 0.45 : 0.33))
    set(this.wind.filter.frequency, 180 + Math.min(750, s.airspeed * 12))
    set(
      this.wind.gain.gain,
      clamp(s.airspeed * 0.021) * 0.58 * (s.outside ? 0.69 : 1) + clamp(Math.abs(s.load) - 1, 0, 4) * 0.04,
    )
  }
  dispose() {
    if (!this.alive) return
    this.alive = false
    this.volume(0)
    for (const v of this.voices) v.osc.stop()
    this.wheels?.src.stop()
    this.dirtyAir.stop()
    this.wash.src.stop()
    this.wind.src.stop()
    this.intake.src.stop()
    this.propulsion.disconnect()
    this.delay.disconnect()
    this.master.disconnect()
    this.compressor.disconnect()
    this.limiter.disconnect()
  }
}
