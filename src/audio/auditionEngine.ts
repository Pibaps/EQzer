import { DEFAULT_SAFETY_MARGIN_DB, EqBand, PREAMP_MAX_DB, PREAMP_MIN_DB } from '../types/eq';
import { clamp, computeAutoPreampDb, computeBiquadCoeffs } from './dsp';

export type AuditionMode = 'off' | 'pink' | 'white' | 'sine' | 'sweep' | 'chord' | 'file';

export interface AuditionOptions {
  bands: EqBand[];
  enabled: boolean;
  preampDb: number;
  autoPreamp: boolean;
  safetyMarginDb?: number;
  /**
   * When true (Equalizer APO is actively hooked on Windows), Web Audio bypasses its own EQ
   * filters so the signal is equalized ONCE by Equalizer APO instead of double-equalized.
   */
  bypassWebAudioEq?: boolean;
  soloBandId?: string | null;
  loudnessOffsetDb?: number;
  channelBalanceDb?: number;
}

export interface FilePlaybackState {
  fileName: string | null;
  currentTime: number;
  duration: number;
  paused: boolean;
}

const RAMP_SEC = 0.02;

/**
 * Studio-grade Web Audio API audition engine with:
 * - Zero Double-EQ guard when Equalizer APO is active on Windows
 * - Exact RBJ IIRFilterNode parity for shelving/parametric filters (fixes Web Audio BiquadFilterNode Q bug)
 * - True independent L/R stereo routing & balance attenuation via ChannelSplitter/ChannelMerger
 * - APO-aligned DSP order: source -> preamp -> filters -> analyser -> masterGain -> destination
 * - Smooth 20 ms fade ramps to prevent clicks and pops
 * - Stereo Pink Noise, White Noise, Pure Sine (adjustable), Log Sine Sweep, Warm Chord, and Local File transport
 * - Live RTA FFT spectrum & True Peak VU meter via AnalyserNode
 */
export class AuditionEngine {
  private ctx: AudioContext | null = null;
  private sourceNode: AudioNode | null = null;
  private auxNodes: AudioNode[] = [];
  private mediaEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private filters: AudioNode[] = [];
  private preampNode: GainNode | null = null;
  private fadeGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private mode: AuditionMode = 'off';
  private onModeChange: ((mode: AuditionMode) => void) | null = null;
  private chordOscs: OscillatorNode[] = [];
  private sineOsc: OscillatorNode | null = null;
  private sineFreq = 1000;
  private fileUrl: string | null = null;
  private fileName: string | null = null;
  private volume = 0.25;
  private playSeq = 0;
  private pinkNoiseCache = new Map<number, AudioBuffer>();
  private whiteNoiseCache = new Map<number, AudioBuffer>();
  private fftData: Float32Array<ArrayBuffer> | null = null;
  private timeData: Float32Array<ArrayBuffer> | null = null;
  private lastFilterSignature = '';
  private chainConnected = false;

  public setOnModeChange(cb: ((mode: AuditionMode) => void) | null) {
    this.onModeChange = cb;
  }

  private setMode(next: AuditionMode) {
    if (this.mode !== next) {
      this.mode = next;
      this.onModeChange?.(next);
    }
  }

  private computeEffectivePreamp(opts: AuditionOptions): number {
    // True bypass when Master EQ is OFF — never apply loudness match offset while bypassed
    if (!opts.enabled) return 0;
    if (opts.bypassWebAudioEq) return opts.loudnessOffsetDb ?? 0;
    const sr = this.ctx?.sampleRate ?? 48000;
    const rawPreamp = opts.autoPreamp
      ? computeAutoPreampDb(opts.bands, opts.safetyMarginDb ?? DEFAULT_SAFETY_MARGIN_DB, sr)
      : opts.preampDb;
    const base = Number.isFinite(rawPreamp) ? clamp(rawPreamp, PREAMP_MIN_DB, PREAMP_MAX_DB) : 0;
    return clamp(base + (opts.loudnessOffsetDb ?? 0), PREAMP_MIN_DB - 12, PREAMP_MAX_DB);
  }

  private createStereoPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const cached = this.pinkNoiseCache.get(ctx.sampleRate);
    if (cached) return cached;

