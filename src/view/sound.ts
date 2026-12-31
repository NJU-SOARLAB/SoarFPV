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
  return f.kind==='heli'?rpm*2/60:f.kind==='quad'?rpm*3/60:f.engine==='jet'?rpm/60:f.engine==='edf'?rpm*4/60:rpm*2/60
}
type SonicState={phase:Phase;rotor:number;motors?:number[];airspeed:number;load:number;distance:number;outside:boolean;stall:boolean}

// Audio-rate oscillators run independently of display refresh. Frame updates
// steer their frequency and gain continuously, including each differential RPM.
export class EngineSound {
  private voices:Voice[]=[]
  private noise:AudioBuffer
  private wind:Air
  private intake:Air
  private master:GainNode
  private delay:DelayNode
  private mix:GainNode
  private compressor:DynamicsCompressorNode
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
    master.connect(this.compressor).connect(ctx.destination)
    this.mix=ctx.createGain()
    this.mix.connect(master)
    this.engine=ctx.createStereoPanner()
    this.engine.connect(this.mix)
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
      const mod=ctx.createGain()
      mod.gain.value=.055
      this.voices[0].osc.connect(mod).connect(this.intake.gain.gain)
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
    this.master.gain.setTargetAtTime(clamp(v)*.88,this.ctx.currentTime,.025)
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
    if(s.stall&&t-this.warning>.68){this.chirp(550,525,.32,.22,0,'triangle');this.warning=t}
    const rpm=s.rotor*f.maxRPM
    const audible=clamp(s.rotor*24)
    const prop=f.kind==='wing'&&f.engine==='prop'
    const gain=audible*(.19+.81*s.rotor)*(s.outside?1.15:1)*Math.min(1,7/(s.distance+1))
    const freq=bladeFrequency(f,rpm)
    const set=(p:AudioParam,v:number)=>p.setTargetAtTime(v,t,.031)
    this.voices.forEach(({osc,gain:source},i)=>{
      const q=f.kind==='quad',rotor=f.kind==='heli'
      const base=q?bladeFrequency(f,(s.motors?.[i%4]??s.rotor)*f.maxRPM):freq
      const multiples=q?(i<4?1:i<6?1/3:2):rotor?[1,.5,2,3,4.7,5,9.4,12][i]:
        prop?[1,.5,2,3,4,5,7,9][i]:[1,1.012,.5,.25,.125,1.5,2,3][i]
      const hz=base*multiples*(1+i*.0018+Math.sin(t*8.4+i)*.0011)
      const level=q?[.07,.063,.069,.057,.054,.051,.023,.022][i]:
        rotor?[.235,.102,.15,.098,.07,.056,.033,.019][i]:
        prop?[.21,.105,.095,.061,.049,.042,.03,.022][i]:[.09,.05,.076,.056,.035,.024,.013,.011][i]
      set(osc.frequency,clamp(hz,12,8200))
      set(source.gain,gain*level)
    })
    set(this.intake.filter.frequency,210+Math.min(freq,3000)*.81)
    set(this.intake.gain.gain,gain*(f.kind==='wing'&&!prop?.64:.35))
    set(this.wind.filter.frequency,180+Math.min(750,s.airspeed*12))
    set(this.wind.gain.gain,clamp(s.airspeed*.021)*.58*(s.outside?.69:1)+clamp(Math.abs(s.load)-1,0,4)*.04)
  }
  dispose(){
    this.alive=false
    this.volume(0)
    for(const v of this.voices)v.osc.stop()
    this.wind.src.stop()
    this.intake.src.stop()
    this.delay.disconnect();this.master.disconnect();this.compressor.disconnect()
  }
}
