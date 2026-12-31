import type { Frame } from '../sim/fleet'
import { clamp } from '../sim/math'
import type { Phase } from '../sim/flight'

interface Voice {
  osc:OscillatorNode
  gain:GainNode
}
interface Air {
  src:AudioBufferSourceNode
  filter:BiquadFilterNode
  gain:GainNode
}

export function bladeFrequency(f:Frame,rpm:number) {
  return f.kind==='heli'?rpm*2/60:f.kind==='quad'?rpm*3/60:f.engine==='jet'?rpm/60:f.engine==='edf'?rpm*12/60:rpm*2/60
}
export function doppler(radialSpeed:number){
  // Positive distance derivative is recession. Limit extreme game camera
  // teleports and avoid an artificial pitch jump on view changes.
  return 343/(343+clamp(radialSpeed,-125,125))
}
export type SonicState={
  phase:Phase;rotor:number;motors?:number[];airspeed:number;load:number;distance:number;outside:boolean;stall:boolean
  radialSpeed?:number;groundSpeed?:number;touchdown?:number;onGround?:boolean;collective?:number;flap?:number;gear?:number
}

// Audio-rate oscillators run independently of display refresh. Frame updates
// steer their frequency and gain continuously, including each differential RPM.
export class EngineSound {
  private voices:Voice[]=[]
  private noise:AudioBuffer
  private wind:Air
  private wash:Air
  private intake:Air
  private wheels?:Air
  private slap?:GainNode
  private airLoss:BiquadFilterNode
  private lastVolume=-1
  private grounded=true
  private flap=0
  private gear?:number
  private readonly dirtyAir:OscillatorNode
  private readonly washDepth:GainNode
  private master:GainNode
  private delay:DelayNode
  private mix:GainNode
  private compressor:DynamicsCompressorNode
  private limiter:WaveShaperNode
  private engine:StereoPannerNode
  private lastPhase:Phase='off'
  private warning=0
  private alive=true
  constructor(private ctx:AudioContext,readonly f:Frame,inside:boolean) {
    const master=this.master=ctx.createGain()
    master.gain.value=0
    this.compressor=ctx.createDynamicsCompressor()
    this.compressor.threshold.value=-14
    this.compressor.knee.value=14
    this.compressor.ratio.value=5
    this.compressor.attack.value=.006
    // Keep headroom for simultaneous engine, contact and arena transients.
    // Linear below the knee, then progressively soften the largest peaks.
    this.limiter=ctx.createWaveShaper()
    this.limiter.curve=Float32Array.from({length:2049},(_,i)=>{
      const x=i/1024-1,a=Math.abs(x)
      return a<=.68?x:Math.sign(x)*(.68+.30*Math.tanh((a-.68)/.30))
    })
    master.connect(this.compressor).connect(this.limiter).connect(ctx.destination)
    this.mix=ctx.createGain()
    this.mix.connect(master)
    this.engine=ctx.createStereoPanner()
    this.airLoss=ctx.createBiquadFilter()
    this.airLoss.frequency.value=19000
    this.airLoss.Q.value=.47
    this.engine.connect(this.airLoss).connect(this.mix)
    this.delay=ctx.createDelay(.3)
    this.delay.delayTime.value=inside?.071:.168
    const refl=ctx.createGain()
    refl.gain.value=inside?.18:.036
    const roof=ctx.createBiquadFilter()
    roof.frequency.value=2000
    this.mix.connect(this.delay).connect(roof).connect(refl).connect(master)
    this.noise=ctx.createBuffer(2,ctx.sampleRate*3,ctx.sampleRate)
    for(let ch=0;ch<2;ch++){
      const n=this.noise.getChannelData(ch)
      for(let i=0;i<n.length;i++)n[i]=Math.random()*2-1
    }
    this.wind=this.air(this.mix,'lowpass')
    this.intake=this.air(this.engine,'bandpass')
    this.wash=this.air(this.engine,'lowpass')
    this.wash.src.playbackRate.value=.734
    if(f.kind==='wing')this.wheels=this.air(this.engine,'lowpass')
    // A slow modulation of the intake models irregular turbulent loading.
    // Modulation goes to the filter, never straight to the loudspeaker.
    this.dirtyAir=ctx.createOscillator()
    this.washDepth=ctx.createGain()
    this.washDepth.gain.value=0
    this.dirtyAir.connect(this.washDepth).connect(this.intake.filter.frequency)
    this.dirtyAir.start()
    for(let i=0;i<8;i++){
      const osc=ctx.createOscillator(),gain=ctx.createGain()
      gain.gain.value=0
      osc.type=f.kind==='quad'&&i<4?'triangle':i===1?'triangle':'sine'
      osc.connect(gain)
      if(f.kind==='quad'){
        const pan=ctx.createStereoPanner()
        pan.pan.value=i%2?.42:-.42
        gain.connect(pan).connect(this.engine)
      }else gain.connect(this.engine)
      osc.start()
      this.voices.push({osc,gain})
    }
    if(f.kind==='heli'){
      // Main-rotor passage modulates broadband rotor wash, so blade slap
      // remains audible even when small speakers cannot reproduce the bass.
      const mod=this.slap=ctx.createGain()
      mod.gain.value=0
      const pulse=ctx.createWaveShaper()
      pulse.curve=Float32Array.from({length:513},(_,i)=>Math.max(0,i/256-1)**6)
      this.voices[0].osc.connect(pulse).connect(mod).connect(this.wash.gain.gain)
    }
  }
  private air(out:AudioNode,type:BiquadFilterType){
    const {ctx}=this
    const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain()
    src.buffer=this.noise;src.loop=true;filter.type=type;filter.Q.value=.53;gain.gain.value=0
    src.connect(filter).connect(gain).connect(out)
    src.start()
    return {src,filter,gain}
  }
  volume(v:number){
    if(v===this.lastVolume)return
    this.lastVolume=v
    this.master.gain.setTargetAtTime(clamp(v)*.88,this.ctx.currentTime,.025)
  }
  // Spatialised short events for opponents. Horizontal angle and distance
  // are measured in the listener's camera, including in chase view.
  remoteShot(pan:number,dist:number){
    if(!this.alive||dist>230)return
    const ctx=this.ctx,at=ctx.currentTime+Math.min(dist/343,.35)
    const out=ctx.createStereoPanner()
    out.pan.value=clamp(pan,-1,1)
    out.connect(this.mix)
    const pulse=this.air(out,'bandpass')
    pulse.filter.Q.value=3.5
    pulse.filter.frequency.setValueAtTime(2400,at)
    pulse.filter.frequency.exponentialRampToValueAtTime(134,at+.18)
    pulse.gain.gain.setValueAtTime(.0001,at)
    pulse.gain.gain.linearRampToValueAtTime(.57/(1+dist*.042),at+.004)
    pulse.gain.gain.exponentialRampToValueAtTime(.0001,at+.23)
    pulse.src.stop(at+.24)
    pulse.src.onended=()=>out.disconnect()
  }
  private chirp(from:number,to:number,time:number,level:number,delay=0,type:OscillatorType='sine') {
    const {ctx}=this
    const t=ctx.currentTime+delay
    const osc=ctx.createOscillator(),gain=ctx.createGain()
    osc.type=type;osc.connect(gain).connect(this.mix)
    osc.frequency.setValueAtTime(from,t)
    osc.frequency.exponentialRampToValueAtTime(to,t+time)
    gain.gain.setValueAtTime(.0001,t);gain.gain.linearRampToValueAtTime(level,t+.006)
    gain.gain.exponentialRampToValueAtTime(.0001,t+time)
    osc.start(t);osc.stop(t+time+.012)
  }
  private burst(cutoff:number,seconds:number,level:number){
    const air=this.air(this.mix,'lowpass'),t=this.ctx.currentTime
    air.filter.frequency.setValueAtTime(cutoff,t)
    air.filter.frequency.exponentialRampToValueAtTime(90,t+seconds)
    air.gain.gain.setValueAtTime(level,t)
    air.gain.gain.exponentialRampToValueAtTime(.001,t+seconds)
    air.src.stop(t+seconds)
  }
  event(type:'shot'|'hit'|'impact'|'gate'|'ready'|'switch'|'damage') {
    if(!this.alive)return
    if(type==='shot'){this.chirp(1280,130,.19,.32,0,'triangle');this.burst(3700,.085,.28)}
    if(type==='hit'){this.chirp(1760,712,.11,.26);this.burst(3100,.15,.27)}
    if(type==='impact'||type==='damage'){
      const size=type==='impact'?1:.43
      this.chirp(153,27,.52,.67*size,0,'triangle')
      this.burst(8000,.79,.99*size)
    }
    if(type==='gate')this.chirp(810,1860,.22,.19)
    if(type==='ready')this.chirp(1410,1400,.17,.2)
    if(type==='switch')this.burst(3200,.053,.28)
  }
  update(s:SonicState){
    const {ctx,f}=this
    const t=ctx.currentTime
    if(this.lastPhase!==s.phase){
      if(s.phase==='check'){this.chirp(1840,1780,.1,.21);this.chirp(1840,1780,.1,.21,.15)}
      if(s.phase==='start'){
        if(f.kind==='wing'&&f.engine==='jet')this.burst(650,.41,.47)
        else this.chirp(620,1130,.29,.18)
      }
      if(s.phase==='live')this.event('ready')
      if(s.phase==='crashed')this.event('impact')
      this.lastPhase=s.phase
    }
    if(s.onGround&&!this.grounded&&s.phase!=='crashed'){
      const impulse=clamp(Math.abs(s.touchdown??0)*.24,.07,.85)
      this.burst(350,.143,impulse)
      if(f.kind==='wing'&&(s.groundSpeed??0)>5)this.chirp(510,1480,.084,.17*impulse)
    }
    this.grounded=!!s.onGround
    if(s.gear!==undefined){
      const wasMoving=this.gear!==undefined&&this.gear>0&&this.gear<1
      const moving=s.gear>0&&s.gear<1
      if(!wasMoving&&moving)this.chirp(178,590,.82,.035,.03,'triangle')
      if(wasMoving&&!moving){this.burst(583,.17,.34);this.chirp(210,112,.096,.13)}
      this.gear=s.gear
    }
    if(f.kind==='wing'&&s.flap!==undefined){
      if(this.flap<.05&&s.flap>=.05)this.chirp(350,530,.39,.041,.008,'triangle')
      if(this.flap>.95&&s.flap<=.95)this.chirp(510,353,.39,.039,.008,'triangle')
      this.flap=s.flap
    }
    if(s.stall&&t-this.warning>.68){this.chirp(550,525,.32,.22,0,'triangle');this.warning=t}
    const rpm=s.rotor*f.maxRPM
    const audible=clamp(s.rotor*24)
    const prop=f.kind==='wing'&&f.engine==='prop'
    const jet=f.kind==='wing'&&f.engine==='jet'
    const edf=f.kind==='wing'&&f.engine==='edf'
    const governorLoad=f.kind==='heli'?.31+.54*clamp(Math.abs(s.collective??0))+.075*clamp(Math.abs(s.load)):1
    const gain=audible*(.19+.81*s.rotor)*(s.outside?1.15:1)*Math.min(1,7/(s.distance+1))*governorLoad
    const shift=doppler(s.radialSpeed??0)
    const freq=bladeFrequency(f,rpm)
    const loading=clamp(Math.abs(s.load)*.39+.4*Math.abs(s.collective??0))
    const set=(p:AudioParam,v:number)=>p.setTargetAtTime(v,t,.031)
    this.voices.forEach(({osc,gain:source},i)=>{
      const q=f.kind==='quad',rotor=f.kind==='heli'
      const base=q?bladeFrequency(f,(s.motors?.[i%4]??s.rotor)*f.maxRPM):freq
      const multiples=q?(i<4?1:i<6?1/3:2):rotor?[1,.5,2,3,4.7,5,9.4,12][i]:
        prop?[1,.5,2,3,4,5,7,9][i]:edf?[1,1.009,1/12,1/6,.25,.5,2/3,5/12][i]:[1,1.012,.5,.25,.125,1.5,2,3][i]
      const hz=base*shift*multiples*(1+i*.0018+Math.sin(t*8.4+i)*.0011)
      const level=q?[.07,.063,.069,.057,.054,.051,.023,.022][i]:
        rotor?[.235,.102,.15,.098,.07,.056,.033,.019][i]:
        prop?[.142,.074,.073,.046,.036,.028,.023,.019][i]:
        edf?[.037,.014,.074,.065,.041,.032,.015,.024][i]:[.045,.014,.018,.021,.018,.013,.009,.011][i]
      set(osc.frequency,clamp(hz,12,8200))
      const amplitude=q?clamp((s.motors?.[i%4]??s.rotor)/Math.max(.04,s.rotor),.1,1.63):1
      set(source.gain,gain*level*amplitude)
    })
    set(this.airLoss.frequency,Math.max(1440,18400/(1+.031*s.distance)))
    set(this.dirtyAir.frequency,4.7+13*s.rotor)
    set(this.washDepth.gain,gain*(28+61*loading))
    if(this.slap)set(this.slap.gain,gain*(.37+1.26*loading))
    const washBand=jet?420+1380*s.rotor:edf?320+1300*s.rotor:f.kind==='heli'?490+490*loading:350+662*s.rotor
    set(this.wash.filter.frequency,washBand*shift)
    set(this.wash.gain.gain,gain*(jet?1.15:edf?.58:prop?.49:.32)*(.64+.36*loading))
    if(this.wheels){
      const roll=s.onGround?s.groundSpeed??0:0
      set(this.wheels.filter.frequency,100+clamp(roll*8,0,950))
      set(this.wheels.gain.gain,clamp(roll*.019)*.44)
    }
    set(this.intake.filter.frequency,210+Math.min(freq,3000)*.81)
    set(this.intake.gain.gain,gain*(jet?.85:edf?.46:prop?.45:.33))
    set(this.wind.filter.frequency,180+Math.min(750,s.airspeed*12))
    set(this.wind.gain.gain,clamp(s.airspeed*.021)*.58*(s.outside?.69:1)+clamp(Math.abs(s.load)-1,0,4)*.04)
  }
  dispose(){
    if(!this.alive)return
    this.alive=false
    this.volume(0)
    for(const v of this.voices)v.osc.stop()
    this.wheels?.src.stop()
    this.dirtyAir.stop()
    this.wash.src.stop()
    this.wind.src.stop()
    this.intake.src.stop()
    this.delay.disconnect();this.master.disconnect();this.compressor.disconnect();this.limiter.disconnect()
  }
}
