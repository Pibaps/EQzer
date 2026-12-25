import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditionEngine } from '../auditionEngine';
import { EqBand, PREAMP_MAX_DB, PREAMP_MIN_DB, makeBandsFromGains } from '../../types/eq';

interface MockAudioParam {
  value: number;
  setTargetAtTime: ReturnType<typeof vi.fn>;
}

function createMockParam(initial = 0): MockAudioParam {
  const param: MockAudioParam = {
    value: initial,
    setTargetAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
  };
  return param;
}

class MockGainNode {
  gain = createMockParam(1);
  connect = vi.fn();
  disconnect = vi.fn();
}

class MockBiquadFilterNode {
  type: BiquadFilterType = 'peaking';
  frequency = createMockParam(1000);
  gain = createMockParam(0);
  Q = createMockParam(1);
  connect = vi.fn();
  disconnect = vi.fn();
}

class MockBufferSourceNode {
  buffer: AudioBuffer | null = null;
  loop = false;
  connect = vi.fn();
  disconnect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}

class MockOscillatorNode {
  type: OscillatorType = 'sine';
  frequency = createMockParam(440);
  detune = createMockParam(0);
  connect = vi.fn();
  disconnect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}

class MockMediaElementSourceNode {
  connect = vi.fn();
  disconnect = vi.fn();
}

class MockAudioBuffer {
  private channels: Float32Array[];
  constructor(
    public numberOfChannels: number,
    public length: number,
    public sampleRate: number
  ) {
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(channel: number): Float32Array {
    return this.channels[channel];
  }
}

class MockAudioContext {
  sampleRate = 48000;
  currentTime = 0;
  state: AudioContextState = 'running';
  destination = {};
  gainNodes: MockGainNode[] = [];
  filterNodes: MockBiquadFilterNode[] = [];
  bufferSources: MockBufferSourceNode[] = [];
  oscillators: MockOscillatorNode[] = [];
  mediaSources: MockMediaElementSourceNode[] = [];

  createGain = vi.fn(() => {
    const node = new MockGainNode();
    this.gainNodes.push(node);
    return node;
  });

  createBiquadFilter = vi.fn(() => {
    const node = new MockBiquadFilterNode();
    this.filterNodes.push(node);
    return node;
  });

  createBuffer = vi.fn((channels: number, length: number, sampleRate: number) => {
    return new MockAudioBuffer(channels, length, sampleRate);
  });

  createBufferSource = vi.fn(() => {
    const node = new MockBufferSourceNode();
    this.bufferSources.push(node);
    return node;
  });

  createOscillator = vi.fn(() => {
    const node = new MockOscillatorNode();
    this.oscillators.push(node);
    return node;
  });

  createMediaElementSource = vi.fn(() => {
    const node = new MockMediaElementSourceNode();
    this.mediaSources.push(node);
    return node;
  });

  resume = vi.fn(async () => {
    this.state = 'running';
  });

