import { EqBand, FilterType } from '../types/eq';
import { clamp, computeAutoPreampDb } from './dsp';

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
    return lines.join('\n') + '\n';
  }

  const selector = options.deviceSelector ? sanitizeSingleLine(options.deviceSelector) : '';
  if (selector && selector.toLowerCase() !== 'all') {
    lines.push(`Device: ${selector}`);
  } else {
    lines.push('Device: all');
  }

  const effectivePreamp = options.autoPreamp
    ? computeAutoPreampDb(options.bands)
    : options.preampDb;

  lines.push(`Preamp: ${effectivePreamp.toFixed(1)} dB`);
  lines.push('');

  options.bands.forEach((band, index) => {
    const state = band.enabled && Math.abs(band.gain) >= 0.05 ? 'ON' : 'OFF';
    // Equalizer APO requires LSC/HSC (not LS/HS) when a Q factor is specified;
    // otherwise Equalizer APO silently ignores the filter line.
    const typeCode = band.type === 'LS' ? 'LSC' : band.type === 'HS' ? 'HSC' : 'PK';
    const freqStr = Number.isInteger(band.freq) ? `${band.freq}` : band.freq.toFixed(1);
    const gainStr = band.gain.toFixed(1);
    const qStr = band.q.toFixed(2);
    lines.push(`Filter ${index + 1}: ${state} ${typeCode} Fc ${freqStr} Hz Gain ${gainStr} dB Q ${qStr}`);
  });

  lines.push('');
  return lines.join('\n');
}

export interface ParsedApoConfig {
  preampDb: number;
  bands: EqBand[];
  deviceSelector?: string;
}

/**
 * Parses an Equalizer APO / Peace / AutoEQ parametric text file into EQzer bands.
 */
export function parseApoConfig(rawText: string): ParsedApoConfig {
  let preampDb = 0;
  let deviceSelector: string | undefined;
  const bands: EqBand[] = [];

  const lines = rawText.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const deviceMatch = trimmed.match(/^Device:\s*(.+)$/i);
    if (deviceMatch) {
      deviceSelector = deviceMatch[1].trim();
      continue;
    }

    const preampMatch = trimmed.match(/^Preamp:\s*([+-]?\d+(?:\.\d+)?)\s*dB/i);
    if (preampMatch) {
      preampDb = clamp(parseFloat(preampMatch[1]), -20, 12);
      continue;
    }

    // Standard Equalizer APO / AutoEQ format:
    // Filter 1: ON PK Fc 100 Hz Gain -2.5 dB Q 1.41
    // Also matches LSC / HSC variants
    const filterMatch = trimmed.match(
      /^Filter\s+\d+:\s*(ON|OFF)\s+(PK|LS|LSC|HS|HSC)\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*dB(?:\s+Q\s+(\d+(?:\.\d+)?))?/i
    );
    if (filterMatch) {
      const enabled = filterMatch[1].toUpperCase() === 'ON';
      const rawType = filterMatch[2].toUpperCase();
      const type: FilterType = rawType.startsWith('LS')
        ? 'LS'
        : rawType.startsWith('HS')
          ? 'HS'
          : 'PK';
      const freq = clamp(parseFloat(filterMatch[3]), 20, 20000);
      const gain = clamp(parseFloat(filterMatch[4]), -15, 15);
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

  return { preampDb, bands, deviceSelector };
}
