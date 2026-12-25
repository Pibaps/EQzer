import { EqBand, PREAMP_MAX_DB, PREAMP_MIN_DB } from '../types/eq';
import { clamp, computeAutoPreampDb } from './dsp';

/**
 * Lightweight Web Audio API audition engine so users can preview EQ presets
 * instantly with pink noise, a warm ambient chord, or their own local audio file.
 */
export class AuditionEngine {
  private ctx: AudioContext | null = null;
  private sourceNode: AudioNode | null = null;
  private mediaEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private preampNode: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private mode: 'off' | 'pink' | 'chord' | 'file' = 'off';
  private chordOscs: OscillatorNode[] = [];
  private fileUrl: string | null = null;
  private volume = 0.25;
  private playSeq = 0;

  private clampFilterFreq(freq: number, sampleRate: number): number {
    const safeFreq = Number.isFinite(freq) ? freq : 1000;
    return Math.min(Math.max(safeFreq, 20), sampleRate * 0.48);
  }

  private clampFilterQ(q: number): number {
    const safeQ = Number.isFinite(q) ? q : 1.41;
    return Math.min(Math.max(safeQ, 0.1), 18);
  }

  private computeEffectivePreamp(
    bands: EqBand[],
    enabled: boolean,
    preampDb: number,
    autoPreamp: boolean
  ): number {
    if (!enabled) return 0;
    const rawPreamp = autoPreamp ? computeAutoPreampDb(bands) : preampDb;
    return Number.isFinite(rawPreamp) ? clamp(rawPreamp, PREAMP_MIN_DB, PREAMP_MAX_DB) : 0;
  }

  private createPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const bufferSize = Math.max(1, Math.round(ctx.sampleRate * 3));
    const crossfadeSamples = Math.min(Math.floor(ctx.sampleRate * 0.05), Math.floor(bufferSize / 2));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const out = buffer.getChannelData(0);

    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    const nextSample = () => {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
      b6 = white * 0.115926;
      return sample;
    };

    // Warm up the Paul Kellet IIR filter so sample 0 starts in steady state
    for (let i = 0; i < 1024; i++) {
      nextSample();
    }

    for (let i = 0; i < bufferSize; i++) {
      out[i] = nextSample();
    }

    // Apply a 50ms equal-power crossfade at the loop seam using continuous tail samples
    if (crossfadeSamples > 0) {
      for (let i = 0; i < crossfadeSamples; i++) {
        const tailSample = nextSample();
        const t = i / crossfadeSamples;
        const fadeIn = Math.sin(t * Math.PI * 0.5);
        const fadeOut = Math.cos(t * Math.PI * 0.5);
        out[i] = tailSample * fadeOut + out[i] * fadeIn;
      }
    }

    return buffer;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.preampNode = this.ctx.createGain();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.preampNode.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private rebuildFilterChain(bands: EqBand[], enabled: boolean, preampDb: number, autoPreamp: boolean) {
    if (!this.ctx || !this.preampNode) return;

    // Disconnect old filters
    for (const f of this.filters) {
      f.disconnect();
    }
    this.filters = [];

    const effectivePreamp = this.computeEffectivePreamp(bands, enabled, preampDb, autoPreamp);
    this.preampNode.gain.setTargetAtTime(Math.pow(10, effectivePreamp / 20), this.ctx.currentTime, 0.02);

    if (!enabled || bands.length === 0) {
      this.filters = [];
      return;
    }

    for (const band of bands) {
      const filter = this.ctx.createBiquadFilter();
      filter.type =
        band.type === 'LS' ? 'lowshelf' : band.type === 'HS' ? 'highshelf' : 'peaking';
      filter.frequency.value = this.clampFilterFreq(band.freq, this.ctx.sampleRate);
      filter.gain.value = band.enabled && Number.isFinite(band.gain) ? band.gain : 0;
      filter.Q.value = this.clampFilterQ(band.q);
      this.filters.push(filter);
    }

    for (let i = 0; i < this.filters.length - 1; i++) {
      this.filters[i].connect(this.filters[i + 1]);
    }
    this.filters[this.filters.length - 1].connect(this.preampNode);
  }

  private connectSource(node: AudioNode) {
    if (!this.preampNode) return;
    if (this.filters.length > 0) {
      node.connect(this.filters[0]);
    } else {
      node.connect(this.preampNode);
    }
  }

  public stop() {
    this.playSeq++;
    if (this.sourceNode) {
      try {
        if ('stop' in this.sourceNode && typeof (this.sourceNode as AudioBufferSourceNode).stop === 'function') {
          (this.sourceNode as AudioBufferSourceNode).stop();
        }
        this.sourceNode.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
      this.sourceNode = null;
    }
    for (const osc of this.chordOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore
      }
    }
    this.chordOscs = [];
    if (this.mediaEl) {
      this.mediaEl.pause();
    }
    this.mode = 'off';
  }

  public startPinkNoise(bands: EqBand[], enabled: boolean, preampDb: number, autoPreamp: boolean) {
    this.stop();
    this.playSeq++;
    const ctx = this.ensureContext();
    this.rebuildFilterChain(bands, enabled, preampDb, autoPreamp);

    const buffer = this.createPinkNoiseBuffer(ctx);
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    this.connectSource(noise);
    noise.start();
    this.sourceNode = noise;
    this.mode = 'pink';
  }

