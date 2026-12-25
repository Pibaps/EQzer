import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditionEngine } from '../auditionEngine';
import { makeBandsFromGains } from '../../types/eq';

class FakeAudioParam {
  value = 0;
  setValueAtTime(v: number) {
    this.value = v;
  }
  setTargetAtTime(v: number) {
    this.value = v;
  }
  linearRampToValueAtTime(v: number) {
    this.value = v;
  }
  exponentialRampToValueAtTime(v: number) {
    this.value = v;
  }
  cancelScheduledValues() {}
}

class FakeNode {
  connections: FakeNode[] = [];
  disconnected = false;
  connect(dest: FakeNode) {
    this.connections.push(dest);
    return dest;
  }
  disconnect() {
    this.disconnected = true;
    this.connections = [];
  }
}

class FakeGainNode extends FakeNode {
  gain = new FakeAudioParam();
}

class FakeIIRFilterNode extends FakeNode {
  feedforward: number[];
  feedback: number[];
  constructor(ff: number[], fb: number[]) {
    super();
    this.feedforward = ff;
    this.feedback = fb;
  }
}

class FakeOscillatorNode extends FakeNode {
  type = 'sine';
  frequency = new FakeAudioParam();
  detune = new FakeAudioParam();
  started = false;
  stopped = false;
  onended: (() => void) | null = null;
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
}

class FakeBufferSourceNode extends FakeNode {
  buffer: unknown = null;
  loop = false;
  started = false;
  stopped = false;
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
}

class FakeAnalyserNode extends FakeNode {
  fftSize = 2048;
  frequencyBinCount = 1024;
  smoothingTimeConstant = 0.8;
  getFloatFrequencyData(arr: Float32Array) {
    arr.fill(-40);
  }
  getFloatTimeDomainData(arr: Float32Array) {
    arr.fill(0.25);
  }
}

class FakeAudioContext {
  sampleRate = 48000;
  currentTime = 0;
  state: AudioContextState = 'running';
  destination = new FakeNode();
  createdIIRFilters: FakeIIRFilterNode[] = [];
  createdGains: FakeGainNode[] = [];
  closed = false;

  resume = vi.fn().mockResolvedValue(undefined);
  close = vi.fn().mockImplementation(async () => {
    this.closed = true;
  });

  createGain() {
    const g = new FakeGainNode();
    this.createdGains.push(g);
    return g;
  }

  createIIRFilter(ff: number[], fb: number[]) {
    const f = new FakeIIRFilterNode(ff, fb);
    this.createdIIRFilters.push(f);
    return f;
  }

  createOscillator() {
    return new FakeOscillatorNode();
  }

  createBufferSource() {
    return new FakeBufferSourceNode();
  }

  createAnalyser() {
    return new FakeAnalyserNode();
  }

  createBuffer(channels: number, length: number, sampleRate: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      getChannelData: (ch: number) => data[ch],
    };
  }
}

describe('AuditionEngine', () => {
  let latestCtx: FakeAudioContext | null = null;

  beforeEach(() => {
    latestCtx = null;
    vi.stubGlobal(
      'AudioContext',
      vi.fn(() => {
        latestCtx = new FakeAudioContext();
        return latestCtx;
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses IIRFilterNode for exact RBJ shelving/peaking parity in preview mode', async () => {
    const engine = new AuditionEngine();
    const bands = makeBandsFromGains([4, 0, 0, 0, 0, 2, 0, 0, 0, -2]);
    await engine.startPinkNoise({
      bands,
      enabled: true,
      preampDb: -4,
      autoPreamp: true,
      bypassWebAudioEq: false,
    });
    expect(engine.getMode()).toBe('pink');
    expect(latestCtx?.createdIIRFilters.length).toBe(10);
    engine.dispose();
  });

  it('bypasses Web Audio EQ filters when Equalizer APO is active on Windows (prevents Double-EQ)', async () => {
    const engine = new AuditionEngine();
    const bands = makeBandsFromGains([5, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    await engine.startPinkNoise({
      bands,
      enabled: true,
      preampDb: -5,
      autoPreamp: true,
      bypassWebAudioEq: true,
    });
    expect(engine.getMode()).toBe('pink');
    expect(latestCtx?.createdIIRFilters.length).toBe(0);
    engine.dispose();
  });

  it('supports warm chord, sine tone, white noise, log sweep, RTA data, and cleans up aux nodes', async () => {
    const engine = new AuditionEngine();
    const opts = {
      bands: makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      enabled: true,
      preampDb: 0,
      autoPreamp: true,
    };

    await engine.startWarmChord(opts);
    expect(engine.getMode()).toBe('chord');
    const gainsBeforeStop = latestCtx?.createdGains.length ?? 0;
    expect(gainsBeforeStop).toBeGreaterThan(5);

    const freqData = engine.getFrequencyData();
    expect(freqData?.bins.length).toBe(1024);
    expect(engine.getPeakLevelDb()).toBeGreaterThan(-20);

    engine.stop();
    expect(engine.getMode()).toBe('off');

    await engine.startSineTone(2500, opts);
    expect(engine.getMode()).toBe('sine');
    expect(engine.getSineFreq()).toBe(2500);
    engine.setSineFreq(4000);
    expect(engine.getSineFreq()).toBe(4000);

    await engine.startWhiteNoise(opts);
    expect(engine.getMode()).toBe('white');

    await engine.startLogSweep(opts, 4);
    expect(engine.getMode()).toBe('sweep');

    engine.dispose();
    expect(latestCtx?.closed).toBe(true);
  });
});
