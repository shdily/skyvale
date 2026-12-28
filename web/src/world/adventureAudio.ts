import type { WeatherPreset } from './render/look';
import type { GroundTelemetry } from './render/GroundTravelController';
import { TravelAudio } from './travelAudio';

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
  private ambienceBuffer: AudioBuffer | null = null;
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

  // The first device query is synchronous. Overlap it with shader linking,
  // leaving the graph disconnected until a real pointer or keyboard event.
  prepareOutput(): void {
    if (this.audio || this.pending || typeof AudioContext === 'undefined' || document.hidden) return;
    try {
      this.pending = new AudioContext();
      if (this.pending.state === 'running') void this.pending.suspend().catch(() => undefined);
      // Generate the weather loop while the shaders link, before the first gesture.
      this.ambienceBuffer = this.makeAmbience(this.pending);
    } catch {
      // Some browsers only allow construction in the activation handler.
    }
  }

  async begin(): Promise<void> {
    if (typeof AudioContext === 'undefined') return;
    const prepared = this.pending;
    if (!this.audio) {
      this.build(prepared && prepared.state !== 'closed' ? prepared : new AudioContext());
      this.pending = null;
    }
    if (this.audio && (prepared || this.audio.state === 'suspended')) await this.audio.resume().catch(() => undefined);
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
    if (!this.audio || !this.master || !this.music || !this.effects) return;
    const now = this.audio.currentTime;
    this.master.gain.setTargetAtTime(volumes.master ** 2, now, 0.045);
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

  setHidden(hidden: boolean): void {
    if (hidden) this.movement?.cancel();
    if (!this.audio || !this.master) return;
    this.master.gain.setTargetAtTime(hidden ? 0 : this.volumes.master ** 2, this.audio.currentTime, 0.10);
  }

  dispose(): void {
    this.movement?.dispose();
    this.movement = undefined;
    if (this.scoreTimer) clearInterval(this.scoreTimer);
    this.scoreTimer = null;
    if (this.audio && this.audio.state !== 'closed') void this.audio.close().catch(() => undefined);
    this.audio = null;
    if (this.pending && this.pending.state !== 'closed') void this.pending.close().catch(() => undefined);
    this.pending = null;
    this.ambienceBuffer = null;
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
    this.ambienceBuffer = null;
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