  public startWarmChord(bands: EqBand[], enabled: boolean, preampDb: number, autoPreamp: boolean) {
    this.stop();
    this.playSeq++;
    const ctx = this.ensureContext();
    this.rebuildFilterChain(bands, enabled, preampDb, autoPreamp);

    const mix = ctx.createGain();
    mix.gain.value = 0.22;
    // Wide-spectrum lush chord (A1, E2, A2, C#3, G#3, E4, B4)
    const freqs = [55, 82.41, 110, 138.59, 207.65, 329.63, 493.88];
    this.chordOscs = freqs.map((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i < 2 ? 'sawtooth' : 'triangle';
      osc.frequency.value = f;
      osc.detune.value = (i - 3) * 4;
      const g = ctx.createGain();
      g.gain.value = i < 2 ? 0.12 : 0.18;
      osc.connect(g);
      g.connect(mix);
      osc.start();
      return osc;
    });

    this.connectSource(mix);
    this.sourceNode = mix;
    this.mode = 'chord';
  }

  public async startFile(
    file: File,
    bands: EqBand[],
    enabled: boolean,
    preampDb: number,
    autoPreamp: boolean
  ): Promise<boolean> {
    this.stop();
    const seq = ++this.playSeq;
    const ctx = this.ensureContext();
    this.rebuildFilterChain(bands, enabled, preampDb, autoPreamp);

    if (this.fileUrl) {
      URL.revokeObjectURL(this.fileUrl);
    }
    const url = URL.createObjectURL(file);
    this.fileUrl = url;

    if (!this.mediaEl) {
      this.mediaEl = new Audio();
      this.mediaEl.loop = true;
      this.mediaSource = ctx.createMediaElementSource(this.mediaEl);
    }
    const mediaEl = this.mediaEl;
    mediaEl.src = url;
    if (this.mediaSource) {
      this.mediaSource.disconnect();
      this.connectSource(this.mediaSource);
    }
    this.mode = 'file';
    try {
      await mediaEl.play();
      if (seq !== this.playSeq) {
        mediaEl.pause();
        return false;
      }
      return true;
    } catch {
      if (this.fileUrl === url) {
        URL.revokeObjectURL(url);
        this.fileUrl = null;
      }
      if (seq !== this.playSeq) {
        mediaEl.pause();
        return false;
      }
      this.stop();
      return false;
    }
  }

  public update(bands: EqBand[], enabled: boolean, preampDb: number, autoPreamp: boolean) {
    if (!this.ctx || !this.preampNode || this.mode === 'off') return;

    const effectivePreamp = this.computeEffectivePreamp(bands, enabled, preampDb, autoPreamp);
    this.preampNode.gain.setTargetAtTime(Math.pow(10, effectivePreamp / 20), this.ctx.currentTime, 0.02);

    if (!enabled && this.filters.length === 0) {
      return;
    }

    if (this.filters.length !== bands.length) {
      this.rebuildFilterChain(bands, enabled, preampDb, autoPreamp);
      if (this.mode === 'file' && this.mediaSource) {
        this.mediaSource.disconnect();
        this.connectSource(this.mediaSource);
      } else if (this.sourceNode) {
        this.sourceNode.disconnect();
        this.connectSource(this.sourceNode);
      }
      return;
    }

    const sampleRate = this.ctx.sampleRate;
    const now = this.ctx.currentTime;
    bands.forEach((band, i) => {
      const f = this.filters[i];
      if (!f) return;
      const expectedType: BiquadFilterType =
        band.type === 'LS' ? 'lowshelf' : band.type === 'HS' ? 'highshelf' : 'peaking';
      if (f.type !== expectedType) {
        f.type = expectedType;
      }
      f.frequency.setTargetAtTime(this.clampFilterFreq(band.freq, sampleRate), now, 0.02);
      const targetGain = enabled && band.enabled && Number.isFinite(band.gain) ? band.gain : 0;
      f.gain.setTargetAtTime(targetGain, now, 0.02);
      f.Q.setTargetAtTime(this.clampFilterQ(band.q), now, 0.02);
    });
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.25));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public getMode() {
    return this.mode;
  }

  public dispose() {
    this.stop();
    for (const f of this.filters) {
      try {
        f.disconnect();
      } catch {
        // Ignore
      }
    }
    this.filters = [];
    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {
        // Ignore
      }
      this.mediaSource = null;
    }
    if (this.mediaEl) {
      try {
        this.mediaEl.removeAttribute('src');
        this.mediaEl.load();
      } catch {
        // Ignore
      }
      this.mediaEl = null;
    }
    if (this.preampNode) {
      try {
        this.preampNode.disconnect();
      } catch {
        // Ignore
      }
      this.preampNode = null;
    }
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore
      }
      this.masterGain = null;
    }
    this.sourceNode = null;
    this.mode = 'off';
    if (this.fileUrl) {
      URL.revokeObjectURL(this.fileUrl);
      this.fileUrl = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
