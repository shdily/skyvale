import type { WeatherPreset } from './render/look';
import type { GroundTelemetry } from './render/GroundTravelController';
import { TravelAudio } from './travelAudio';

// Some versions of lib.dom only declare setSinkId on HTMLMediaElement.
type RoutableContext = AudioContext & {
  readonly sinkId: string | { type: 'none' };
  setSinkId(sink: ''): Promise<void>;
};
const disconnected: AudioContextOptions & { sinkId: { type: 'none' } } = { sinkId: { type: 'none' } };
type OutputPolicy = { allowsFeature(name: string): boolean };

function canPrimeOutput(): boolean {
  try {
    if (!globalThis.isSecureContext || !('sinkId' in AudioContext.prototype) ||
        typeof (AudioContext.prototype as RoutableContext).setSinkId !== 'function') return false;
    const doc = document as Document & { permissionsPolicy?: OutputPolicy; featurePolicy?: OutputPolicy };
    const policy = doc.permissionsPolicy ?? doc.featurePolicy;
    return !policy || policy.allowsFeature('speaker-selection');
  } catch {
    return false;
  }
}

function closeOutput(context: AudioContext | null): void {
  if (context && context.state !== 'closed') void context.close().catch(() => undefined);
}

export type WorldSound = 'ui' | 'strike' | 'hit' | 'dodge' | 'ability' | 'learn' | 'evolve' | 'thunder' | 'drip';
export type WorldVolumes = { master: number; music: number; effects: number };

const REGIONAL_NOTES: Readonly<Record<string, readonly number[]>> = {
  'sector-dawn': [48, 55, 60, 64, 67, 71],
  'sector-mirror': [45, 52, 57, 60, 64, 69],
  'sector-deep': [43, 50, 55, 58, 62, 65],
};
const RHYTHM = [0, 2, 4, 3, 5, 4, 2, 1];
const hz = (note: number) => 440 * Math.pow(2, (note - 69) / 12);

export class AdventureAudio {
  private movement?: TravelAudio;
  private audio: AudioContext | null = null;
  private pending: AudioContext | null = null;
  private routing: { context: RoutableContext; timer: ReturnType<typeof setTimeout> } | null = null;
  private triedOutput = false;
  private ambienceBuffer: AudioBuffer | null = null;
  private bursts = new Map<AudioBufferSourceNode, () => void>();
  private nextBurst: Record<string, number> = {};
  private hidden = false;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private effects: GainNode | null = null;
  private air: GainNode | null = null;
  private airFilter: BiquadFilterNode | null = null;
  private scoreTimer: ReturnType<typeof setInterval> | null = null;
  private region = 'sector-dawn';
  private weather: WeatherPreset = 'clear';
  private beat = 0;
  private volumes: WorldVolumes = { master: 0.62, music: 0.42, effects: 0.70 };

