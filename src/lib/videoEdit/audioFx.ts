// Web Audio processing chain for one clip's sound:
//   source → high-pass → low-pass → low shelf (bass) → low-mid cut → mid → presence → high shelf (treble)
//          → compressor → stereo pan → dry/reverb mix → volume → speakers + export stream
//
// "Isolate voice" is speech-band filtering (cuts rumble, hum, bass music and hiss). It is not
// AI source separation, so voices mixed with loud music in the same band will not be removed.

import { AudioFx, DEFAULT_AUDIO_FX } from "@/types/videoEdit";

const impulseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

/** A short, decaying stereo noise burst: a cheap "room" impulse for the reverb. */
function roomImpulse(ctx: BaseAudioContext): AudioBuffer {
  const cached = impulseCache.get(ctx);
  if (cached) return cached;
  const seconds = 2.2;
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  impulseCache.set(ctx, buf);
  return buf;
}

export class FxChain {
  readonly input: AudioNode;
  private hp: BiquadFilterNode;
  private lp: BiquadFilterNode;
  private bass: BiquadFilterNode;
  private lowMid: BiquadFilterNode;
  private mid: BiquadFilterNode;
  private presence: BiquadFilterNode;
  private treble: BiquadFilterNode;
  private comp: DynamicsCompressorNode;
  private pan: StereoPannerNode;
  private dry: GainNode;
  private wet: GainNode;
  private master: GainNode;
  private makeup = 1;
  private lastKey = "";

  constructor(private ctx: AudioContext, destinations: AudioNode[]) {
    const biquad = (type: BiquadFilterType, freq: number, q = 0.8) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      return f;
    };
    this.hp = biquad("highpass", 10, 0.7);
    this.lp = biquad("lowpass", 22000, 0.7);
    this.bass = biquad("lowshelf", 150);
    this.lowMid = biquad("peaking", 320, 1);
    this.mid = biquad("peaking", 1200, 0.9);
    this.presence = biquad("peaking", 3200, 1.1);
    this.treble = biquad("highshelf", 7000);
    this.comp = ctx.createDynamicsCompressor();
    this.pan = ctx.createStereoPanner();
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.master = ctx.createGain();
    const reverb = ctx.createConvolver();
    reverb.buffer = roomImpulse(ctx);

    this.hp.connect(this.lp);
    this.lp.connect(this.bass);
    this.bass.connect(this.lowMid);
    this.lowMid.connect(this.mid);
    this.mid.connect(this.presence);
    this.presence.connect(this.treble);
    this.treble.connect(this.comp);
    this.comp.connect(this.pan);
    this.pan.connect(this.dry);
    this.pan.connect(reverb);
    reverb.connect(this.wet);
    this.dry.connect(this.master);
    this.wet.connect(this.master);
    destinations.forEach((d) => this.master.connect(d));

    this.input = this.hp;
    this.apply(DEFAULT_AUDIO_FX);
  }

  /** Updates every node from the clip's settings (skipped when nothing changed). */
  apply(fx: AudioFx) {
    const key = JSON.stringify(fx);
    if (key === this.lastKey) return;
    this.lastKey = key;
    const t = this.ctx.currentTime;
    const set = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, 0.02);

    const enhance = fx.enhance / 100;
    const isolate = fx.isolate / 100;

    // Isolation narrows the band to speech (~150 Hz – 7 kHz); enhance also trims rumble.
    set(this.hp.frequency, Math.max(10, 20 + 70 * enhance, 20 + 160 * isolate));
    set(this.lp.frequency, 22000 - 15000 * isolate);
    set(this.bass.gain, fx.bass);
    set(this.lowMid.gain, -4 * enhance - 2 * isolate);
    set(this.mid.gain, fx.mid + 3 * isolate);
    set(this.presence.gain, 5 * enhance + 2 * isolate);
    set(this.treble.gain, fx.treble + 1.5 * enhance);

    // Compression: enhance and auto level both even out the level, with make-up gain.
    const amount = Math.max(enhance * 0.8, fx.autoLevel ? 0.85 : 0);
    set(this.comp.threshold, -(1 + 34 * amount));
    set(this.comp.ratio, 1 + 7 * amount);
    set(this.comp.knee, 12);
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.18;
    this.makeup = 1 + 1.1 * amount;

    set(this.pan.pan, fx.pan / 100);
    const r = fx.reverb / 100;
    set(this.wet.gain, r * 0.7);
    set(this.dry.gain, 1 - r * 0.35);
  }

  /** Clip volume × fade envelope (make-up gain from compression added on top). */
  setGain(v: number) {
    const target = Number.isFinite(v) ? Math.max(0, v) * this.makeup : 0;
    if (Math.abs(this.master.gain.value - target) > 0.001) this.master.gain.value = target;
  }

  disconnect() {
    this.master.disconnect();
  }
}
