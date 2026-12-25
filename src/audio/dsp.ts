import { EqBand, FilterType, PREAMP_MIN_DB } from '../types/eq';

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
}

export const DEFAULT_SAMPLE_RATE = 48000;
export const MIN_FREQ = 20;
export const MAX_FREQ = 20000;
export const MIN_GAIN = -15;
export const MAX_GAIN = 15;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function safeSampleRate(sampleRate: number): number {
  return Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : DEFAULT_SAMPLE_RATE;
}

/**
 * Computes RBJ Audio EQ Cookbook biquad filter coefficients for a given band.
 */
export function computeBiquadCoeffs(
  type: FilterType,
  freq: number,
  gainDb: number,
  q: number,
  sampleRate = DEFAULT_SAMPLE_RATE
): BiquadCoeffs {
  if (
    !Number.isFinite(freq) ||
    freq <= 0 ||
    !Number.isFinite(q) ||
    q <= 0 ||
    !Number.isFinite(gainDb) ||
    Math.abs(gainDb) < 0.001
  ) {
    return { b0: 1, b1: 0, b2: 0, a0: 1, a1: 0, a2: 0 };
  }

  const sr = safeSampleRate(sampleRate);
  const safeFreq = clamp(freq, MIN_FREQ, sr * 0.49);
  const safeQ = clamp(q, 0.1, 18);
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * safeFreq) / sr;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * safeQ);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  if (type === 'PK') {
    b0 = 1 + alpha * A;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / A;
  } else if (type === 'LS') {
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha);
    b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
    b2 = A * (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha);
    a0 = A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha;
    a1 = -2 * (A - 1 + (A + 1) * cosW0);
    a2 = A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha;
  } else if (type === 'HS') {
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha);
    b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
    b2 = A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha);
    a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
    a1 = 2 * (A - 1 - (A + 1) * cosW0);
    a2 = A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha;
  }

  if (!Number.isFinite(a0) || a0 === 0) {
    return { b0: 1, b1: 0, b2: 0, a0: 1, a1: 0, a2: 0 };
  }

  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a0: 1,
    a1: a1 / a0,
    a2: a2 / a0,
  };
}

/**
 * Evaluates a single biquad magnitude response in dB at frequency f.
 */
export function biquadMagnitudeDb(
  coeffs: BiquadCoeffs,
  freq: number,
  sampleRate = DEFAULT_SAMPLE_RATE
): number {
  if (!Number.isFinite(freq) || freq <= 0) return 0;
  const sr = safeSampleRate(sampleRate);
  const w = (2 * Math.PI * clamp(freq, MIN_FREQ, sr * 0.49)) / sr;
  const cosW = Math.cos(w);
  const cos2W = Math.cos(2 * w);
  const sinW = Math.sin(w);
  const sin2W = Math.sin(2 * w);

  const numRe = coeffs.b0 + coeffs.b1 * cosW + coeffs.b2 * cos2W;
  const numIm = -(coeffs.b1 * sinW + coeffs.b2 * sin2W);
  const denRe = 1 + coeffs.a1 * cosW + coeffs.a2 * cos2W;
  const denIm = -(coeffs.a1 * sinW + coeffs.a2 * sin2W);

  const numMag2 = numRe * numRe + numIm * numIm;
  const denMag2 = denRe * denRe + denIm * denIm;

  if (!Number.isFinite(numMag2) || !Number.isFinite(denMag2) || denMag2 <= 0) return 0;
  const mag = Math.sqrt(numMag2 / denMag2);
  if (mag <= 1e-6) return -120;
  return 20 * Math.log10(mag);
}

function precomputeActiveCoeffs(
  bands: EqBand[],
  sampleRate = DEFAULT_SAMPLE_RATE
): BiquadCoeffs[] {
  const sr = safeSampleRate(sampleRate);
  const active: BiquadCoeffs[] = [];
  for (const band of bands) {
    if (
      !band.enabled ||
      !Number.isFinite(band.gain) ||
      Math.abs(band.gain) < 0.001 ||
      !Number.isFinite(band.freq) ||
      band.freq <= 0 ||
      !Number.isFinite(band.q) ||
      band.q <= 0
    ) {
      continue;
    }
    active.push(computeBiquadCoeffs(band.type, band.freq, band.gain, band.q, sr));
  }
  return active;
}

/**
 * Returns the composite EQ response in dB at frequency f (excluding preamp).
 */
export function compositeResponseDb(
  bands: EqBand[],
  freq: number,
  sampleRate = DEFAULT_SAMPLE_RATE
): number {
  if (!Number.isFinite(freq) || freq <= 0) return 0;
  const sr = safeSampleRate(sampleRate);
  const activeCoeffs = precomputeActiveCoeffs(bands, sr);
  let totalDb = 0;
  for (const coeffs of activeCoeffs) {
    totalDb += biquadMagnitudeDb(coeffs, freq, sr);
  }
  return totalDb;
}

