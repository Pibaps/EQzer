import {
  ChannelTarget,
  DEFAULT_SAFETY_MARGIN_DB,
  DEFAULT_SAMPLE_RATE,
  DeviceEqProfile,
  EqBand,
  FILTER_TYPE_META,
  FilterType,
  MAX_BANDS,
  MAX_FREQ,
  MAX_GAIN,
  MAX_IMPORT_BYTES,
  MAX_Q,
  MIN_FREQ,
  MIN_GAIN,
  MIN_Q,
  PREAMP_MAX_DB,
  PREAMP_MIN_DB,
} from '../types/eq';
import {
  bwOctToQ,
  clamp,
  computeAutoPreampDb,
  cornerToCenterShelfFreq,
  shelfSlopeToQ,
} from './dsp';

export interface GenerateApoOptions {
  enabled: boolean;
  preampDb: number;
  autoPreamp: boolean;
  safetyMarginDb?: number;
  sampleRate?: number;
  deviceSelector?: string; // 'all' or substring like 'Headphones'
  presetName?: string;
  bands: EqBand[];
  channelBalanceDb?: number;
}

export interface MultiDeviceApoOptions {
  masterEnabled: boolean;
  primary: GenerateApoOptions;
  extraDeviceProfiles?: DeviceEqProfile[];
  safetyMarginDb?: number;
  sampleRate?: number;
}

