import {
  DEFAULT_SAFETY_MARGIN_DB,
  DEFAULT_SAMPLE_RATE,
  EqBand,
  FILTER_TYPE_META,
  FilterType,
  MAX_FREQ,
  MAX_GAIN,
  MAX_Q,
  MIN_FREQ,
  MIN_GAIN,
  MIN_Q,
  PREAMP_MIN_DB,
  WINDOWS_CAUDIO_LIMITER_DB,
} from '../types/eq';

export {
  DEFAULT_SAMPLE_RATE,
  MIN_FREQ,
  MAX_FREQ,
  MIN_GAIN,
  MAX_GAIN,
  MIN_Q,
  MAX_Q,
  DEFAULT_SAFETY_MARGIN_DB,
};

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
}

const IDENTITY_COEFFS: BiquadCoeffs = { b0: 1, b1: 0, b2: 0, a0: 1, a1: 0, a2: 0 };

const logspaceCache = new Map<string, readonly number[]>();
const MAX_LOGSPACE_CACHE_ENTRIES = 32;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function safeSampleRate(sampleRate: number): number {
  return Number.isFinite(sampleRate) && sampleRate >= 8000 ? sampleRate : DEFAULT_SAMPLE_RATE;
}

/**
 * Converts bandwidth in octaves (BWOct) to Q factor.
 */
export function bwOctToQ(bwOct: number): number {
  if (!Number.isFinite(bwOct) || bwOct <= 0) return 1.41;
  const twoPowN = Math.pow(2, bwOct);
  const q = Math.sqrt(twoPowN) / (twoPowN - 1);
  return clamp(q, MIN_Q, MAX_Q);
}

/**
 * Converts Equalizer APO shelf slope in dB/oct to approximate RBJ Q factor.
 */
export function shelfSlopeToQ(slopeDbPerOct: number): number {
  if (!Number.isFinite(slopeDbPerOct) || slopeDbPerOct <= 0) return 0.71;
  // 6 dB/oct -> S ~= 0.5 -> Q ~= 0.5; 12 dB/oct -> S ~= 1.0 -> Q ~= 0.7071
  const normalizedS = clamp(slopeDbPerOct / 12, 0.1, 2.0);
  return clamp(0.7071 * normalizedS, MIN_Q, MAX_Q);
}

/**
 * Converts LSQ/HSQ corner frequency (Equalizer APO) to LSC/HSC center frequency.
 */
export function cornerToCenterShelfFreq(
  type: 'LS' | 'HS',
  cornerFreq: number,
  gainDb: number
): number {
  if (!Number.isFinite(cornerFreq) || !Number.isFinite(gainDb) || Math.abs(gainDb) < 0.01) {
    return clamp(cornerFreq, MIN_FREQ, MAX_FREQ);
  }
  // RBJ shelf half-gain center vs corner frequency relationship
  const factor = Math.pow(10, Math.abs(gainDb) / 80);
  const adjusted = type === 'LS' ? cornerFreq * factor : cornerFreq / factor;
  return clamp(adjusted, MIN_FREQ, MAX_FREQ);
}

/**
 * Computes RBJ Audio EQ Cookbook biquad filter coefficients for all supported filter types.
 */
