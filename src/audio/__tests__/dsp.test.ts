import { describe, expect, it } from 'vitest';
import {
  biquadMagnitudeDb,
  bwOctToQ,
  computeAutoPreampDb,
  computeBiquadCoeffs,
  computeCurvePoints,
  computePeakBoostDb,
  cornerToCenterShelfFreq,
  detectClippingRisk,
  shelfSlopeToQ,
} from '../dsp';
import { EqBand, makeBandsFromGains } from '../../types/eq';

describe('DSP engine — RBJ biquads & headroom', () => {
  it('computes exact peaking boost at center frequency', () => {
    const coeffs = computeBiquadCoeffs('PK', 1000, 6, 1.41, 48000);
    const mag = biquadMagnitudeDb(coeffs, 1000, 48000);
    expect(mag).toBeCloseTo(6, 1);
  });

  it('computes low-shelf and high-shelf with Q dependency', () => {
    const lsFlat = computeBiquadCoeffs('LS', 100, 6, 0.71, 48000);
    const lsResonant = computeBiquadCoeffs('LS', 100, 6, 2.0, 48000);
    expect(biquadMagnitudeDb(lsFlat, 20, 48000)).toBeCloseTo(6, 1);
    expect(biquadMagnitudeDb(lsResonant, 120, 48000)).not.toBeCloseTo(
      biquadMagnitudeDb(lsFlat, 120, 48000),
      1
    );

    const hs = computeBiquadCoeffs('HS', 8000, -4, 0.71, 48000);
    expect(biquadMagnitudeDb(hs, 18000, 48000)).toBeLessThan(-3);
  });

  it('computes HP, LP, NO, BP, and AP filters accurately', () => {
    const hp = computeBiquadCoeffs('HP', 100, 0, 0.7071, 48000);
    expect(biquadMagnitudeDb(hp, 25, 48000)).toBeLessThan(-20);
    expect(biquadMagnitudeDb(hp, 1000, 48000)).toBeCloseTo(0, 1);

    const lp = computeBiquadCoeffs('LP', 1000, 0, 0.7071, 48000);
    expect(biquadMagnitudeDb(lp, 100, 48000)).toBeCloseTo(0, 1);
    expect(biquadMagnitudeDb(lp, 4000, 48000)).toBeLessThan(-20);

    const notch = computeBiquadCoeffs('NO', 4000, 0, 4.0, 48000);
    expect(biquadMagnitudeDb(notch, 4000, 48000)).toBeLessThan(-30);
    expect(biquadMagnitudeDb(notch, 200, 48000)).toBeCloseTo(0, 1);

    const bp = computeBiquadCoeffs('BP', 1000, 0, 2.0, 48000);
    expect(biquadMagnitudeDb(bp, 1000, 48000)).toBeCloseTo(0, 1);
    expect(biquadMagnitudeDb(bp, 100, 48000)).toBeLessThan(-15);

    const ap = computeBiquadCoeffs('AP', 1000, 0, 1.0, 48000);
    expect(biquadMagnitudeDb(ap, 1000, 48000)).toBeCloseTo(0, 2);
  });

  it('respects dynamic sample rates near Nyquist (44.1k vs 96k)', () => {
    const c44 = computeBiquadCoeffs('PK', 16000, 6, 1.41, 44100);
    const c96 = computeBiquadCoeffs('PK', 16000, 6, 1.41, 96000);
    const m44 = biquadMagnitudeDb(c44, 19000, 44100);
    const m96 = biquadMagnitudeDb(c96, 19000, 96000);
    expect(m44).not.toBeCloseTo(m96, 1);
  });

  it('computes high-resolution auto-preamp with Windows 11 CAudioLimiter safety margin', () => {
    const bands = makeBandsFromGains([0, 0, 0, 0, 0, 6, 0, 0, 0, 0]);
    const peak = computePeakBoostDb(bands, 48000);
    expect(peak).toBeCloseTo(6, 1);

    const preamp = computeAutoPreampDb(bands, 1.0, 48000);
    expect(preamp).toBeLessThanOrEqual(-6.9);

    const safeCheck = detectClippingRisk(bands, preamp, 48000);
    expect(safeCheck.isClipping).toBe(false);

    const clipCheck = detectClippingRisk(bands, 0, 48000);
    expect(clipCheck.isClipping).toBe(true);
  });

  it('handles narrow high-Q peaks without missing them on the 512-point grid', () => {
    const narrow: EqBand[] = [{ id: 'b0', freq: 3456, gain: 8, q: 16, type: 'PK', enabled: true }];
    expect(computePeakBoostDb(narrow, 48000)).toBeCloseTo(8, 1);
  });

  it('converts BWOct, shelf slope, and LSQ/HSQ corner frequency accurately', () => {
    expect(bwOctToQ(1.0)).toBeCloseTo(1.414, 2);
    expect(shelfSlopeToQ(12)).toBeCloseTo(0.707, 2);
    expect(cornerToCenterShelfFreq('LS', 100, 6)).toBeGreaterThan(100);
    expect(cornerToCenterShelfFreq('HS', 8000, 6)).toBeLessThan(8000);
  });

  it('generates curve points cleanly', () => {
    const pts = computeCurvePoints(makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 64, 48000);
    expect(pts).toHaveLength(64);
    expect(pts.every((p) => Math.abs(p.db) < 0.001)).toBe(true);
  });

  it('evaluates Left and Right channels independently so opposite L/R boosts never cancel or double-count', () => {
    const oppositeLR: EqBand[] = [
      { id: 'l1', freq: 1000, gain: 6, q: 1.41, type: 'PK', enabled: true, channel: 'L' },
      { id: 'r1', freq: 1000, gain: -6, q: 1.41, type: 'PK', enabled: true, channel: 'R' },
    ];
    // Left channel boosts +6 dB; must NOT cancel with Right channel's -6 dB!
    expect(computePeakBoostDb(oppositeLR, 48000)).toBeCloseTo(6, 1);
    expect(detectClippingRisk(oppositeLR, 0, 48000).isClipping).toBe(true);

    const symmetricLR: EqBand[] = [
      { id: 'l1', freq: 1000, gain: 6, q: 1.41, type: 'PK', enabled: true, channel: 'L' },
      { id: 'r1', freq: 1000, gain: 6, q: 1.41, type: 'PK', enabled: true, channel: 'R' },
    ];
    // Must NOT sum to +12 dB across channels
    expect(computePeakBoostDb(symmetricLR, 48000)).toBeCloseTo(6, 1);

    const curveL = computeCurvePoints(oppositeLR, 64, 48000, 'L');
    const curveR = computeCurvePoints(oppositeLR, 64, 48000, 'R');
    expect(Math.max(...curveL.map((p) => p.db))).toBeGreaterThan(5);
    expect(Math.min(...curveR.map((p) => p.db))).toBeLessThan(-5);
  });
});