    // 8-second stereo loop to avoid audible periodicity
    const durationSec = 8;
    const bufferSize = Math.max(1, Math.round(ctx.sampleRate * durationSec));
    const crossfadeSamples = Math.min(
      Math.floor(ctx.sampleRate * 0.08),
      Math.floor(bufferSize / 2)
    );
    const buffer = ctx.createBuffer(2, bufferSize, ctx.sampleRate);

    // Sample-rate-scaled Paul Kellet pole adjustment (calibrated at 44.1 kHz)
    const srRatio = 44100 / Math.max(8000, ctx.sampleRate);
    const scalePole = (p: number) => Math.pow(Math.abs(p), srRatio) * Math.sign(p);
    const p0 = scalePole(0.99886);
    const p1 = scalePole(0.99332);
    const p2 = scalePole(0.969);
    const p3 = scalePole(0.8665);
    const p4 = scalePole(0.55);
    const p5 = -0.7616 * Math.min(1, srRatio);

    for (let ch = 0; ch < 2; ch++) {
      const out = buffer.getChannelData(ch);
      let b0 = 0,
        b1 = 0,
        b2 = 0,
        b3 = 0,
        b4 = 0,
        b5 = 0,
        b6 = 0;

      const nextSample = () => {
        const white = Math.random() * 2 - 1;
        b0 = p0 * b0 + white * 0.0555179;
        b1 = p1 * b1 + white * 0.0750759;
        b2 = p2 * b2 + white * 0.153852;
        b3 = p3 * b3 + white * 0.3104856;
        b4 = p4 * b4 + white * 0.5329522;
        b5 = p5 * b5 - white * 0.016898;
        const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
        b6 = white * 0.115926;
        return sample;
      };

      for (let i = 0; i < 1024; i++) nextSample();
      for (let i = 0; i < bufferSize; i++) out[i] = nextSample();

      if (crossfadeSamples > 0) {
        for (let i = 0; i < crossfadeSamples; i++) {
          const tail = nextSample();
          const t = i / crossfadeSamples;
          out[i] = tail * Math.cos(t * Math.PI * 0.5) + out[i] * Math.sin(t * Math.PI * 0.5);
        }
      }
    }