function sanitizeSingleLine(value: string): string {
  // Strip CR/LF, control chars, and backticks (Equalizer APO inline expression delimiter)
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\r\n\u0000-\u001F\u007F`]+/g, ' ').trim();
}

function formatRounded(value: number, decimals: number): string {
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(value * factor) / factor;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return normalized.toFixed(decimals);
}

function formatFilterLine(band: EqBand, index: number): string {
  const state = band.enabled ? 'ON' : 'OFF';
  const meta = FILTER_TYPE_META[band.type] ?? FILTER_TYPE_META.PK;
  const safeFreq = clamp(Number.isFinite(band.freq) ? band.freq : 1000, MIN_FREQ, MAX_FREQ);
  const defaultQ = band.type === 'PK' ? 1.41 : 0.71;
  const safeQ = clamp(Number.isFinite(band.q) ? band.q : defaultQ, MIN_Q, MAX_Q);
  const freqStr = Number.isInteger(safeFreq) ? `${safeFreq}` : safeFreq.toFixed(1);
  const qStr = formatRounded(safeQ, 2);

  if (meta.usesGain) {
    const safeGain = clamp(Number.isFinite(band.gain) ? band.gain : 0, MIN_GAIN, MAX_GAIN);
    const gainStr = formatRounded(safeGain, 1);
    return `Filter ${index + 1}: ${state} ${meta.apoCode} Fc ${freqStr} Hz Gain ${gainStr} dB Q ${qStr}`;
  }
  return `Filter ${index + 1}: ${state} ${meta.apoCode} Fc ${freqStr} Hz Q ${qStr}`;
}

function appendDeviceBlock(
  lines: string[],
  opts: {
    deviceSelector?: string;
    bands: EqBand[];
    preampDb: number;
    autoPreamp: boolean;
    safetyMarginDb: number;
    sampleRate: number;
    channelBalanceDb?: number;
  }
): void {
  const selector = opts.deviceSelector ? sanitizeSingleLine(opts.deviceSelector) : '';
  lines.push(selector && selector.toLowerCase() !== 'all' ? `Device: ${selector}` : 'Device: all');

  const rawPreamp = opts.autoPreamp
    ? computeAutoPreampDb(opts.bands, opts.safetyMarginDb, opts.sampleRate)
    : opts.preampDb;
  const effectivePreamp = clamp(
    Number.isFinite(rawPreamp) ? rawPreamp : 0,
    PREAMP_MIN_DB,
    PREAMP_MAX_DB
  );

  lines.push('Channel: all');
  lines.push(`Preamp: ${formatRounded(effectivePreamp, 1)} dB`);

  // Optional L/R balance attenuation (never boosts above 0 dB to prevent clipping)
  const balance = clamp(opts.channelBalanceDb ?? 0, -6, 6);
  if (Math.abs(balance) >= 0.05) {
    if (balance < 0) {
      // Shift toward Left -> attenuate Right
      lines.push('Channel: R');
      lines.push(`Preamp: ${formatRounded(balance, 1)} dB`);
    } else {
      // Shift toward Right -> attenuate Left
      lines.push('Channel: L');
      lines.push(`Preamp: ${formatRounded(-balance, 1)} dB`);
    }
    lines.push('Channel: all');
  }

  lines.push('');

  const allBands = opts.bands.filter((b) => !b.channel || b.channel === 'all');
  const leftBands = opts.bands.filter((b) => b.channel === 'L');
  const rightBands = opts.bands.filter((b) => b.channel === 'R');

  let filterIdx = 0;
  if (allBands.length > 0) {
    for (const band of allBands) {
      lines.push(formatFilterLine(band, filterIdx++));
    }
  }
  if (leftBands.length > 0) {
    lines.push('Channel: L');
    for (const band of leftBands) {
      lines.push(formatFilterLine(band, filterIdx++));
    }
  }
  if (rightBands.length > 0) {
    lines.push('Channel: R');
    for (const band of rightBands) {
      lines.push(formatFilterLine(band, filterIdx++));
    }
  }
  if (leftBands.length > 0 || rightBands.length > 0) {
    lines.push('Channel: all');
  }
  lines.push('');
}

/**
 * Generates a clean, safe, zero-hijack Equalizer APO configuration file (`eqzer.txt`).
 * When disabled, writes a pure comment bypass so Windows audio stays 100% untouched.
 */
export function generateApoConfig(options: GenerateApoOptions): string {
  const safePresetName = sanitizeSingleLine(options.presetName ?? 'Custom') || 'Custom';
  const lines: string[] = [
    '# ============================================================',
    '# EQzer — Windows 11 Zero-Hijack Parametric Equalizer Config',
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

  appendDeviceBlock(lines, {
    deviceSelector: options.deviceSelector,
    bands: options.bands,
    preampDb: options.preampDb,
    autoPreamp: options.autoPreamp,
    safetyMarginDb: options.safetyMarginDb ?? DEFAULT_SAFETY_MARGIN_DB,
    sampleRate: options.sampleRate ?? DEFAULT_SAMPLE_RATE,
    channelBalanceDb: options.channelBalanceDb,
  });

  return lines.join('\r\n');
}

/**
 * Generates a multi-device Equalizer APO configuration with simultaneous per-device blocks.
 * Deduplicates any pinned profile matching the primary target selector to prevent double-EQ.
 */
export function generateMultiDeviceApoConfig(options: MultiDeviceApoOptions): string {
  const primarySelectorNorm = sanitizeSingleLine(
    options.primary.deviceSelector ?? 'all'
  ).toLowerCase();
  const seenSelectors = new Set<string>(
    primarySelectorNorm && primarySelectorNorm !== 'all' ? [primarySelectorNorm] : []
  );

  const extra: DeviceEqProfile[] = [];
  for (const profile of options.extraDeviceProfiles ?? []) {
    if (!profile.enabled) continue;
    const norm = sanitizeSingleLine(profile.deviceSelector).toLowerCase();
    if (!norm || norm === 'all' || seenSelectors.has(norm)) continue;
    seenSelectors.add(norm);
    extra.push(profile);
  }

  if (!options.masterEnabled || extra.length === 0) {
    return generateApoConfig({
      ...options.primary,
      enabled: options.masterEnabled && options.primary.enabled,
      safetyMarginDb: options.safetyMarginDb ?? options.primary.safetyMarginDb,
      sampleRate: options.sampleRate ?? options.primary.sampleRate,
    });
  }

  const safePresetName =
    sanitizeSingleLine(options.primary.presetName ?? 'Multi-Device') || 'Multi-Device';
  const lines: string[] = [
    '# ============================================================',
    '# EQzer — Windows 11 Multi-Device Equalizer Configuration',
    '# Managed automatically. Safe to bypass or remove at any time.',
    `# Primary Preset: ${safePresetName}`,
    `# Active Device Profiles: ${extra.length + 1}`,
    '# State: ACTIVE',
    '# ============================================================',
    '',
  ];

  const margin = options.safetyMarginDb ?? DEFAULT_SAFETY_MARGIN_DB;
  const sr = options.sampleRate ?? DEFAULT_SAMPLE_RATE;

  appendDeviceBlock(lines, {
    deviceSelector: options.primary.deviceSelector,
    bands: options.primary.bands,
    preampDb: options.primary.preampDb,
    autoPreamp: options.primary.autoPreamp,
    safetyMarginDb: margin,
    sampleRate: sr,
    channelBalanceDb: options.primary.channelBalanceDb,
  });

  for (const profile of extra) {
    lines.push(`# --- Device Profile: ${sanitizeSingleLine(profile.deviceName)} ---`);
    appendDeviceBlock(lines, {
      deviceSelector: profile.deviceSelector,
      bands: profile.bands,
      preampDb: profile.manualPreamp,
      autoPreamp: profile.autoPreamp,
      safetyMarginDb: margin,
      sampleRate: sr,
      channelBalanceDb: profile.channelBalanceDb,
    });
  }

  return lines.join('\r\n');
}