export function computeBiquadCoeffs(
  type: FilterType,
  freq: number,
  gainDb: number,
  q: number,
  sampleRate: number = DEFAULT_SAMPLE_RATE
): BiquadCoeffs {
  if (!Number.isFinite(freq) || freq <= 0 || !Number.isFinite(q) || q <= 0) {
    return IDENTITY_COEFFS;
  }

  const usesGain = FILTER_TYPE_META[type].usesGain;
  if (usesGain && (!Number.isFinite(gainDb) || Math.abs(gainDb) < 0.001)) {
    return IDENTITY_COEFFS;
  }

  const sr = safeSampleRate(sampleRate);
  const safeFreq = clamp(freq, MIN_FREQ, sr * 0.49);
  const safeQ = clamp(q, MIN_Q, MAX_Q);
  const safeGain = Number.isFinite(gainDb) ? clamp(gainDb, MIN_GAIN, MAX_GAIN) : 0;
  const A = Math.pow(10, safeGain / 40);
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

  switch (type) {
    case 'PK': {
      b0 = 1 + alpha * A;
      b1 = -2 * cosW0;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosW0;
      a2 = 1 - alpha / A;
      break;
    }
    case 'LS': {
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha);
      b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
      b2 = A * (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha);
      a0 = A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha;
      a1 = -2 * (A - 1 + (A + 1) * cosW0);
      a2 = A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha;
      break;
    }
    case 'HS': {
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha);
      b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
      b2 = A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha);
      a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
      a1 = 2 * (A - 1 - (A + 1) * cosW0);
      a2 = A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha;
      break;
    }
    case 'HP': {
      b0 = (1 + cosW0) / 2;
      b1 = -(1 + cosW0);
      b2 = (1 + cosW0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }
    case 'LP': {
      b0 = (1 - cosW0) / 2;
      b1 = 1 - cosW0;
      b2 = (1 - cosW0) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }
    case 'NO': {
      b0 = 1;
      b1 = -2 * cosW0;
      b2 = 1;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }
    case 'BP': {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }
    case 'AP': {
      b0 = 1 - alpha;
      b1 = -2 * cosW0;
      b2 = 1 + alpha;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }
  }

  if (!Number.isFinite(a0) || Math.abs(a0) < 1e-12) {
    return IDENTITY_COEFFS;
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
  sampleRate: number = DEFAULT_SAMPLE_RATE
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

function bandAppliesToChannel(band: EqBand, channel: 'L' | 'R'): boolean {
  return !band.channel || band.channel === 'all' || band.channel === channel;
}

export function hasStereoSplitBands(bands: EqBand[]): boolean {
  return bands.some((b) => b.enabled && (b.channel === 'L' || b.channel === 'R'));
}

function precomputeActiveCoeffs(
  bands: EqBand[],
  sampleRate: number = DEFAULT_SAMPLE_RATE,
  channel?: 'L' | 'R'
): BiquadCoeffs[] {
  const sr = safeSampleRate(sampleRate);
  const active: BiquadCoeffs[] = [];
  for (const band of bands) {
    if (
      !band.enabled ||
      !Number.isFinite(band.freq) ||
      band.freq <= 0 ||
      !Number.isFinite(band.q) ||
      band.q <= 0
    ) {
      continue;
    }
    if (channel && !bandAppliesToChannel(band, channel)) {
      continue;
    }
    const usesGain = FILTER_TYPE_META[band.type].usesGain;
    if (usesGain && (!Number.isFinite(band.gain) || Math.abs(band.gain) < 0.001)) {
      continue;
    }
    active.push(computeBiquadCoeffs(band.type, band.freq, band.gain, band.q, sr));
  }
  return active;
}

/**
 * Returns the composite EQ response in dB at frequency f (excluding preamp).
 * When a specific channel ('L' | 'R') is passed, only bands active on that channel are summed.
 */
export function compositeResponseDb(
  bands: EqBand[],
  freq: number,
  sampleRate: number = DEFAULT_SAMPLE_RATE,
  channel?: 'L' | 'R'
): number {
  if (!Number.isFinite(freq) || freq <= 0) return 0;
  const sr = safeSampleRate(sampleRate);
  const activeCoeffs = precomputeActiveCoeffs(bands, sr, channel);
  let totalDb = 0;
  for (const coeffs of activeCoeffs) {
    totalDb += biquadMagnitudeDb(coeffs, freq, sr);
  }
  return totalDb;
}

/**
 * Generates (and caches up to MAX_LOGSPACE_CACHE_ENTRIES) logarithmically spaced frequencies.
 */
export function logspaceFreqs(points = 180, minFreq = MIN_FREQ, maxFreq = MAX_FREQ): number[] {
  const safePoints = Math.max(2, Math.floor(Number.isFinite(points) ? points : 180));
  const safeMin = clamp(Number.isFinite(minFreq) && minFreq > 0 ? minFreq : MIN_FREQ, 1, 96000);
  const safeMax = Math.max(
    safeMin + 1,
    clamp(Number.isFinite(maxFreq) ? maxFreq : MAX_FREQ, 2, 96000)
  );
  const key = `${safePoints}:${safeMin}:${safeMax}`;
  const cached = logspaceCache.get(key);
  if (cached) {
    return [...cached];
  }
  const freqs: number[] = [];
  const logMin = Math.log10(safeMin);
  const logMax = Math.log10(safeMax);
  for (let i = 0; i < safePoints; i++) {
    const t = i / (safePoints - 1);
    freqs.push(Math.pow(10, logMin + t * (logMax - logMin)));
  }
  if (logspaceCache.size >= MAX_LOGSPACE_CACHE_ENTRIES) {
    const oldestKey = logspaceCache.keys().next().value;
    if (oldestKey !== undefined) {
      logspaceCache.delete(oldestKey);
    }
  }
  logspaceCache.set(key, freqs);
  return [...freqs];
}

/**
 * Computes the composite EQ curve across logarithmically spaced frequencies.
 * When a channel ('L' | 'R') is specified, evaluates that channel's exact response.
 */
export function computeCurvePoints(
  bands: EqBand[],
  points = 200,
  sampleRate: number = DEFAULT_SAMPLE_RATE,
  channel?: 'L' | 'R'
): { freq: number; db: number }[] {
  const sr = safeSampleRate(sampleRate);
  const activeCoeffs = precomputeActiveCoeffs(bands, sr, channel);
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
 * Computes the response curve for a single band (for individual band visualization).
 */
export function computeBandCurvePoints(
  band: EqBand,
  points = 180,
  sampleRate: number = DEFAULT_SAMPLE_RATE
): { freq: number; db: number }[] {
  const sr = safeSampleRate(sampleRate);
  const coeffs = band.enabled
    ? computeBiquadCoeffs(band.type, band.freq, band.gain, band.q, sr)
    : IDENTITY_COEFFS;
  const freqs = logspaceFreqs(points, MIN_FREQ, MAX_FREQ);
  return freqs.map((freq) => ({
    freq,
    db: biquadMagnitudeDb(coeffs, freq, sr),
  }));
}

function evaluateCoeffsPeakDb(
  coeffs: BiquadCoeffs[],
  freqs: readonly number[],
  sampleRate: number
): number {
  if (coeffs.length === 0) return 0;
  let peak = 0;
  for (const f of freqs) {
    let db = 0;
    for (const c of coeffs) {
      db += biquadMagnitudeDb(c, f, sampleRate);
    }
    if (db > peak) peak = db;
  }
  return peak;
}

/**
 * Computes the worst-case peak boost across the audible spectrum in dB using a high-resolution
 * 512-point grid plus every enabled band's exact center frequency.
 * Evaluates Left and Right channels independently whenever L-only or R-only bands are present
 * so per-channel boosts neither over-count nor cancel each other out.
 */
export function computePeakBoostDb(
  bands: EqBand[],
  sampleRate: number = DEFAULT_SAMPLE_RATE
): number {
  const sr = safeSampleRate(sampleRate);
  const freqs = logspaceFreqs(512, MIN_FREQ, MAX_FREQ);
  const maxSampleFreq = Math.min(MAX_FREQ, sr * 0.49);
  for (const band of bands) {
    if (band.enabled && Number.isFinite(band.freq) && band.freq > 0) {
      freqs.push(clamp(band.freq, MIN_FREQ, maxSampleFreq));
    }
  }

  if (hasStereoSplitBands(bands)) {
    const coeffsL = precomputeActiveCoeffs(bands, sr, 'L');
    const coeffsR = precomputeActiveCoeffs(bands, sr, 'R');
    return Math.max(
      evaluateCoeffsPeakDb(coeffsL, freqs, sr),
      evaluateCoeffsPeakDb(coeffsR, freqs, sr)
    );
  }

  const activeCoeffs = precomputeActiveCoeffs(bands, sr);
  return evaluateCoeffsPeakDb(activeCoeffs, freqs, sr);
}

/**
 * Recommended anti-clipping preamp in dB (negative when any band boosts above 0 dB).
 * Default safety margin is 1.0 dB to protect against Inter-Sample Peaks and Windows 11 CAudioLimiter (-0.14 dBFS).
 */
export function computeAutoPreampDb(
  bands: EqBand[],
  safetyMarginDb = DEFAULT_SAFETY_MARGIN_DB,
  sampleRate: number = DEFAULT_SAMPLE_RATE
): number {
  const peak = computePeakBoostDb(bands, sampleRate);
  if (peak <= 0.05) return 0;
  const safeMargin = clamp(
    Number.isFinite(safetyMarginDb) ? safetyMarginDb : DEFAULT_SAFETY_MARGIN_DB,
    0,
    6
  );
  const clamped = clamp(-Math.round((peak + safeMargin) * 10) / 10, PREAMP_MIN_DB, 0);
  return Object.is(clamped, -0) ? 0 : clamped;
}

/**
 * Checks whether the effective preamp + peak boost risks triggering Windows 11 CAudioLimiter (-0.14 dBFS).
 */
export function detectClippingRisk(
  bands: EqBand[],
  effectivePreampDb: number,
  sampleRate: number = DEFAULT_SAMPLE_RATE
): { isClipping: boolean; peakAfterPreampDb: number } {
  const peak = computePeakBoostDb(bands, sampleRate);
  const peakAfterPreampDb = Math.round((peak + effectivePreampDb) * 100) / 100;
  const isClipping =
    peak > 0.05 ? peakAfterPreampDb > WINDOWS_CAUDIO_LIMITER_DB : peakAfterPreampDb > 0.05;
  return {
    isClipping,
    peakAfterPreampDb,
  };
}

/**
 * Estimates average perceived loudness (midband RMS weighting 200 Hz - 4 kHz) for A/B loudness matching.
 * Averages L and R channel power when stereo-split bands are present.
 */
export function estimatePerceivedGainDb(
  bands: EqBand[],
  effectivePreampDb: number,
  sampleRate: number = DEFAULT_SAMPLE_RATE
): number {
  const sr = safeSampleRate(sampleRate);
  const freqs = logspaceFreqs(64, 200, 4000);
  const evalChannelPower = (coeffs: BiquadCoeffs[]) => {
    let sumPower = 0;
    for (const f of freqs) {
      let db = effectivePreampDb;
      for (const c of coeffs) {
        db += biquadMagnitudeDb(c, f, sr);
      }
      sumPower += Math.pow(10, db / 10);
    }
    return sumPower / freqs.length;
  };

  let avgPower: number;
  if (hasStereoSplitBands(bands)) {
    const pL = evalChannelPower(precomputeActiveCoeffs(bands, sr, 'L'));
    const pR = evalChannelPower(precomputeActiveCoeffs(bands, sr, 'R'));
    avgPower = (pL + pR) / 2;
  } else {
    avgPower = evalChannelPower(precomputeActiveCoeffs(bands, sr));
  }
  return avgPower > 1e-12 ? Math.round(10 * Math.log10(avgPower) * 10) / 10 : -60;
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

export function freqToX(
  freq: number,
  width: number,
  minFreq = MIN_FREQ,
  maxFreq = MAX_FREQ
): number {
  const clamped = clamp(freq, minFreq, maxFreq);
  const ratio =
    (Math.log10(clamped) - Math.log10(minFreq)) / (Math.log10(maxFreq) - Math.log10(minFreq));
  return ratio * width;
}

export function xToFreq(x: number, width: number, minFreq = MIN_FREQ, maxFreq = MAX_FREQ): number {
  const ratio = clamp(x / Math.max(width, 1), 0, 1);
  return Math.pow(10, Math.log10(minFreq) + ratio * (Math.log10(maxFreq) - Math.log10(minFreq)));
}

export function gainToY(gain: number, height: number, rangeDb = 15): number {
  const clamped = clamp(gain, -rangeDb, rangeDb);
  return ((rangeDb - clamped) / (2 * rangeDb)) * height;
}

export function yToGain(y: number, height: number, rangeDb = 15): number {
  const ratio = clamp(y / Math.max(height, 1), 0, 1);
  return rangeDb - ratio * 2 * rangeDb;
}