/**
 * Generates logarithmically spaced frequencies from minFreq to maxFreq.
 */
export function logspaceFreqs(points = 180, minFreq = MIN_FREQ, maxFreq = MAX_FREQ): number[] {
  const safePoints = Math.max(2, Math.floor(Number.isFinite(points) ? points : 180));
  const freqs: number[] = [];
  const logMin = Math.log10(minFreq);
  const logMax = Math.log10(maxFreq);
  for (let i = 0; i < safePoints; i++) {
    const t = i / (safePoints - 1);
    freqs.push(Math.pow(10, logMin + t * (logMax - logMin)));
  }
  return freqs;
}

/**
 * Computes the composite EQ curve across logarithmically spaced frequencies,
 * precomputing biquad coefficients once per active band.
 */
export function computeCurvePoints(
  bands: EqBand[],
  points = 180,
  sampleRate = DEFAULT_SAMPLE_RATE
): { freq: number; db: number }[] {
  const sr = safeSampleRate(sampleRate);
  const activeCoeffs = precomputeActiveCoeffs(bands, sr);
  const freqs = logspaceFreqs(points, MIN_FREQ, MAX_FREQ);
  return freqs.map((freq) => {
    let db = 0;
    for (const coeffs of activeCoeffs) {
      db += biquadMagnitudeDb(coeffs, freq, sr);
    }
    return { freq, db };
  });
}

/**
 * Computes the peak boost across the audible spectrum in dB.
 * Samples both a log-spaced frequency grid and every enabled band's exact center frequency.
 */
export function computePeakBoostDb(bands: EqBand[], sampleRate = DEFAULT_SAMPLE_RATE): number {
  const sr = safeSampleRate(sampleRate);
  const activeCoeffs = precomputeActiveCoeffs(bands, sr);
  if (activeCoeffs.length === 0) return 0;

  const freqs = logspaceFreqs(160, MIN_FREQ, MAX_FREQ);
  const maxSampleFreq = Math.min(MAX_FREQ, sr * 0.49);
  for (const band of bands) {
    if (band.enabled && Number.isFinite(band.freq) && band.freq > 0) {
      freqs.push(clamp(band.freq, MIN_FREQ, maxSampleFreq));
    }
  }

  let peak = 0;
  for (const f of freqs) {
    let db = 0;
    for (const coeffs of activeCoeffs) {
      db += biquadMagnitudeDb(coeffs, f, sr);
    }
    if (db > peak) peak = db;
  }
  return peak;
}

/**
 * Recommended anti-clipping preamp in dB (negative when any band boosts above 0 dB).
 */
export function computeAutoPreampDb(bands: EqBand[], safetyMarginDb = 0.2): number {
  const peak = computePeakBoostDb(bands);
  if (peak <= 0.05) return 0;
  const clamped = clamp(-Math.round((peak + safetyMarginDb) * 10) / 10, PREAMP_MIN_DB, 0);
  return Object.is(clamped, -0) ? 0 : clamped;
}

export function formatFreq(freq: number): string {
  if (freq >= 1000) {
    const khz = freq / 1000;
    return Number.isInteger(khz) ? `${khz}k` : `${khz.toFixed(1)}k`;
  }
  return Number.isInteger(freq) ? `${freq}` : `${freq.toFixed(1)}`;
}

export function formatDb(db: number, showPlus = true): string {
  const rounded = Math.round(db * 10) / 10;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  const str = normalized.toFixed(1);
  if (showPlus && normalized > 0) return `+${str} dB`;
  return `${str} dB`;
}

export function freqToX(freq: number, width: number, minFreq = MIN_FREQ, maxFreq = MAX_FREQ): number {
  const clamped = clamp(freq, minFreq, maxFreq);
  const ratio = (Math.log10(clamped) - Math.log10(minFreq)) / (Math.log10(maxFreq) - Math.log10(minFreq));
  return ratio * width;
}

export function xToFreq(x: number, width: number, minFreq = MIN_FREQ, maxFreq = MAX_FREQ): number {
  const ratio = clamp(x / Math.max(width, 1), 0, 1);
  return Math.pow(10, Math.log10(minFreq) + ratio * (Math.log10(maxFreq) - Math.log10(minFreq)));
}

export function gainToY(gain: number, height: number, rangeDb = MAX_GAIN): number {
  const clamped = clamp(gain, -rangeDb, rangeDb);
  return ((rangeDb - clamped) / (2 * rangeDb)) * height;
}

export function yToGain(y: number, height: number, rangeDb = MAX_GAIN): number {
  const ratio = clamp(y / Math.max(height, 1), 0, 1);
  return rangeDb - ratio * 2 * rangeDb;
}
