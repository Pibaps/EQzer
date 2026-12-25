import { describe, it, expect } from 'vitest';
import { generateApoConfig, parseApoConfig } from '../apoConfig';
import { MAX_FREQ, MAX_GAIN, MIN_FREQ, MIN_GAIN } from '../dsp';
import { EqBand, PREAMP_MAX_DB, PREAMP_MIN_DB, makeBandsFromGains } from '../../types/eq';

describe('generateApoConfig', () => {
  it('writes a pure comment bypass with CRLF when disabled', () => {
    const bands = makeBandsFromGains([4, 3, 2, 1, 0, -1, 2, 3, 4, 2]);
    const cfg = generateApoConfig({
      enabled: false,
      preampDb: -4.5,
      autoPreamp: false,
      deviceSelector: 'INZONE H9 II',
      presetName: 'Bypass Test',
      bands,
    });

    expect(cfg).toContain('# State: BYPASSED (OFF)');
    expect(cfg).not.toContain('Device:');
    expect(cfg).not.toContain('Channel:');
    expect(cfg).not.toContain('Preamp:');
    expect(cfg).not.toContain('Filter');

    // Every non-empty line must be a comment
    const nonEmptyLines = cfg.split('\r\n').filter((line) => line.length > 0);
    for (const line of nonEmptyLines) {
      expect(line.startsWith('#')).toBe(true);
    }

    // Strict CRLF line endings
    expect(cfg.endsWith('\r\n')).toBe(true);
    expect(cfg.replace(/\r\n/g, '')).not.toContain('\n');
    expect(cfg.replace(/\r\n/g, '')).not.toContain('\r');
  });

  it('emits Channel: all immediately after Device: and uses CRLF line endings', () => {
    const bands = makeBandsFromGains([0, 0, 0, 0, 0, 2, 0, 0, 0, 0]);

    const specificCfg = generateApoConfig({
      enabled: true,
      preampDb: -2,
      autoPreamp: false,
      deviceSelector: 'INZONE H9 II',
      presetName: 'Device Test',
      bands,
    });

    expect(specificCfg.replace(/\r\n/g, '')).not.toContain('\n');
    expect(specificCfg.replace(/\r\n/g, '')).not.toContain('\r');
    expect(specificCfg.endsWith('\r\n')).toBe(true);

    const specificLines = specificCfg.split('\r\n');
    const deviceIdx = specificLines.indexOf('Device: INZONE H9 II');
    expect(deviceIdx).toBeGreaterThan(-1);
    expect(specificLines[deviceIdx + 1]).toBe('Channel: all');

    const allCfg = generateApoConfig({
      enabled: true,
      preampDb: 0,
      autoPreamp: false,
      deviceSelector: 'all',
      bands,
    });
    const allLines = allCfg.split('\r\n');
    const allDeviceIdx = allLines.indexOf('Device: all');
    expect(allDeviceIdx).toBeGreaterThan(-1);
    expect(allLines[allDeviceIdx + 1]).toBe('Channel: all');
  });

  it('emits LSC and HSC for shelf filters and PK for peaking filters', () => {
    const bands: EqBand[] = [
      { id: 'b0', freq: 31.5, gain: 3.5, q: 0.71, type: 'LS', enabled: true },
      { id: 'b1', freq: 1000, gain: -2.0, q: 1.41, type: 'PK', enabled: true },
      { id: 'b2', freq: 16000, gain: 2.5, q: 0.71, type: 'HS', enabled: true },
    ];

    const cfg = generateApoConfig({
      enabled: true,
      preampDb: -3.5,
      autoPreamp: false,
      bands,
    });

    expect(cfg).toContain('Filter 1: ON LSC Fc 31.5 Hz Gain 3.5 dB Q 0.71');
    expect(cfg).toContain('Filter 2: ON PK Fc 1000 Hz Gain -2.0 dB Q 1.41');
    expect(cfg).toContain('Filter 3: ON HSC Fc 16000 Hz Gain 2.5 dB Q 0.71');
  });

  it('keeps ON for enabled 0.0 dB bands and OFF for disabled bands', () => {
    const bands: EqBand[] = [
      { id: 'b0', freq: 100, gain: 0, q: 1.41, type: 'PK', enabled: true },
      { id: 'b1', freq: 1000, gain: -0, q: 1.41, type: 'PK', enabled: true },
      { id: 'b2', freq: 4000, gain: 5.5, q: 2.0, type: 'PK', enabled: false },
      { id: 'b3', freq: 8000, gain: 0, q: 1.41, type: 'PK', enabled: false },
    ];

    const cfg = generateApoConfig({
      enabled: true,
      preampDb: -0,
      autoPreamp: false,
      bands,
    });

    expect(cfg).toContain('Preamp: 0.0 dB');
    expect(cfg).toContain('Filter 1: ON PK Fc 100 Hz Gain 0.0 dB Q 1.41');
    expect(cfg).toContain('Filter 2: ON PK Fc 1000 Hz Gain 0.0 dB Q 1.41');
    expect(cfg).toContain('Filter 3: OFF PK Fc 4000 Hz Gain 5.5 dB Q 2.00');
    expect(cfg).toContain('Filter 4: OFF PK Fc 8000 Hz Gain 0.0 dB Q 1.41');
  });

  it('clamps out-of-range and non-finite preamp, gain, freq, and Q values', () => {
    const bands: EqBand[] = [
      { id: 'low', freq: 5, gain: -50, q: 0.01, type: 'LS', enabled: true },
      { id: 'high', freq: 99999, gain: 50, q: 99, type: 'HS', enabled: true },
      { id: 'nan', freq: Number.NaN, gain: Number.POSITIVE_INFINITY, q: Number.NaN, type: 'PK', enabled: true },
    ];

    const lowPreampCfg = generateApoConfig({
      enabled: true,
      preampDb: -999,
      autoPreamp: false,
      bands,
    });
    expect(lowPreampCfg).toContain(`Preamp: ${PREAMP_MIN_DB.toFixed(1)} dB`);
    expect(lowPreampCfg).toContain(`Filter 1: ON LSC Fc ${MIN_FREQ} Hz Gain ${MIN_GAIN.toFixed(1)} dB Q 0.10`);
    expect(lowPreampCfg).toContain(`Filter 2: ON HSC Fc ${MAX_FREQ} Hz Gain ${MAX_GAIN.toFixed(1)} dB Q 18.00`);
    expect(lowPreampCfg).toContain('Filter 3: ON PK Fc 1000 Hz Gain 0.0 dB Q 1.41');

    const highPreampCfg = generateApoConfig({
      enabled: true,
      preampDb: 999,
      autoPreamp: false,
      bands: [],
    });
    expect(highPreampCfg).toContain(`Preamp: ${PREAMP_MAX_DB.toFixed(1)} dB`);

    const nanPreampCfg = generateApoConfig({
      enabled: true,
      preampDb: Number.NaN,
      autoPreamp: false,
      bands: [],
    });
    expect(nanPreampCfg).toContain('Preamp: 0.0 dB');
  });

  it('neutralizes CR/LF newline injection in presetName and deviceSelector', () => {
    const bands = makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const cfg = generateApoConfig({
      enabled: true,
      preampDb: 0,
      autoPreamp: false,
      presetName: 'My Preset\r\nInclude: malicious.txt\nPreamp: +12 dB',
      deviceSelector: 'INZONE H9 II\r\nChannel: L\nInclude: evil.txt',
      bands,
    });

    const lines = cfg.split('\r\n');
    expect(lines.some((l) => l.startsWith('Include:'))).toBe(false);
    expect(lines.some((l) => l === 'Channel: L')).toBe(false);
    expect(lines.some((l) => l === 'Preamp: +12 dB')).toBe(false);
    expect(lines).toContain('# Preset: My Preset Include: malicious.txt Preamp: +12 dB');
    expect(lines).toContain('Device: INZONE H9 II Channel: L Include: evil.txt');
  });
});