  close = vi.fn(async () => {
    this.state = 'closed';
  });
}

class MockHTMLAudioElement {
  src = '';
  loop = false;
  playImpl: () => Promise<void> = () => Promise.resolve();
  play = vi.fn(() => this.playImpl());
  pause = vi.fn();
  removeAttribute = vi.fn((attr: string) => {
    if (attr === 'src') this.src = '';
  });
  load = vi.fn();
}

describe('AuditionEngine', () => {
  let contexts: MockAudioContext[];
  let audioEls: MockHTMLAudioElement[];
  let createObjectURLSpy: ReturnType<typeof vi.fn>;
  let revokeObjectURLSpy: ReturnType<typeof vi.fn>;
  let urlCounter: number;

  beforeEach(() => {
    contexts = [];
    audioEls = [];
    urlCounter = 0;

    vi.stubGlobal(
      'AudioContext',
      vi.fn(() => {
        const ctx = new MockAudioContext();
        contexts.push(ctx);
        return ctx;
      })
    );

    vi.stubGlobal(
      'Audio',
      vi.fn(() => {
        const el = new MockHTMLAudioElement();
        audioEls.push(el);
        return el;
      })
    );

    createObjectURLSpy = vi.fn(() => `blob:mock-${++urlCounter}`);
    revokeObjectURLSpy = vi.fn();
    vi.spyOn(URL, 'createObjectURL').mockImplementation(createObjectURLSpy);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revokeObjectURLSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('applies setVolume called before start once AudioContext is created', () => {
    const engine = new AuditionEngine();
    const bands = makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

    engine.setVolume(0.6);
    engine.startPinkNoise(bands, true, 0, false);

    expect(contexts).toHaveLength(1);
    // gainNodes[0] is preampNode, gainNodes[1] is masterGain
    const masterGain = contexts[0].gainNodes[1];
    expect(masterGain.gain.value).toBeCloseTo(0.6, 4);

    // Clamping and NaN safety on setVolume
    engine.setVolume(Number.NaN);
    expect(masterGain.gain.setTargetAtTime).toHaveBeenLastCalledWith(0.25, 0, 0.02);
    engine.setVolume(2.5);
    expect(masterGain.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 0, 0.02);
    engine.setVolume(-1);
    expect(masterGain.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 0, 0.02);

    engine.dispose();
  });

  it('does not rebuild filter chain on update() while bypassed', () => {
    const engine = new AuditionEngine();
    const bands = makeBandsFromGains([3, 2, 0, 0, 0, 0, 0, 2, 3, 2]);

    // Start in bypassed state (enabled = false) -> 0 filters created
    engine.startPinkNoise(bands, false, -3, false);
    const ctx = contexts[0];
    expect(ctx.createBiquadFilter).toHaveBeenCalledTimes(0);

    // Update while still bypassed -> should NOT rebuild filters
    const updatedBands = makeBandsFromGains([5, 4, 1, 0, 0, 0, 0, 1, 4, 5]);
    engine.update(updatedBands, false, -5, false);
    expect(ctx.createBiquadFilter).toHaveBeenCalledTimes(0);

    // Enabling EQ should now build the 10-band filter chain
    engine.update(updatedBands, true, -5, false);
    expect(ctx.createBiquadFilter).toHaveBeenCalledTimes(10);

    engine.dispose();
  });

  it('handles startFile race when stop() is called before play() resolves', async () => {
    const engine = new AuditionEngine();
    const bands = makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    let resolvePlay!: () => void;

    vi.stubGlobal(
      'Audio',
      vi.fn(() => {
        const el = new MockHTMLAudioElement();
        el.playImpl = () =>
          new Promise<void>((resolve) => {
            resolvePlay = resolve;
          });
        audioEls.push(el);
        return el;
      })
    );

    const file = new Blob(['audio'], { type: 'audio/mpeg' }) as unknown as File;
    const playPromise = engine.startFile(file, bands, true, 0, false);

    // User stops before play() resolves
    engine.stop();
    expect(engine.getMode()).toBe('off');

    resolvePlay();
    const started = await playPromise;

    expect(started).toBe(false);
    expect(engine.getMode()).toBe('off');
    expect(audioEls[0].pause).toHaveBeenCalledTimes(2); // once in stop(), once on stale resolve

    engine.dispose();
  });

  it('handles startFile race when startPinkNoise() is called before play() resolves or rejects', async () => {
    const engine = new AuditionEngine();
    const bands = makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

    // Case 1: play() resolves after startPinkNoise()
    let resolvePlay!: () => void;
    vi.stubGlobal(
      'Audio',
      vi.fn(() => {
        const el = new MockHTMLAudioElement();
        el.playImpl = () =>
          new Promise<void>((resolve) => {
            resolvePlay = resolve;
          });
        audioEls.push(el);
        return el;
      })
    );

    const file1 = new Blob(['audio1'], { type: 'audio/mpeg' }) as unknown as File;
    const p1 = engine.startFile(file1, bands, true, 0, false);

    engine.startPinkNoise(bands, true, 0, false);
    expect(engine.getMode()).toBe('pink');
    const pinkSource = contexts[0].bufferSources[0];

    resolvePlay();
    expect(await p1).toBe(false);
    // Pink noise must NOT have been stopped by the stale startFile resolution
    expect(engine.getMode()).toBe('pink');
    expect(pinkSource.stop).not.toHaveBeenCalled();

    // Case 2: play() rejects after startPinkNoise()
    let rejectPlay!: (err: Error) => void;
    audioEls[0].playImpl = () =>
      new Promise<void>((_, reject) => {
        rejectPlay = reject;
      });

    const file2 = new Blob(['audio2'], { type: 'audio/mpeg' }) as unknown as File;
    const p2 = engine.startFile(file2, bands, true, 0, false);
    const createdUrl2 = createObjectURLSpy.mock.results[createObjectURLSpy.mock.results.length - 1].value;

    engine.startPinkNoise(bands, true, 0, false);
    expect(engine.getMode()).toBe('pink');
    const pinkSource2 = contexts[0].bufferSources[1];

    rejectPlay(new Error('NotAllowedError'));
    expect(await p2).toBe(false);
    // Pink noise stays active and stale blob URL is revoked
    expect(engine.getMode()).toBe('pink');
    expect(pinkSource2.stop).not.toHaveBeenCalled();
    expect(revokeObjectURLSpy).toHaveBeenCalledWith(createdUrl2);

    engine.dispose();
  });

  it('guards NaN and out-of-range preamp values without passing NaN to GainNode', () => {
    const engine = new AuditionEngine();
    const bands: EqBand[] = [
      { id: 'b0', freq: 1000, gain: 3, q: 1.41, type: 'PK', enabled: true },
    ];

    engine.startPinkNoise(bands, true, Number.NaN, false);
    const preampNode = contexts[0].gainNodes[0];

    // NaN preamp falls back to 0 dB -> linear gain 1
    expect(preampNode.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 0, 0.02);

    // Out-of-range negative preamp clamps to PREAMP_MIN_DB
    engine.update(bands, true, -999, false);
    const minGain = Math.pow(10, PREAMP_MIN_DB / 20);
    expect(preampNode.gain.setTargetAtTime.mock.calls.at(-1)?.[0]).toBeCloseTo(minGain, 6);

    // Out-of-range positive preamp clamps to PREAMP_MAX_DB
    engine.update(bands, true, 999, false);
    const maxGain = Math.pow(10, PREAMP_MAX_DB / 20);
    expect(preampNode.gain.setTargetAtTime.mock.calls.at(-1)?.[0]).toBeCloseTo(maxGain, 6);

    // Infinity falls back to 0 dB -> linear gain 1
    engine.update(bands, true, Number.POSITIVE_INFINITY, false);
    expect(preampNode.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 0, 0.02);

    engine.dispose();
  });

  it('cleans up mediaEl, blob URL, nodes, and AudioContext on dispose()', async () => {
    const engine = new AuditionEngine();
    const bands = makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const file = new Blob(['audio'], { type: 'audio/mpeg' }) as unknown as File;

    const ok = await engine.startFile(file, bands, true, 0, false);
    expect(ok).toBe(true);
    expect(engine.getMode()).toBe('file');

    const ctx = contexts[0];
    const mediaEl = audioEls[0];
    const mediaSource = ctx.mediaSources[0];
    const preampNode = ctx.gainNodes[0];
    const masterGain = ctx.gainNodes[1];

    engine.dispose();

    expect(engine.getMode()).toBe('off');
    expect(mediaEl.pause).toHaveBeenCalled();
    expect(mediaEl.removeAttribute).toHaveBeenCalledWith('src');
    expect(mediaEl.load).toHaveBeenCalled();
    expect(mediaSource.disconnect).toHaveBeenCalled();
    expect(preampNode.disconnect).toHaveBeenCalled();
    expect(masterGain.disconnect).toHaveBeenCalled();
    expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:mock-1');
    expect(ctx.close).toHaveBeenCalled();
  });
});