  // Overlap default output setup with shader linking. Only begin() builds a
  // graph, in the existing pointer or keyboard handler.
  prepareOutput(): void {
    if (this.triedOutput || typeof AudioContext === 'undefined' || document.hidden) return;
    this.triedOutput = true;
    if (canPrimeOutput()) {
      try {
        const context = new AudioContext(disconnected) as RoutableContext;
        // Never retain a stalled device request through an idle session.
        const timer = setTimeout(() => this.cancelRouting(context), 3000);
        this.routing = { context, timer };
        void this.routeDefault(context);
        return;
      } catch (error) {
        if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) return;
        // A browser may expose setSinkId but reject the constructor option.
      }
    }
    this.prepareNative();
  }

  private prepareNative(): void {
    try {
      // Only a fresh default context gets a graph. The disconnected device
      // may have a different sample rate from the user's actual output.
      const native = new AudioContext();
      this.pending = native;
      if (native.state === 'running') void native.suspend().catch(() => {
        if (this.pending === native) this.releasePending();
      });
      // Generate the weather loop while the shaders link, before the first gesture.
      this.ambienceBuffer = this.makeAmbience(native);
    } catch {
      // Some browsers only allow construction in the activation handler.
      this.releasePending();
    }
  }

  private async routeDefault(context: RoutableContext): Promise<void> {
    try {
      if (context.state === 'running') await context.suspend();
      if (this.routing?.context !== context || document.hidden || context.state === 'closed') return;
      const sink = context.sinkId;
      // A browser that ignored the constructor option already opened a
      // device. Never request a specific device or play through this context.
      if (typeof sink !== 'string' && sink?.type === 'none') await context.setSinkId('');
    } catch {
      // A denied switch still permits the ordinary default-output path.
    } finally {
      if (this.routing?.context === context) {
        this.cancelRouting(context);
        if (!document.hidden) this.prepareNative();
      }
    }
  }

  private cancelRouting(context = this.routing?.context): void {
    if (!context || this.routing?.context !== context) return;
    clearTimeout(this.routing.timer);
    this.routing = null;
    closeOutput(context);
  }

  private releasePending(): void {
    closeOutput(this.pending);
    this.pending = null;
    this.ambienceBuffer = null;
  }

  async begin(): Promise<void> {
    if (typeof AudioContext === 'undefined') return;
    // Never await routing across the activation boundary. Retire an unfinished
    // context and use the original synchronous fallback in this same gesture.
    this.triedOutput = true;
    this.cancelRouting();
    if (this.pending?.state === 'closed') this.releasePending();
    const prepared = this.pending;
    if (!this.audio) {
      this.build(prepared ?? new AudioContext());
      this.pending = null;
    }
    const active = this.audio;
    if (active && (prepared || active.state === 'suspended')) await active.resume().catch(() => undefined);
    if (active !== this.audio) return;
    if (!this.scoreTimer && this.audio?.state === 'running') {
      this.scoreTimer = setInterval(this.playScore, 1500);
      this.playScore();
    }
  }

  setScene(region: string, weather: WeatherPreset): void {
    if (this.region !== region || this.weather !== weather) this.movement?.cancel();
    if (this.region !== region) this.beat = 0;
    this.region = region;
    this.weather = weather;
    if (!this.audio || !this.air || !this.airFilter) return;
    const now = this.audio.currentTime;
    const layers = { clear: [0.016, 940], sunset: [0.022, 630], rain: [0.092, 2370], snow: [0.068, 370], storm: [0.11, 1120] };
    const [level, cutoff] = layers[weather];
    this.air.gain.setTargetAtTime(level, now, 0.58);
    this.airFilter.frequency.setTargetAtTime(cutoff, now, 0.78);
  }

  setVolumes(volumes: WorldVolumes): void {
    this.volumes = volumes;
    if (!volumes.master || !volumes.effects) this.hush();
    if (!this.audio || !this.master || !this.music || !this.effects) return;
    const now = this.audio.currentTime;
    this.master.gain.setTargetAtTime(this.hidden ? 0 : volumes.master ** 2, now, 0.045);
    this.music.gain.setTargetAtTime(volumes.music ** 2, now, 0.065);
    this.effects.gain.setTargetAtTime(volumes.effects ** 2, now, 0.045);
  }

  ringSeed(index: number): void {
    if (this.audio?.state !== 'running' || !this.effects) return;
    const pitch = hz([62, 66, 69][index] ?? 62);
    this.tone(this.effects,pitch,pitch,0,.42,.14,'sine');
    this.tone(this.effects,pitch*2,pitch*2,.01,.17,.048,'sine');
  }

  cue(sound: WorldSound): void {
    if (this.audio?.state !== 'running' || !this.effects) return;
    if (sound === 'thunder') return this.thunder(0);
    const out = this.effects;
    if (sound === 'learn' || sound === 'evolve') {
      const motif = sound === 'learn' ? [60, 64, 67, 72] : [48, 55, 60, 64, 67, 72, 76, 79];
      motif.forEach((note, i) => this.tone(out, hz(note), hz(note), i * 0.092, 0.58 + i * 0.04, 0.12, 'sine'));
      return;
    }
    const cue = {
      ui: [740, 530, 0.088, 0.11],
      strike: [216, 71, 0.16, 0.16],
      hit: [140, 56, 0.23, 0.22],
      dodge: [415, 184, 0.16, 0.09],
      ability: [308, 682, 0.37, 0.12],
      drip: [1280, 1810, 0.11, 0.07],
    }[sound];
    this.tone(out, cue[0], cue[1], 0, cue[2], cue[3], sound === 'hit' || sound === 'strike' ? 'triangle' : 'sine');
  }

  travel(dt: number, telemetry: GroundTelemetry, paused = false): void {
    this.movement?.travel(dt, telemetry, paused);
  }

  thunder(distance: number): void {
    this.movement?.thunder(distance);
  }

  // Two bands of the existing wind texture. Schedule the whole shower of
  // irregular transients on a single gain envelope, never a timer per spark.
  firework(kind: 'launch' | 'bloom' | 'willow' | 'applause' | 'drum'): void {
    const a=this.audio, bus=this.effects, buffer=this.ambienceBuffer, voices=this.bursts;
    if (a?.state!=='running' || !bus || !buffer || this.hidden || document.hidden ||
        !this.volumes.master || !this.volumes.effects || voices.size>6) return;
    const t=a.currentTime;
    if (this.nextBurst[kind]>t) return;
    this.nextBurst[kind]=t+(kind==='applause' ? .65 : .12);
    const random=Math.random, scale=1/(1+.16*voices.size);
    const noise=(from:number,to:number,duration:number,level:number,q=1,count=1)=>{
      const s=a.createBufferSource(), f=a.createBiquadFilter(), out=a.createGain();
      s.buffer=buffer;
      f.type='bandpass';
      f.Q.value=q;
      f.frequency.setValueAtTime(from,t);
      f.frequency.exponentialRampToValueAtTime(to,t+duration*(kind==='drum' ? .27 : 1));
      let at=t;
      for(let i=0;i<count;i++){
        const delay=duration/count*(count===1 ? 1 : .55+.45*random());
        const top=level*scale*(i ? (.45+.55*random())*(1-i/count) : 1);
        out.gain.setValueAtTime(0,at);
        out.gain.linearRampToValueAtTime(top,at+(from<to ? delay*.53 : .003));
        if (count===1) out.gain.exponentialRampToValueAtTime(top*.35,at+delay*(from<to ? .79 : .32));
        out.gain.exponentialRampToValueAtTime(.0001,at+delay);
        at+=delay;
      }
      s.connect(f).connect(out).connect(bus);
      const release=()=>{
        voices.delete(s);
        s.onended=null;
        s.disconnect();
        f.disconnect();
        out.disconnect();
      };
      voices.set(s,release);
      s.onended=release;
      s.start(t,random());
      s.stop(at+.01);
    };
    if (kind==='launch')   { noise(460,2180,.98,.22,5); noise(310,115,.26,.29); }
    if (kind==='bloom')    { noise(245,68,.83,.47); noise(3270,1330,.79,.14,.7,9); }
    if (kind==='willow')   { noise(1880,610,1.32,.14,.6); noise(3450,1740,1.57,.099,1,24); }
    if (kind==='applause') { noise(510,930,.91,.125,.75); noise(1560,940,1.24,.23,.63,14); }
    if (kind==='drum')     { noise(214,86,.42,.51,1.65); noise(1420,640,.095,.1); }
  }

  private hush(): void {
    for (const [s,release] of this.bursts) { s.stop(); release(); }
    this.nextBurst={};
  }

  setHidden(hidden: boolean): void {
    this.hidden=hidden;
    if (hidden) {
      this.hush();
      this.cancelRouting();
      this.movement?.cancel();
    }
    if (!this.audio || !this.master) return;
    this.master.gain.setTargetAtTime(hidden ? 0 : this.volumes.master ** 2, this.audio.currentTime, 0.10);
  }

  dispose(): void {
    this.hush();
    this.hidden=false;
    this.cancelRouting();
    this.triedOutput = false;
    this.movement?.dispose();
    this.movement = undefined;
    if (this.scoreTimer) clearInterval(this.scoreTimer);
    this.scoreTimer = null;
    closeOutput(this.audio);
    this.audio = null;
    this.releasePending();
  }

  private makeAmbience(audio: AudioContext): AudioBuffer {
    const texture = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate);
    const data = texture.getChannelData(0);
    let filtered = 0;
    for (let i = 0; i < data.length; i++) {
      filtered = 0.62 * filtered + (Math.random() * 2 - 1) * 0.38;
      data[i] = filtered * Math.min(1, i / 200, (data.length - i - 1) / 200);
    }
    return texture;
  }

  private build(audio: AudioContext): void {
    this.audio = audio;
    this.master = audio.createGain();
    this.music = audio.createGain();
    this.effects = audio.createGain();
    this.master.gain.value = 0;
    this.master.connect(audio.destination);
    this.music.connect(this.master);
    this.effects.connect(this.master);
    this.air = audio.createGain();
    this.air.gain.value = 0;
    this.airFilter = audio.createBiquadFilter();
    this.airFilter.type = 'lowpass';
    this.airFilter.connect(this.air).connect(this.effects);
    const texture = this.ambienceBuffer ?? this.makeAmbience(audio);
    this.movement = new TravelAudio(audio, this.effects, texture, this.airFilter);
    this.ambienceBuffer = texture;
    this.setVolumes(this.volumes);
    this.setScene(this.region, this.weather);
  }

  private playScore = (): void => {
    if (!this.music || this.audio?.state !== 'running' || document.hidden) return;
    const notes = REGIONAL_NOTES[this.region] ?? REGIONAL_NOTES['sector-dawn'];
    const pitch = notes[RHYTHM[this.beat % RHYTHM.length]];
    this.tone(this.music, hz(pitch), hz(pitch), 0, 2.8, 0.078, 'sine');
    this.tone(this.music, hz(pitch + 12) * 0.998, hz(pitch + 12) * 0.998, 0.27, 2.2, 0.04, 'sine');
    if (this.beat % 4 === 0) this.tone(this.music, hz(notes[0] - 12), hz(notes[0] - 12), 0, 6.2, 0.12, 'sine');
    this.beat++;
  };

  private tone(out: AudioNode, begin: number, end: number, delay: number, duration: number, volume: number, type: OscillatorType): void {
    const audio = this.audio!;
    const time = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const tail = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(begin, time);
    osc.frequency.exponentialRampToValueAtTime(end, time + duration * 0.87);
    tail.gain.setValueAtTime(0.0001, time);
    tail.gain.exponentialRampToValueAtTime(volume, time + Math.min(0.18, duration * 0.22));
    tail.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(tail).connect(out);
    osc.start(time);
    osc.stop(time + duration + 0.02);
    osc.onended = () => { osc.disconnect(); tail.disconnect(); };
  }
}