export interface ParsedApoConfig {
  preampDb: number;
  hasPreamp: boolean;
  channelBalanceDb?: number;
  bands: EqBand[];
  deviceSelector?: string;
  warnings: string[];
}

function parseLocaleFloat(raw: string): number {
  return parseFloat(raw.replace(',', '.'));
}

function parsePeaceIni(cleaned: string): ParsedApoConfig | null {
  if (!/^\[General\]/im.test(cleaned) && !/^\[Frequencies\]/im.test(cleaned)) {
    return null;
  }
  const warnings: string[] = [];
  const freqs = new Map<number, number>();
  const gains = new Map<number, number>();
  const qs = new Map<number, number>();
  const types = new Map<number, FilterType>();
  let preampDb = 0;
  let hasPreamp = false;

  for (const line of cleaned.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('#') || trimmed.startsWith('[')) {
      continue;
    }
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();

    if (/^PreAmp$/i.test(key)) {
      preampDb = clamp(parseLocaleFloat(val), PREAMP_MIN_DB, PREAMP_MAX_DB);
      hasPreamp = true;
      continue;
    }
    const fMatch = key.match(/^Frequency(\d+)$/i);
    if (fMatch) {
      freqs.set(Number(fMatch[1]), clamp(parseLocaleFloat(val), MIN_FREQ, MAX_FREQ));
      continue;
    }
    const gMatch = key.match(/^Gain(\d+)$/i);
    if (gMatch) {
      gains.set(Number(gMatch[1]), clamp(parseLocaleFloat(val), MIN_GAIN, MAX_GAIN));
      continue;
    }
    const qMatch = key.match(/^Quality(\d+)$/i);
    if (qMatch) {
      qs.set(Number(qMatch[1]), clamp(parseLocaleFloat(val), MIN_Q, MAX_Q));
      continue;
    }
    const tMatch = key.match(/^FilterType(\d+)$/i);
    if (tMatch) {
      const code = Number(val);
      // Peace filter type codes: 0/1=PK, 2=LP, 3=HP, 4=BP, 5=LS, 6=HS, 7=NO, 8=AP
      const mapped: FilterType =
        code === 2
          ? 'LP'
          : code === 3
            ? 'HP'
            : code === 4
              ? 'BP'
              : code === 5
                ? 'LS'
                : code === 6
                  ? 'HS'
                  : code === 7
                    ? 'NO'
                    : code === 8
                      ? 'AP'
                      : 'PK';
      types.set(Number(tMatch[1]), mapped);
    }
  }

  const indices = Array.from(freqs.keys()).sort((a, b) => a - b);
  const bands: EqBand[] = [];
  for (const idx of indices) {
    if (bands.length >= MAX_BANDS) {
      warnings.push(`Truncated Peace preset to maximum ${MAX_BANDS} bands.`);
      break;
    }
    const freq = freqs.get(idx) ?? 1000;
    const gain = gains.get(idx) ?? 0;
    const q = qs.get(idx) ?? 1.41;
    const type = types.get(idx) ?? 'PK';
    bands.push({
      id: `band-${bands.length}`,
      freq,
      gain,
      q,
      type,
      enabled: true,
      channel: 'all',
    });
  }

  return { preampDb, hasPreamp, bands, warnings };
}

/**
 * Parses an Equalizer APO, AutoEQ (Parametric or GraphicEQ), REW, Squiglink, or Peace (.peace)
 * configuration into EQzer bands with strict size/band limits and explicit warnings.
 */
