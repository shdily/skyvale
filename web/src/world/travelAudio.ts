import type { GroundTelemetry } from './render/GroundTravelController';
import { thunderDelay, type TravelSurface } from './render/flightDynamics';

type Footfall = readonly [impactHz: number, grainHz: number, length: number, gain: number];
const footfalls: Record<TravelSurface,Footfall> = {
  timber: [184, 760, .132, .30],
  stone: [323, 2500, .084, .26],
  grass: [155, 1390, .16, .21],
  water: [360, 3160, .23, .30],
  sand: [208, 955, .19, .25],
  snow: [250, 1780, .21, .18],
};

/** An effects-only bus. The weather noise buffer is shared by all transients. */
export class TravelAudio {
  private readonly flow: AudioBufferSourceNode;
  private readonly air: GainNode;
  private readonly band: BiquadFilterNode;
  private priorDistance = 0;
  private stride = 0;
  private left = false;
  private airLevel = 0;
  private lastThunder = -Infinity;
  private lastFoot = -Infinity;
  private wasFlying = false;
  private tick = 0;
  private scene?: number;
  private readonly transient = new Set<AudioBufferSourceNode>();

  constructor(private readonly audio: AudioContext, private readonly effects: AudioNode,
      private readonly texture: AudioBuffer, weatherFilter: AudioNode) {
    const band = this.band = audio.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 410;
    band.Q.value = .63;
    this.air = audio.createGain();
    this.air.gain.value = 0;
    this.flow = audio.createBufferSource();
    this.flow.buffer = texture;
    this.flow.loop = true;
    // One continuous source, with separate spectra and levels for weather and flight.
    this.flow.connect(weatherFilter);
    this.flow.connect(band).connect(this.air).connect(effects);
    this.flow.start();
  }

  travel(dt: number, t: GroundTelemetry, paused: boolean) {
    if (paused || (this.scene !== undefined && this.scene !== t.travelEpoch)) this.cancel();
    this.scene = t.travelEpoch;
    const distance = t.walked ?? 0;
    const step = distance - this.priorDistance;
    this.priorDistance = distance;
    const p = t.flightPose;
    const moving = !paused && this.audio.state === 'running';
    const airSpeed = moving && t.flying && p && p.phase !== 'ground'
      ? Math.min(1.25, Math.hypot(t.speed, p.verticalSpeed*.84)/32) : 0;
    const level = airSpeed * airSpeed * .29;
    const now = this.audio.currentTime;
    if (Math.abs(level-this.airLevel) > .002 || (!level && this.airLevel)) {
      this.airLevel = level;
      this.band.frequency.setTargetAtTime(390+1350*airSpeed,now,.12);
      this.air.gain.setTargetAtTime(level,now,.15);
    }
    if (moving && this.wasFlying && !t.flying) this.contact(t.surface ?? 'grass', 1.22);
    this.wasFlying = moving && t.flying;
    if (!moving || t.flying || step <= 0 || step > 2.4 || dt <= 0) {
      if (!moving || t.flying || t.speed < .08) this.stride = 0;
      return;
    }
    // Integrate the distance actually walked. Pressing against a wall cannot
    // create steps, and a delayed audio callback never emits a burst of them.
    const spacing = t.mounted ? 2.25 : .68 + Math.min(1,t.speed/10.2)*1.15;
    this.stride += step/spacing;
    if (this.stride >= 1) {
      this.stride %= 1;
      this.contact(t.surface ?? 'grass', (t.mounted ? 1.15 : .68) + Math.min(.3,t.speed*.03));
    }
  }

  private contact(surface: TravelSurface, weight: number) {
    const now = this.audio.currentTime;
    if (now-this.lastFoot < .095) return;
    this.lastFoot = now;
    const [body,grain,span,volume] = footfalls[surface];
    const pitch = this.left ? 1.05 : .96;
    this.left = !this.left;
    const gain = volume*weight;
    this.burst(now,body*pitch,span*.81,gain,1.4);
    this.burst(now+.014,grain*pitch,span,gain*(surface==='water' ? .74 : .43),.65);
  }

  thunder(distance: number) {
    const now = this.audio.currentTime;
    if (!Number.isFinite(distance) || now-this.lastThunder < .45 || this.audio.state !== 'running') return;
    this.lastThunder = now;
    const hit = now+thunderDelay(distance);
    const strength = 1/(1+Math.max(0,distance)/385);
    // A brief crack precedes the wider pressure wave and two softer echoes.
    this.burst(hit,620*strength+90,.28,.42*strength,1);
    this.burst(hit+.036,105,1.55,1.14*strength,.85);
    this.burst(hit+.237,74,1.86,.71*strength,.86);
    this.burst(hit+.57,58,2.16,.55*strength,.72);
  }

  private burst(time: number, hz: number, seconds: number, gain: number, resonance: number) {
    const source = this.audio.createBufferSource();
    const filter = this.audio.createBiquadFilter();
    const envelope = this.audio.createGain();
    source.buffer = this.texture;
    source.loop = true;
    filter.type = 'bandpass';
    filter.Q.value = resonance;
    filter.frequency.setValueAtTime(hz, time);
    filter.frequency.exponentialRampToValueAtTime(hz*.56, time+seconds);
    envelope.gain.setValueAtTime(0, time);
    envelope.gain.linearRampToValueAtTime(gain, time+Math.min(.034,seconds*.09));
    envelope.gain.exponentialRampToValueAtTime(.0001, time+seconds);
    source.connect(filter).connect(envelope).connect(this.effects);
    this.transient.add(source);
    source.onended = () => {
      this.transient.delete(source);
      source.disconnect();
      filter.disconnect();
      envelope.disconnect();
    };
    source.start(time,.08 + (this.tick++ % 13)*.16);
    source.stop(time+seconds+.012);
  }

  cancel() {
    if (this.airLevel) {
      this.airLevel = 0;
      this.air.gain.setTargetAtTime(0,this.audio.currentTime,.035);
    }
    for (const source of this.transient) {
      source.stop();
      source.disconnect();
    }
    this.transient.clear();
    this.lastThunder = -Infinity;
    this.wasFlying = false;
    this.stride = 0;
  }

  dispose() {
    this.cancel();
    this.flow.stop();
    this.flow.disconnect();
    this.band.disconnect();
    this.air.disconnect();
  }
}
