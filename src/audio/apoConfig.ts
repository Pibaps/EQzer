import { EqBand, FilterType, PREAMP_MAX_DB, PREAMP_MIN_DB } from '../types/eq';
import { clamp, computeAutoPreampDb, MAX_FREQ, MAX_GAIN, MIN_FREQ, MIN_GAIN } from './dsp';

export interface GenerateApoOptions {
  enabled: boolean;
  preampDb: number;
  autoPreamp: boolean;
  deviceSelector?: string; // 'all' or substring like 'INZONE H9 II'
  presetName?: string;
  bands: EqBand[];
}

function sanitizeSingleLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function formatRounded(value: number, decimals: number): string {
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(value * factor) / factor;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return normalized.toFixed(decimals);
}

/**
 * Generates a clean, safe, zero-hijack Equalizer APO configuration file (`eqzer.txt`).
 * When disabled, writes a pure comment bypass so Windows audio stays 100% untouched.
 */
export function generateApoConfig(options: GenerateApoOptions): string {
  const safePresetName = sanitizeSingleLine(options.presetName ?? 'Custom') || 'Custom';
  const lines: string[] = [
    '# ============================================================',
    '# EQzer — Windows 11 Zero-Hijack Equalizer Configuration',
    '# Managed automatically. Safe to bypass or remove at any time.',
    `# Preset: ${safePresetName}`,
    `# State: ${options.enabled ? 'ACTIVE' : 'BYPASSED (OFF)'}`,
    '# ============================================================',
    '',
  ];

  if (!options.enabled) {
    lines.push('# EQzer is currently OFF — audio passes through completely untouched.');
    return lines.join('\r\n') + '\r\n';
  }

  const selector = options.deviceSelector ? sanitizeSingleLine(options.deviceSelector) : '';
  if (selector && selector.toLowerCase() !== 'all') {
    lines.push(`Device: ${selector}`);
  } else {
    lines.push('Device: all');
  }
  lines.push('Channel: all');

  const rawPreamp = options.autoPreamp
    ? computeAutoPreampDb(options.bands)
    : options.preampDb;
  const effectivePreamp = clamp(
    Number.isFinite(rawPreamp) ? rawPreamp : 0,
    PREAMP_MIN_DB,
    PREAMP_MAX_DB
  );

  lines.push(`Preamp: ${formatRounded(effectivePreamp, 1)} dB`);
  lines.push('');

  options.bands.forEach((band, index) => {
    const state = band.enabled ? 'ON' : 'OFF';
    // Equalizer APO requires LSC/HSC (not LS/HS) when a Q factor is specified;
    // otherwise Equalizer APO silently ignores the filter line.
    const typeCode = band.type === 'LS' ? 'LSC' : band.type === 'HS' ? 'HSC' : 'PK';
    const safeFreq = clamp(Number.isFinite(band.freq) ? band.freq : 1000, MIN_FREQ, MAX_FREQ);
    const safeGain = clamp(Number.isFinite(band.gain) ? band.gain : 0, MIN_GAIN, MAX_GAIN);
    const defaultQ = band.type === 'PK' ? 1.41 : 0.71;
    const safeQ = clamp(Number.isFinite(band.q) ? band.q : defaultQ, 0.1, 18);

    const freqStr = Number.isInteger(safeFreq) ? `${safeFreq}` : safeFreq.toFixed(1);
    const gainStr = formatRounded(safeGain, 1);
    const qStr = formatRounded(safeQ, 2);
    lines.push(`Filter ${index + 1}: ${state} ${typeCode} Fc ${freqStr} Hz Gain ${gainStr} dB Q ${qStr}`);
  });

  lines.push('');
  return lines.join('\r\n');
}

export interface ParsedApoConfig {
  preampDb: number;
  hasPreamp: boolean;
  bands: EqBand[];
  deviceSelector?: string;
}

/**
 * Parses an Equalizer APO / Peace / AutoEQ parametric text file into EQzer bands.
 */
export function parseApoConfig(rawText: string): ParsedApoConfig {
  let preampDb = 0;
  let hasPreamp = false;
  let deviceSelector: string | undefined;
  const bands: EqBand[] = [];

  const cleaned = rawText.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const deviceMatch = trimmed.match(/^Device:\s*(.+)$/i);
    if (deviceMatch) {
      const rawSelector = deviceMatch[1].trim();
      deviceSelector = rawSelector.toLowerCase() === 'all' ? 'all' : rawSelector;
      continue;
    }

    const preampMatch = trimmed.match(/^Preamp:\s*([+-]?\d+(?:\.\d+)?)\s*dB/i);
    if (preampMatch) {
      preampDb = clamp(parseFloat(preampMatch[1]), PREAMP_MIN_DB, PREAMP_MAX_DB);
      hasPreamp = true;
      continue;
    }

    // Standard Equalizer APO / AutoEQ format:
    // Filter 1: ON PK Fc 100 Hz Gain -2.5 dB Q 1.41
    // Also matches unnumbered Filter: and LS/LSC/LSQ/HS/HSC/HSQ variants
    const filterMatch = trimmed.match(
      /^Filter(?:\s+\d+)?:\s*(ON|OFF)\s+(PK|LS|LSC|LSQ|HS|HSC|HSQ)\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*dB(?:\s+Q\s+(\d+(?:\.\d+)?))?/i
    );
    if (filterMatch) {
      const enabled = filterMatch[1].toUpperCase() === 'ON';
      const rawType = filterMatch[2].toUpperCase();
      const type: FilterType = rawType.startsWith('LS')
        ? 'LS'
        : rawType.startsWith('HS')
          ? 'HS'
          : 'PK';
      const freq = clamp(parseFloat(filterMatch[3]), MIN_FREQ, MAX_FREQ);
      const gain = clamp(parseFloat(filterMatch[4]), MIN_GAIN, MAX_GAIN);
      const q = filterMatch[5] ? clamp(parseFloat(filterMatch[5]), 0.1, 18) : type === 'PK' ? 1.41 : 0.71;

      bands.push({
        id: `band-${bands.length}`,
        freq,
        gain,
        q,
        type,
        enabled,
      });
    }
  }

  return { preampDb, hasPreamp, bands, deviceSelector };
}