export function parseApoConfig(rawText: string): ParsedApoConfig {
  const warnings: string[] = [];

  if (rawText.length > MAX_IMPORT_BYTES) {
    return {
      preampDb: 0,
      hasPreamp: false,
      bands: [],
      warnings: [
        `Import exceeds maximum allowed size (${Math.round(MAX_IMPORT_BYTES / 1024)} KB).`,
      ],
    };
  }

  const cleaned = rawText.replace(/^\uFEFF/, '');

  const peaceParsed = parsePeaceIni(cleaned);
  if (peaceParsed && peaceParsed.bands.length > 0) {
    return peaceParsed;
  }

  let preampDb = 0;
  let hasPreamp = false;
  let channelBalanceDb: number | undefined;
  let deviceSelector: string | undefined;
  let activeChannel: ChannelTarget = 'all';
  const bands: EqBand[] = [];

  const lines = cleaned.split(/\r?\n/);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const trimmed = lines[lineIndex].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const deviceMatch = trimmed.match(/^Device:\s*(.+)$/i);
    if (deviceMatch) {
      const rawSelector = deviceMatch[1].trim();
      deviceSelector = rawSelector.toLowerCase() === 'all' ? 'all' : rawSelector;
      continue;
    }

    const channelMatch = trimmed.match(/^Channel:\s*(.+)$/i);
    if (channelMatch) {
      const ch = channelMatch[1].trim().toUpperCase();
      if (ch === 'L' || ch === 'LEFT' || ch === '1') {
        activeChannel = 'L';
      } else if (ch === 'R' || ch === 'RIGHT' || ch === '2') {
        activeChannel = 'R';
      } else {
        activeChannel = 'all';
      }
      continue;
    }

    const preampMatch = trimmed.match(/^Preamp:\s*([+-]?\d+(?:[.,]\d+)?)\s*dB/i);
    if (preampMatch) {
      const parsedVal = parseLocaleFloat(preampMatch[1]);
      if (activeChannel === 'all') {
        preampDb = clamp(parsedVal, PREAMP_MIN_DB, PREAMP_MAX_DB);
        hasPreamp = true;
      } else if (activeChannel === 'R' && parsedVal < 0) {
        // Right channel attenuated -> balance shifted toward Left (negative)
        channelBalanceDb = clamp(parsedVal, -6, 0);
      } else if (activeChannel === 'L' && parsedVal < 0) {
        // Left channel attenuated -> balance shifted toward Right (positive)
        channelBalanceDb = clamp(-parsedVal, 0, 6);
      }
      continue;
    }

    // AutoEQ GraphicEQ: 25 -1.2; 31.5 0.5; ...
    const graphicMatch = trimmed.match(/^GraphicEQ:\s*(.+)$/i);
    if (graphicMatch) {
      const pairs = graphicMatch[1]
        .split(';')
        .map((pair) => pair.trim())
        .filter(Boolean);
      const parsedPairs: { freq: number; gain: number }[] = [];
      for (const pair of pairs) {
        const parts = pair.split(/\s+/);
        if (parts.length >= 2) {
          const f = parseLocaleFloat(parts[0]);
          const g = parseLocaleFloat(parts[1]);
          if (Number.isFinite(f) && Number.isFinite(g)) {
            parsedPairs.push({
              freq: clamp(f, MIN_FREQ, MAX_FREQ),
              gain: clamp(g, MIN_GAIN, MAX_GAIN),
            });
          }
        }
      }
      if (parsedPairs.length > 0) {
        // Downsample evenly while preserving both low and high frequency endpoints
        if (parsedPairs.length > MAX_BANDS) {
          warnings.push(
            `GraphicEQ profile (${parsedPairs.length} points) resampled to ${MAX_BANDS} parametric bands.`
          );
        }
        const count = Math.min(parsedPairs.length, MAX_BANDS);
        for (let i = 0; i < count; i++) {
          if (bands.length >= MAX_BANDS) break;
          const idx =
            count > 1 && parsedPairs.length > count
              ? Math.round((i * (parsedPairs.length - 1)) / (count - 1))
              : i;
          const pt = parsedPairs[Math.min(parsedPairs.length - 1, idx)];
          bands.push({
            id: `band-${bands.length}`,
            freq: pt.freq,
            gain: pt.gain,
            q: 2.0,
            type: 'PK',
            enabled: true,
            channel: activeChannel,
          });
        }
      }
      continue;
    }

    // Standard Equalizer APO / AutoEQ / REW / Squiglink filter lines:
    // Filter 1: ON PK Fc 100 Hz Gain -2.5 dB Q 1.41
    // Filter: ON PK Fc 1000 Hz Gain 2 dB BWOct 1.0
    // Filter: ON LS 6 dB Fc 80 Hz Gain 3 dB
    // Filter: ON HPQ Fc 80 Hz Q 0.71
    // Filter: ON NO Fc 8500 Hz Q 6.0
    const filterHeader = trimmed.match(
      /^Filter(?:\s+\d+)?:\s*(ON|OFF)\s+(PK|LS|LSC|LSQ|HS|HSC|HSQ|HP|HPQ|LP|LPQ|NO|BP|AP)\b(.*)$/i
    );
    if (filterHeader) {
      if (bands.length >= MAX_BANDS) {
        if (!warnings.some((w) => w.includes('Maximum'))) {
          warnings.push(`Maximum ${MAX_BANDS} bands reached; additional filters were skipped.`);
        }
        continue;
      }

      const enabled = filterHeader[1].toUpperCase() === 'ON';
      const rawType = filterHeader[2].toUpperCase();
      const rest = filterHeader[3];

      const fcMatch = rest.match(/\bFc\s+(\d+(?:[.,]\d+)?)\s*Hz/i);
      if (!fcMatch) {
        warnings.push(`Line ${lineIndex + 1}: missing Fc frequency in "${trimmed}".`);
        continue;
      }

      let freq = clamp(parseLocaleFloat(fcMatch[1]), MIN_FREQ, MAX_FREQ);
      const gainMatch = rest.match(/\bGain\s+([+-]?\d+(?:[.,]\d+)?)\s*dB/i);
      const gain = gainMatch ? clamp(parseLocaleFloat(gainMatch[1]), MIN_GAIN, MAX_GAIN) : 0;

      const qMatch = rest.match(/\bQ\s+(\d+(?:[.,]\d+)?)/i);
      const bwMatch = rest.match(/\bBWOct\s+(\d+(?:[.,]\d+)?)/i);
      const slopeMatch = rest.match(/^\s*(\d+(?:[.,]\d+)?)\s*dB\b/i);

      let type: FilterType = 'PK';
      if (rawType.startsWith('LS')) type = 'LS';
      else if (rawType.startsWith('HS')) type = 'HS';
      else if (rawType.startsWith('HP')) type = 'HP';
      else if (rawType.startsWith('LP')) type = 'LP';
      else if (rawType === 'NO') type = 'NO';
      else if (rawType === 'BP') type = 'BP';
      else if (rawType === 'AP') type = 'AP';

      // Preserve exact corner-to-center frequency conversion for LSQ / HSQ
      if ((rawType === 'LSQ' || rawType === 'HSQ') && Math.abs(gain) >= 0.01) {
        const converted = cornerToCenterShelfFreq(type as 'LS' | 'HS', freq, gain);
        warnings.push(
          `Line ${lineIndex + 1}: converted ${rawType} corner frequency ${freq} Hz to ${type}C center frequency ${converted.toFixed(1)} Hz.`
        );
        freq = Math.round(converted * 10) / 10;
      }

      let q = type === 'PK' ? 1.41 : 0.71;
      if (qMatch) {
        q = clamp(parseLocaleFloat(qMatch[1]), MIN_Q, MAX_Q);
      } else if (bwMatch) {
        q = bwOctToQ(parseLocaleFloat(bwMatch[1]));
      } else if (slopeMatch && (type === 'LS' || type === 'HS')) {
        q = shelfSlopeToQ(parseLocaleFloat(slopeMatch[1]));
      }

      bands.push({
        id: `band-${bands.length}`,
        freq,
        gain: FILTER_TYPE_META[type].usesGain ? gain : 0,
        q: Math.round(q * 100) / 100,
        type,
        enabled,
        channel: activeChannel,
      });
      continue;
    }

    // Warn on unsupported / security-sensitive directives
    const directive = trimmed.split(':')[0]?.trim() || trimmed.slice(0, 24);
    warnings.push(`Line ${lineIndex + 1}: unsupported directive "${directive}" ignored.`);
  }

  return { preampDb, hasPreamp, channelBalanceDb, bands, deviceSelector, warnings };
}
