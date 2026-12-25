import { describe, it, expect } from 'vitest';
import {
  biquadMagnitudeDb,
  computeAutoPreampDb,
  computeBiquadCoeffs,
  computeCurvePoints,
  computePeakBoostDb,
  compositeResponseDb,
  formatDb,
  formatFreq,
  freqToX,
  xToFreq,
  gainToY,
  yToGain,
} from '../dsp';
import { generateApoConfig, parseApoConfig } from '../apoConfig';
import { EqBand, PREAMP_MIN_DB, makeBandsFromGains } from '../../types/eq';
import { BUILT_IN_PRESETS } from '../../data/presets';

describe('RBJ Biquad DSP math', () => {
  it('returns unity response when gain is 0 dB', () => {
    const coeffs = computeBiquadCoeffs('PK', 1000, 0, 1.41);
    expect(coeffs.b0).toBe(1);
    expect(coeffs.a1).toBe(0);

    const flatBands = makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(Math.abs(compositeResponseDb(flatBands, 1000))).toBeLessThan(0.01);
  });

  it('accurately boosts at center frequency for peaking filter', () => {
    const bands = makeBandsFromGains([0, 0, 0, 0, 0, 6, 0, 0, 0, 0]);
    const resp = compositeResponseDb(bands, 1000);
    expect(resp).toBeCloseTo(6, 1);
  });

  it('accurately boosts low frequencies for LS (low-shelf) and leaves high frequencies near 0 dB', () => {
    const lsBands: EqBand[] = [
      { id: 'ls', freq: 100, gain: 6, q: 0.71, type: 'LS', enabled: true },
    ];
    const lowResp = compositeResponseDb(lsBands, 30);
    const highResp = compositeResponseDb(lsBands, 10000);
    expect(lowResp).toBeGreaterThan(5.0);
    expect(lowResp).toBeLessThan(6.5);
    expect(Math.abs(highResp)).toBeLessThan(0.05);
  });

  it('accurately boosts high frequencies for HS (high-shelf) and leaves low frequencies near 0 dB', () => {
    const hsBands: EqBand[] = [
      { id: 'hs', freq: 8000, gain: 6, q: 0.71, type: 'HS', enabled: true },
    ];
    const highResp = compositeResponseDb(hsBands, 16000);
    const lowResp = compositeResponseDb(hsBands, 100);
    expect(highResp).toBeGreaterThan(4.5);
    expect(highResp).toBeLessThan(6.5);
    expect(Math.abs(lowResp)).toBeLessThan(0.05);
  });

  it('computes negative auto-preamp headroom when bands boost', () => {
    const boosting = makeBandsFromGains([4, 3, 0, 0, 0, 2, 0, 3, 2, 0]);
    const preamp = computeAutoPreampDb(boosting);
    expect(preamp).toBeLessThan(-3);
  });

  it('clamps computeAutoPreampDb at PREAMP_MIN_DB (-18 dB) for extreme multi-band boosts', () => {
    const extremeBoost = makeBandsFromGains([15, 15, 15, 15, 15, 15, 15, 15, 15, 15]);
    const preamp = computeAutoPreampDb(extremeBoost);
    expect(preamp).toBe(PREAMP_MIN_DB);
    expect(preamp).toBe(-18);
  });

  it('returns 0 dB auto-preamp when all bands are flat or cutting', () => {
    const cutting = makeBandsFromGains([-2, -1, 0, -3, -2, 0, 0, -1, -2, 0]);
    expect(computeAutoPreampDb(cutting)).toBe(0);
  });

  it('round-trips freqToX/xToFreq and gainToY/yToGain accurately', () => {
    const x = freqToX(1000, 800);
    expect(xToFreq(x, 800)).toBeCloseTo(1000, 0);

    const y = gainToY(-3.5, 300);
    expect(yToGain(y, 300)).toBeCloseTo(-3.5, 1);
  });

  it('formats Hz and dB values cleanly', () => {
    expect(formatFreq(31.5)).toBe('31.5');
    expect(formatFreq(1000)).toBe('1k');
    expect(formatFreq(16000)).toBe('16k');
    expect(formatDb(3.5)).toBe('+3.5 dB');
    expect(formatDb(-2)).toBe('-2.0 dB');
    expect(formatDb(-0)).toBe('0.0 dB');
  });

  it('computeCurvePoints matches compositeResponseDb at sampled frequencies', () => {
    const bands = makeBandsFromGains([3.5, 2.0, -1.5, -2.5, -1.0, 0.0, 2.0, 4.0, 2.5, 2.0]);
    const points = computeCurvePoints(bands, 64);
    expect(points).toHaveLength(64);

    for (const pt of points) {
      expect(pt.db).toBeCloseTo(compositeResponseDb(bands, pt.freq), 6);
    }
  });

  it('computePeakBoostDb catches a narrow high-Q peak between log-spaced grid points', () => {
    const narrowPeakBands: EqBand[] = [
      { id: 'narrow', freq: 1337, gain: 9, q: 10, type: 'PK', enabled: true },
    ];
    const peak = computePeakBoostDb(narrowPeakBands);
    expect(peak).toBeCloseTo(9, 1);
  });

  it('safely handles NaN, zero, and negative freq and Q without returning NaN', () => {
    const badInputs = [
      { freq: Number.NaN, q: 1.41 },
      { freq: 0, q: 1.41 },
      { freq: -500, q: 1.41 },
      { freq: 1000, q: Number.NaN },
      { freq: 1000, q: 0 },
      { freq: 1000, q: -2 },
    ];

    for (const { freq, q } of badInputs) {
      const coeffs = computeBiquadCoeffs('PK', freq, 6, q);
      expect(Number.isFinite(coeffs.b0)).toBe(true);
      expect(Number.isFinite(coeffs.b1)).toBe(true);
      expect(Number.isFinite(coeffs.b2)).toBe(true);
      expect(Number.isFinite(coeffs.a0)).toBe(true);
      expect(Number.isFinite(coeffs.a1)).toBe(true);
      expect(Number.isFinite(coeffs.a2)).toBe(true);

      const mag = biquadMagnitudeDb(coeffs, freq);
      expect(Number.isFinite(mag)).toBe(true);
      expect(Number.isNaN(mag)).toBe(false);
    }

    const validCoeffs = computeBiquadCoeffs('PK', 1000, 6, 1.41);
    for (const badFreq of [Number.NaN, 0, -100]) {
      expect(biquadMagnitudeDb(validCoeffs, badFreq)).toBe(0);
    }

    const badBands: EqBand[] = [
      { id: 'nan-freq', freq: Number.NaN, gain: 6, q: 1.41, type: 'PK', enabled: true },
      { id: 'zero-freq', freq: 0, gain: 6, q: 1.41, type: 'PK', enabled: true },
      { id: 'neg-freq', freq: -100, gain: 6, q: 1.41, type: 'PK', enabled: true },
      { id: 'nan-q', freq: 1000, gain: 6, q: Number.NaN, type: 'PK', enabled: true },
      { id: 'zero-q', freq: 1000, gain: 6, q: 0, type: 'PK', enabled: true },
      { id: 'neg-q', freq: 1000, gain: 6, q: -1.5, type: 'PK', enabled: true },
    ];

    for (const testFreq of [1000, Number.NaN, 0, -250]) {
      const resp = compositeResponseDb(badBands, testFreq);
      expect(Number.isFinite(resp)).toBe(true);
      expect(Number.isNaN(resp)).toBe(false);
      expect(resp).toBe(0);
    }
  });
});