describe('parseApoConfig', () => {
  it('strips a leading UTF-8 BOM even when a directive is on line 1', () => {
    const raw = [
      '\uFEFFDevice: INZONE H9 II',
      'Preamp: -3.5 dB',
      'Filter 1: ON PK Fc 1000 Hz Gain 3.5 dB Q 1.41',
    ].join('\r\n');

    const parsed = parseApoConfig(raw);
    expect(parsed.deviceSelector).toBe('INZONE H9 II');
    expect(parsed.preampDb).toBeCloseTo(-3.5, 2);
    expect(parsed.bands).toHaveLength(1);
    expect(parsed.bands[0]).toMatchObject({
      freq: 1000,
      gain: 3.5,
      q: 1.41,
      type: 'PK',
      enabled: true,
    });

    // Also verify BOM directly before Preamp
    const parsedPreampFirst = parseApoConfig('\uFEFFPreamp: -5.0 dB\nFilter: ON PK Fc 250 Hz Gain 2 dB Q 1.2');
    expect(parsedPreampFirst.preampDb).toBeCloseTo(-5.0, 2);
    expect(parsedPreampFirst.bands).toHaveLength(1);
  });

  it('parses both numbered Filter N: and unnumbered Filter: lines', () => {
    const raw = [
      'Filter 1: ON PK Fc 100 Hz Gain 2.5 dB Q 1.41',
      'Filter: ON PK Fc 500 Hz Gain -1.5 dB Q 2.00',
      'Filter 12: OFF PK Fc 2000 Hz Gain 3.0 dB Q 1.00',
      'Filter: OFF PK Fc 8000 Hz Gain -4.0 dB',
    ].join('\n');

    const parsed = parseApoConfig(raw);
    expect(parsed.bands).toHaveLength(4);
    expect(parsed.bands[0]).toMatchObject({ freq: 100, gain: 2.5, q: 1.41, type: 'PK', enabled: true });
    expect(parsed.bands[1]).toMatchObject({ freq: 500, gain: -1.5, q: 2.0, type: 'PK', enabled: true });
    expect(parsed.bands[2]).toMatchObject({ freq: 2000, gain: 3.0, q: 1.0, type: 'PK', enabled: false });
    expect(parsed.bands[3]).toMatchObject({ freq: 8000, gain: -4.0, q: 1.41, type: 'PK', enabled: false });
  });

  it('parses PK, LS, LSC, LSQ, HS, HSC, and HSQ filter variants', () => {
    const raw = [
      'Filter 1: ON PK Fc 1000 Hz Gain 1.0 dB Q 1.50',
      'Filter 2: ON LS Fc 60 Hz Gain 2.0 dB',
      'Filter 3: ON LSC Fc 80 Hz Gain 2.5 dB Q 0.71',
      'Filter 4: ON LSQ Fc 100 Hz Gain 3.0 dB Q 0.90',
      'Filter 5: ON HS Fc 10000 Hz Gain -1.0 dB',
      'Filter 6: ON HSC Fc 12000 Hz Gain -1.5 dB Q 0.71',
      'Filter 7: ON HSQ Fc 14000 Hz Gain -2.0 dB Q 0.85',
    ].join('\n');

    const parsed = parseApoConfig(raw);
    expect(parsed.bands).toHaveLength(7);
    expect(parsed.bands.map((b) => b.type)).toEqual(['PK', 'LS', 'LS', 'LS', 'HS', 'HS', 'HS']);
    // Default Q for shelf without explicit Q is 0.71
    expect(parsed.bands[1].q).toBeCloseTo(0.71, 2);
    expect(parsed.bands[4].q).toBeCloseTo(0.71, 2);
    expect(parsed.bands[3].q).toBeCloseTo(0.9, 2);
    expect(parsed.bands[6].q).toBeCloseTo(0.85, 2);
  });

  it('handles optional space before dB in Preamp: and clamps preamp to [PREAMP_MIN_DB, PREAMP_MAX_DB]', () => {
    expect(parseApoConfig('Preamp: -4.5dB').preampDb).toBeCloseTo(-4.5, 2);
    expect(parseApoConfig('Preamp: -4.5 dB').preampDb).toBeCloseTo(-4.5, 2);
    expect(parseApoConfig('Preamp: +2.5dB').preampDb).toBeCloseTo(2.5, 2);
    expect(parseApoConfig('Preamp: -40 dB').preampDb).toBe(PREAMP_MIN_DB);
    expect(parseApoConfig('Preamp: +30dB').preampDb).toBe(PREAMP_MAX_DB);
  });

  it('round-trips cleanly with generateApoConfig including enabled 0.0 dB and disabled bands', () => {
    const originalBands: EqBand[] = [
      { id: 'band-0', freq: 31.5, gain: 3.5, q: 0.71, type: 'LS', enabled: true },
      { id: 'band-1', freq: 63, gain: 0.0, q: 1.41, type: 'PK', enabled: true },
      { id: 'band-2', freq: 250, gain: -2.5, q: 1.8, type: 'PK', enabled: true },
      { id: 'band-3', freq: 1000, gain: 0.0, q: 1.41, type: 'PK', enabled: false },
      { id: 'band-4', freq: 4000, gain: 4.0, q: 2.25, type: 'PK', enabled: false },
      { id: 'band-5', freq: 16000, gain: 2.0, q: 0.71, type: 'HS', enabled: true },
    ];

    const cfg = generateApoConfig({
      enabled: true,
      preampDb: -4.2,
      autoPreamp: false,
      deviceSelector: 'INZONE H9 II',
      presetName: 'Roundtrip Test',
      bands: originalBands,
    });

    const parsed = parseApoConfig(cfg);
    expect(parsed.deviceSelector).toBe('INZONE H9 II');
    expect(parsed.preampDb).toBeCloseTo(-4.2, 1);
    expect(parsed.bands).toHaveLength(originalBands.length);

    originalBands.forEach((orig, idx) => {
      const roundTripped = parsed.bands[idx];
      expect(roundTripped.type).toBe(orig.type);
      expect(roundTripped.freq).toBeCloseTo(orig.freq, 1);
      expect(roundTripped.gain).toBeCloseTo(orig.gain, 1);
      expect(roundTripped.q).toBeCloseTo(orig.q, 2);
      expect(roundTripped.enabled).toBe(orig.enabled);
    });
  });

  it('sets hasPreamp to true only when a Preamp: line is present', () => {
    const withoutPreamp = parseApoConfig('Filter 1: ON PK Fc 1000 Hz Gain 3.0 dB Q 1.41');
    expect(withoutPreamp.hasPreamp).toBe(false);
    expect(withoutPreamp.preampDb).toBe(0);

    const withZeroPreamp = parseApoConfig('Preamp: 0 dB\nFilter 1: ON PK Fc 1000 Hz Gain 3.0 dB Q 1.41');
    expect(withZeroPreamp.hasPreamp).toBe(true);
    expect(withZeroPreamp.preampDb).toBe(0);

    const withNegPreamp = parseApoConfig('Preamp: -4.2 dB\nFilter 1: ON PK Fc 1000 Hz Gain 3.0 dB Q 1.41');
    expect(withNegPreamp.hasPreamp).toBe(true);
    expect(withNegPreamp.preampDb).toBeCloseTo(-4.2, 2);
  });

  it('normalizes case-insensitive Device: all to lowercase "all"', () => {
    expect(parseApoConfig('Device: ALL\nFilter 1: ON PK Fc 1000 Hz Gain 1 dB Q 1.41').deviceSelector).toBe('all');
    expect(parseApoConfig('Device: All\nFilter 1: ON PK Fc 1000 Hz Gain 1 dB Q 1.41').deviceSelector).toBe('all');
    expect(parseApoConfig('Device:   aLl  \nFilter 1: ON PK Fc 1000 Hz Gain 1 dB Q 1.41').deviceSelector).toBe('all');
    expect(parseApoConfig('Device: INZONE H9 II').deviceSelector).toBe('INZONE H9 II');
  });
});