    this.pinkNoiseCache.set(ctx.sampleRate, buffer);
    return buffer;
  }

  private createStereoWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const cached = this.whiteNoiseCache.get(ctx.sampleRate);
    if (cached) return cached;

    const bufferSize = Math.max(1, Math.round(ctx.sampleRate * 4));
    const buffer = ctx.createBuffer(2, bufferSize, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = buffer.getChannelData(ch);
      for (let i = 0; i < bufferSize; i++) {
        out[i] = (Math.random() * 2 - 1) * 0.16;
      }
    }
    this.whiteNoiseCache.set(ctx.sampleRate, buffer);
    return buffer;
  }

  private async ensureContext(): Promise<AudioContext> {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.preampNode = this.ctx.createGain();
      this.fadeGain = this.ctx.createGain();
      this.fadeGain.gain.value = 0;
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      if (typeof this.ctx.createAnalyser === 'function') {
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 2048;
        this.analyser.smoothingTimeConstant = 0.78;
        this.fftData = new Float32Array(new ArrayBuffer(this.analyser.frequencyBinCount * 4));
        this.timeData = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
        this.fadeGain.connect(this.analyser);
        this.analyser.connect(this.masterGain);
      } else {
        this.fadeGain.connect(this.masterGain);
      }
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Browser autoplay policy may defer until user gesture
      }
    }
    return this.ctx;
  }

  private buildFilterNode(ctx: AudioContext, band: EqBand): AudioNode | null {
    const coeffs = computeBiquadCoeffs(band.type, band.freq, band.gain, band.q, ctx.sampleRate);
    // Prefer IIRFilterNode for exact RBJ mathematical parity (fixes Web Audio BiquadFilterNode ignoring Q on shelves)
    if (typeof ctx.createIIRFilter === 'function') {
      return ctx.createIIRFilter([coeffs.b0, coeffs.b1, coeffs.b2], [1, coeffs.a1, coeffs.a2]);
    }
    // Fallback for test environments without createIIRFilter
    const f = ctx.createBiquadFilter();
    f.type =
      band.type === 'LS'
        ? 'lowshelf'
        : band.type === 'HS'
          ? 'highshelf'
          : band.type === 'HP'
            ? 'highpass'
            : band.type === 'LP'
              ? 'lowpass'
              : band.type === 'NO'
                ? 'notch'
                : band.type === 'BP'
                  ? 'bandpass'
                  : band.type === 'AP'
                    ? 'allpass'
                    : 'peaking';
    f.frequency.value = clamp(band.freq, 20, ctx.sampleRate * 0.48);
    f.gain.value = band.enabled && Number.isFinite(band.gain) ? band.gain : 0;
    f.Q.value = clamp(band.q, 0.1, 18);
    return f;
  }

  private computeFilterSignature(opts: AuditionOptions): string {
    if (opts.soloBandId) {
      const solo = opts.bands.find((b) => b.id === opts.soloBandId);
      if (solo) {
        return `solo:${solo.id}:${solo.freq.toFixed(1)}:${solo.q.toFixed(2)}`;
      }
    }
    if (!opts.enabled || opts.bypassWebAudioEq) {
      return 'bypass';
    }
    const bal = clamp(opts.channelBalanceDb ?? 0, -6, 6).toFixed(1);
    const bandSig = opts.bands
      .map(
        (b) =>
          `${b.enabled ? 1 : 0}:${b.channel ?? 'all'}:${b.type}:${b.freq.toFixed(1)}:${b.gain.toFixed(2)}:${b.q.toFixed(2)}`
      )
      .join('|');
    return `bal:${bal}|${bandSig}`;
  }

  private chainSerial(input: AudioNode, nodes: AudioNode[], output: AudioNode) {
    if (nodes.length === 0) {
      input.connect(output);
      return;
    }
    input.connect(nodes[0]);
    for (let i = 0; i < nodes.length - 1; i++) {
      nodes[i].connect(nodes[i + 1]);
    }
    nodes[nodes.length - 1].connect(output);
  }

  private rebuildFilterChain(opts: AuditionOptions) {
    if (!this.ctx || !this.preampNode || !this.fadeGain) return;

    const now = this.ctx.currentTime;
    const effectivePreamp = this.computeEffectivePreamp(opts);
    this.preampNode.gain.setTargetAtTime(Math.pow(10, effectivePreamp / 20), now, RAMP_SEC);

    const sig = this.computeFilterSignature(opts);
    if (sig === this.lastFilterSignature && this.chainConnected) {
      return;
    }
    this.lastFilterSignature = sig;

    try {
      this.preampNode.disconnect();
    } catch {
      // Safe disconnect
    }
    for (const f of this.filters) {
      try {
        f.disconnect();
      } catch {
        // Safe disconnect
      }
    }
    this.filters = [];
    this.chainConnected = true;

    // Solo band mode: isolate frequency band with a bandpass filter
    if (opts.soloBandId) {
      const soloBand = opts.bands.find((b) => b.id === opts.soloBandId);
      if (soloBand) {
        const bpNode = this.buildFilterNode(this.ctx, {
          ...soloBand,
          type: 'BP',
          enabled: true,
        });
        if (bpNode) {
          this.filters.push(bpNode);
          this.preampNode.connect(bpNode);
          bpNode.connect(this.fadeGain);
          return;
        }
      }
    }

    // If bypassed or Equalizer APO is active on Windows, route directly without double-EQ
    if (!opts.enabled || opts.bypassWebAudioEq) {
      this.preampNode.connect(this.fadeGain);
      return;
    }

    const activeBands = opts.bands.filter((b) => b.enabled);
    const balance = clamp(opts.channelBalanceDb ?? 0, -6, 6);
    const hasBalance = Math.abs(balance) >= 0.05;
    const hasSplit = activeBands.some((b) => b.channel === 'L' || b.channel === 'R');

    // Stereo split path when per-channel L/R bands or balance attenuation are active
    if (
      (hasSplit || hasBalance) &&
      typeof this.ctx.createChannelSplitter === 'function' &&
      typeof this.ctx.createChannelMerger === 'function'
    ) {
      const allNodes: AudioNode[] = [];
      for (const band of activeBands) {
        if (!band.channel || band.channel === 'all') {
          const node = this.buildFilterNode(this.ctx, band);
          if (node) {
            allNodes.push(node);
            this.filters.push(node);
          }
        }
      }

      const splitter = this.ctx.createChannelSplitter(2);
      const merger = this.ctx.createChannelMerger(2);
      const leftGain = this.ctx.createGain();
      const rightGain = this.ctx.createGain();
      leftGain.gain.value = balance > 0 ? Math.pow(10, -balance / 20) : 1;
      rightGain.gain.value = balance < 0 ? Math.pow(10, balance / 20) : 1;
      this.filters.push(splitter, merger, leftGain, rightGain);

      this.chainSerial(this.preampNode, allNodes, splitter);

      const leftNodes: AudioNode[] = [leftGain];
      const rightNodes: AudioNode[] = [rightGain];
      for (const band of activeBands) {
        if (band.channel === 'L') {
          const node = this.buildFilterNode(this.ctx, band);
          if (node) {
            leftNodes.push(node);
            this.filters.push(node);
          }
        } else if (band.channel === 'R') {
          const node = this.buildFilterNode(this.ctx, band);
          if (node) {
            rightNodes.push(node);
            this.filters.push(node);
          }
        }
      }

      splitter.connect(leftNodes[0], 0);
      for (let i = 0; i < leftNodes.length - 1; i++) {
        leftNodes[i].connect(leftNodes[i + 1]);
      }
      leftNodes[leftNodes.length - 1].connect(merger, 0, 0);

      splitter.connect(rightNodes[0], 1);
      for (let i = 0; i < rightNodes.length - 1; i++) {
        rightNodes[i].connect(rightNodes[i + 1]);
      }
      rightNodes[rightNodes.length - 1].connect(merger, 0, 1);

      merger.connect(this.fadeGain);
      return;
    }

    for (const band of activeBands) {
      const node = this.buildFilterNode(this.ctx, band);
      if (node) this.filters.push(node);
    }

    // APO-aligned DSP order: preamp -> filter chain -> fadeGain -> analyser -> masterGain
    this.chainSerial(this.preampNode, this.filters, this.fadeGain);
  }

  private fadeIn(ctx: AudioContext) {
    if (!this.fadeGain) return;
    const now = ctx.currentTime;
    if (typeof this.fadeGain.gain.cancelScheduledValues === 'function') {
      this.fadeGain.gain.cancelScheduledValues(now);
    }
    if (typeof this.fadeGain.gain.linearRampToValueAtTime === 'function') {
      this.fadeGain.gain.setValueAtTime(0, now);
      this.fadeGain.gain.linearRampToValueAtTime(1, now + RAMP_SEC);
    } else {
      this.fadeGain.gain.setTargetAtTime(1, now, RAMP_SEC);
    }
  }

  private connectSource(node: AudioNode) {
    if (!this.preampNode) return;
    node.connect(this.preampNode);
  }

  public stop(revokeFile = false) {
    this.playSeq++;
    if (this.fadeGain && this.ctx) {
      const now = this.ctx.currentTime;
      if (typeof this.fadeGain.gain.cancelScheduledValues === 'function') {
        this.fadeGain.gain.cancelScheduledValues(now);
      }
      this.fadeGain.gain.setTargetAtTime(0, now, 0.008);
    }
    if (this.sourceNode) {
      try {
        if (
          'stop' in this.sourceNode &&
          typeof (this.sourceNode as AudioBufferSourceNode).stop === 'function'
        ) {
          (this.sourceNode as AudioBufferSourceNode).stop();
        }
        this.sourceNode.disconnect();
      } catch {
        // Already stopped
      }
      this.sourceNode = null;
    }
    for (const osc of this.chordOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Already stopped
      }
    }
    this.chordOscs = [];
    if (this.sineOsc) {
      try {
        this.sineOsc.stop();
        this.sineOsc.disconnect();
      } catch {
        // Already stopped
      }
      this.sineOsc = null;
    }
    for (const aux of this.auxNodes) {
      try {
        aux.disconnect();
      } catch {
        // Already disconnected
      }
    }
    this.auxNodes = [];

    if (this.mediaEl) {
      this.mediaEl.pause();
      if (revokeFile && this.fileUrl) {
        URL.revokeObjectURL(this.fileUrl);
        this.fileUrl = null;
        this.fileName = null;
      }
    }
    this.setMode('off');
  }

  private normalizeOptions(
    optsOrBands: AuditionOptions | EqBand[],
    enabled?: boolean,
    preampDb?: number,
    autoPreamp?: boolean
  ): AuditionOptions {
    if (Array.isArray(optsOrBands)) {
      return {
        bands: optsOrBands,
        enabled: enabled ?? true,
        preampDb: preampDb ?? 0,
        autoPreamp: autoPreamp ?? true,
      };
    }
    return optsOrBands;
  }

  public async startPinkNoise(
    optsOrBands: AuditionOptions | EqBand[],
    enabled?: boolean,
    preampDb?: number,
    autoPreamp?: boolean
  ) {
    const opts = this.normalizeOptions(optsOrBands, enabled, preampDb, autoPreamp);
    this.stop();
    const seq = ++this.playSeq;
    const ctx = await this.ensureContext();
    if (seq !== this.playSeq) return;
    this.rebuildFilterChain(opts);

    const buffer = this.createStereoPinkNoiseBuffer(ctx);
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    this.connectSource(noise);
    this.fadeIn(ctx);
    noise.start();
    this.sourceNode = noise;
    this.setMode('pink');
  }

  public async startWhiteNoise(opts: AuditionOptions) {
    this.stop();
    const seq = ++this.playSeq;
    const ctx = await this.ensureContext();
    if (seq !== this.playSeq) return;
    this.rebuildFilterChain(opts);

    const buffer = this.createStereoWhiteNoiseBuffer(ctx);
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    this.connectSource(noise);
    this.fadeIn(ctx);
    noise.start();
    this.sourceNode = noise;
    this.setMode('white');
  }

  public async startSineTone(freqHz: number, opts: AuditionOptions) {
    this.stop();
    const seq = ++this.playSeq;
    this.sineFreq = clamp(freqHz, 20, 20000);
    const ctx = await this.ensureContext();
    if (seq !== this.playSeq) return;
    this.rebuildFilterChain(opts);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = this.sineFreq;
    const g = ctx.createGain();
    g.gain.value = 0.25;
    osc.connect(g);
    this.connectSource(g);
    this.fadeIn(ctx);
    osc.start();
    this.sineOsc = osc;
    this.sourceNode = osc;
    this.auxNodes.push(g);
    this.setMode('sine');
  }

  public setSineFreq(freqHz: number) {
    this.sineFreq = clamp(freqHz, 20, 20000);
    if (this.sineOsc && this.ctx && this.mode === 'sine') {
      this.sineOsc.frequency.setTargetAtTime(this.sineFreq, this.ctx.currentTime, 0.015);
    }
  }

  public getSineFreq(): number {
    return this.sineFreq;
  }

  public async startLogSweep(opts: AuditionOptions, durationSec = 8) {
    this.stop();
    const seq = ++this.playSeq;
    const ctx = await this.ensureContext();
    if (seq !== this.playSeq) return;
    this.rebuildFilterChain(opts);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(20, now);
    if (typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
      osc.frequency.exponentialRampToValueAtTime(20000, now + durationSec);
    }
    const g = ctx.createGain();
    g.gain.value = 0.22;
    osc.connect(g);
    this.connectSource(g);
    this.fadeIn(ctx);
    osc.start(now);
    osc.stop(now + durationSec + 0.05);
    osc.onended = () => {
      if (this.mode === 'sweep' && this.sourceNode === osc) {
        this.stop();
      }
    };
    this.sourceNode = osc;
    this.auxNodes.push(g);
    this.setMode('sweep');
  }

  public async startWarmChord(
    optsOrBands: AuditionOptions | EqBand[],
    enabled?: boolean,
    preampDb?: number,
    autoPreamp?: boolean
  ) {
    const opts = this.normalizeOptions(optsOrBands, enabled, preampDb, autoPreamp);
    this.stop();
    const seq = ++this.playSeq;
    const ctx = await this.ensureContext();
    if (seq !== this.playSeq) return;
    this.rebuildFilterChain(opts);

    const mix = ctx.createGain();
    mix.gain.value = 0.2;
    // Full-spectrum chord including upper harmonic sheen (55 Hz up to 10.5 kHz harmonics)
    const freqs = [55, 82.41, 110, 164.81, 220, 329.63, 659.25, 1318.5, 2637.02];
    this.chordOscs = freqs.map((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i < 2 ? 'sawtooth' : i < 6 ? 'triangle' : 'sine';
      osc.frequency.value = f;
      osc.detune.value = (i - 4) * 3.5;
      const g = ctx.createGain();
      g.gain.value = i < 2 ? 0.11 : i < 6 ? 0.14 : 0.04;
      osc.connect(g);
      g.connect(mix);
      this.auxNodes.push(g);
      osc.start();
      return osc;
    });

    this.connectSource(mix);
    this.fadeIn(ctx);
    this.sourceNode = mix;
    this.setMode('chord');
  }

  public async startFile(
    file: File,
    optsOrBands: AuditionOptions | EqBand[],
    enabled?: boolean,
    preampDb?: number,
    autoPreamp?: boolean
  ): Promise<boolean> {
    const opts = this.normalizeOptions(optsOrBands, enabled, preampDb, autoPreamp);
    this.stop();
    const seq = ++this.playSeq;
    const ctx = await this.ensureContext();
    if (seq !== this.playSeq) return false;
    this.rebuildFilterChain(opts);

    if (this.fileUrl) {
      URL.revokeObjectURL(this.fileUrl);
    }
    const url = URL.createObjectURL(file);
    this.fileUrl = url;
    this.fileName = file.name;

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
    this.fadeIn(ctx);
    this.setMode('file');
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
        this.fileName = null;
      }
      if (seq !== this.playSeq) {
        mediaEl.pause();
        return false;
      }
      this.stop();
      return false;
    }
  }

  public toggleFilePause(): boolean {
    if (this.mode !== 'file' || !this.mediaEl) return false;
    if (this.mediaEl.paused) {
      void this.mediaEl.play().catch(() => {});
      return false;
    }
    this.mediaEl.pause();
    return true;
  }

  public seekFile(timeSec: number) {
    if (this.mediaEl && Number.isFinite(timeSec) && Number.isFinite(this.mediaEl.duration)) {
      this.mediaEl.currentTime = clamp(timeSec, 0, this.mediaEl.duration);
    }
  }

  public getFileState(): FilePlaybackState {
    return {
      fileName: this.fileName,
      currentTime: this.mediaEl?.currentTime ?? 0,
      duration: Number.isFinite(this.mediaEl?.duration) ? (this.mediaEl?.duration ?? 0) : 0,
      paused: this.mediaEl ? this.mediaEl.paused : true,
    };
  }

  public update(
    optsOrBands: AuditionOptions | EqBand[],
    enabled?: boolean,
    preampDb?: number,
    autoPreamp?: boolean
  ) {
    if (!this.ctx || !this.preampNode || this.mode === 'off') return;
    const opts = this.normalizeOptions(optsOrBands, enabled, preampDb, autoPreamp);
    this.rebuildFilterChain(opts);
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.25));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, RAMP_SEC);
    }
  }

  public getMode(): AuditionMode {
    return this.mode;
  }

  public getSampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  /**
   * Returns current RTA FFT frequency bins in dB (for live spectrum overlay in EqGraph).
   */
  public getFrequencyData(): { bins: Float32Array; sampleRate: number } | null {
    if (!this.analyser || !this.fftData || !this.ctx || this.mode === 'off') return null;
    this.analyser.getFloatFrequencyData(this.fftData);
    return { bins: this.fftData, sampleRate: this.ctx.sampleRate };
  }

  /**
   * Returns instantaneous peak output level in dBFS (for VU / clipping LED).
   */
  public getPeakLevelDb(): number {
    if (!this.analyser || !this.timeData || this.mode === 'off') return -96;
    this.analyser.getFloatTimeDomainData(this.timeData);
    let maxAbs = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const a = Math.abs(this.timeData[i]);
      if (a > maxAbs) maxAbs = a;
    }
    if (maxAbs <= 1e-5) return -96;
    return 20 * Math.log10(maxAbs);
  }

  public dispose() {
    this.onModeChange = null;
    this.stop(true);
    for (const f of this.filters) {
      try {
        f.disconnect();
      } catch {
        // Ignore
      }
    }
    this.filters = [];
    this.lastFilterSignature = '';
    this.chainConnected = false;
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
    for (const node of [this.preampNode, this.fadeGain, this.analyser, this.masterGain]) {
      if (node) {
        try {
          node.disconnect();
        } catch {
          // Ignore
        }
      }
    }
    this.preampNode = null;
    this.fadeGain = null;
    this.analyser = null;
    this.masterGain = null;
    this.sourceNode = null;
    this.mode = 'off';
    this.pinkNoiseCache.clear();
    this.whiteNoiseCache.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {
        // Ignore close errors during teardown
      });
      this.ctx = null;
    }
  }
}