describe('Equalizer APO config generator & parser', () => {
  it('generates clean bypass comment when disabled', () => {
    const bands = makeBandsFromGains([3, 2, 0, 0, 0, 0, 1, 2, 3, 3]);
    const cfg = generateApoConfig({
      enabled: false,
      preampDb: -3,
      autoPreamp: true,
      deviceSelector: 'INZONE H9 II',
      presetName: 'INZONE H9 II — Studio Balanced',
      bands,
    });
    expect(cfg).toContain('BYPASSED (OFF)');
    expect(cfg).not.toContain('Filter 1:');
  });

  it('round-trips active config cleanly including device selector', () => {
    const bands = makeBandsFromGains([3, 2.5, 0, -2, -1, 0, 1.5, 3, 2, 3.5]);
    const cfg = generateApoConfig({
      enabled: true,
      preampDb: -4,
      autoPreamp: false,
      deviceSelector: 'INZONE H9 II',
      presetName: 'Test H9 II',
      bands,
    });

    expect(cfg).toContain('Filter 1: ON LSC Fc 31.5 Hz Gain 3.0 dB Q 0.71');
    expect(cfg).toContain('Filter 10: ON HSC Fc 16000 Hz Gain 3.5 dB Q 0.71');

    const parsed = parseApoConfig(cfg);
    expect(parsed.deviceSelector).toBe('INZONE H9 II');
    expect(parsed.preampDb).toBeCloseTo(-4, 1);
    expect(parsed.bands.length).toBe(10);
    expect(parsed.bands[0].type).toBe('LS');
    expect(parsed.bands[0].gain).toBeCloseTo(3, 1);
    expect(parsed.bands[9].type).toBe('HS');
    expect(parsed.bands[9].gain).toBeCloseTo(3.5, 1);
  });

  it('sanitizes newline injection in deviceSelector and presetName', () => {
    const bands = makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const cfg = generateApoConfig({
      enabled: true,
      preampDb: 0,
      autoPreamp: false,
      deviceSelector: 'INZONE H9 II\nInclude: evil.txt',
      presetName: 'Normal\nVSTPlugin: bad.dll',
      bands,
    });
    expect(cfg).not.toContain('\nInclude: evil.txt');
    expect(cfg).not.toContain('\nVSTPlugin: bad.dll');
    expect(cfg).toContain('Device: INZONE H9 II Include: evil.txt');
  });
});

describe('Preset library integrity', () => {
  it('has unique IDs and valid 10-band arrays', () => {
    const ids = new Set<string>();
    for (const preset of BUILT_IN_PRESETS) {
      expect(ids.has(preset.id)).toBe(false);
      ids.add(preset.id);
      expect(preset.bands.length).toBe(10);
    }
    expect(BUILT_IN_PRESETS.length).toBeGreaterThanOrEqual(75);
  });

  it('includes dedicated Sony INZONE H9 II presets', () => {
    const h9 = BUILT_IN_PRESETS.filter((p) => p.category === 'inzone-h9-ii');
    expect(h9.length).toBeGreaterThanOrEqual(16);
  });
});
