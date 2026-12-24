import { EqBand } from '../types/eq';
import { computeAutoPreampDb } from './dsp';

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

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.preampNode = this.ctx.createGain();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.25;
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

    const effectivePreamp = enabled
      ? autoPreamp
        ? computeAutoPreampDb(bands)
        : preampDb
      : 0;
    this.preampNode.gain.setTargetAtTime(Math.pow(10, effectivePreamp / 20), this.ctx.currentTime, 0.02);

    if (!enabled || bands.length === 0) {
      this.filters = [];
      return;
    }

    for (const band of bands) {
      const filter = this.ctx.createBiquadFilter();
      filter.type =
        band.type === 'LS' ? 'lowshelf' : band.type === 'HS' ? 'highshelf' : 'peaking';
      filter.frequency.value = band.freq;
      filter.gain.value = band.enabled ? band.gain : 0;
      filter.Q.value = band.q;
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
    const ctx = this.ensureContext();
    this.rebuildFilterChain(bands, enabled, preampDb, autoPreamp);

    const bufferSize = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const out = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
      b6 = white * 0.115926;
    }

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

  public startFile(file: File, bands: EqBand[], enabled: boolean, preampDb: number, autoPreamp: boolean) {
    this.stop();
    const ctx = this.ensureContext();
    this.rebuildFilterChain(bands, enabled, preampDb, autoPreamp);

    if (this.fileUrl) {
      URL.revokeObjectURL(this.fileUrl);
    }
    this.fileUrl = URL.createObjectURL(file);

    if (!this.mediaEl) {
      this.mediaEl = new Audio();
      this.mediaEl.loop = true;
      this.mediaSource = ctx.createMediaElementSource(this.mediaEl);
    }
    this.mediaEl.src = this.fileUrl;
    if (this.mediaSource) {
      this.mediaSource.disconnect();
      this.connectSource(this.mediaSource);
    }
    void this.mediaEl.play();
    this.mode = 'file';
  }

  public update(bands: EqBand[], enabled: boolean, preampDb: number, autoPreamp: boolean) {
    if (!this.ctx || !this.preampNode || this.mode === 'off') return;

    const effectivePreamp = enabled
      ? autoPreamp
        ? computeAutoPreampDb(bands)
        : preampDb
      : 0;
    this.preampNode.gain.setTargetAtTime(Math.pow(10, effectivePreamp / 20), this.ctx.currentTime, 0.02);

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

    bands.forEach((band, i) => {
      const f = this.filters[i];
      if (!f) return;
      const expectedType: BiquadFilterType =
        band.type === 'LS' ? 'lowshelf' : band.type === 'HS' ? 'highshelf' : 'peaking';
      if (f.type !== expectedType) {
        f.type = expectedType;
      }
      f.frequency.setTargetAtTime(band.freq, this.ctx!.currentTime, 0.02);
      f.gain.setTargetAtTime(enabled && band.enabled ? band.gain : 0, this.ctx!.currentTime, 0.02);
      f.Q.setTargetAtTime(band.q, this.ctx!.currentTime, 0.02);
    });
  }

  public setVolume(vol: number) {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1, vol)), this.ctx.currentTime, 0.02);
    }
  }

  public getMode() {
    return this.mode;
  }

  public dispose() {
    this.stop();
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
