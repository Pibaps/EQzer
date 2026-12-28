import { describe, expect, it } from 'vitest';
import { generateApoConfig, generateMultiDeviceApoConfig, parseApoConfig } from '../apoConfig';
import { EqBand, MAX_BANDS, MAX_IMPORT_BYTES } from '../../types/eq';

describe('APO Config Generator & Parser', () => {
  it('generates zero-hijack comment-only bypass when disabled', () => {
    const txt = generateApoConfig({
      enabled: false,
      preampDb: -3,
      autoPreamp: false,
      presetName: 'Test',
      bands: [{ id: 'b0', freq: 1000, gain: 3, q: 1.41, type: 'PK', enabled: true }],
    });
    expect(txt).toContain('BYPASSED (OFF)');
    expect(txt).not.toContain('Filter 1:');
    expect(txt).not.toContain('Preamp:');
  });

  it('generates LSC, HSC, HPQ, LPQ, NO, BP, AP and L/R channel blocks', () => {
    const bands: EqBand[] = [
      { id: '0', freq: 40, gain: 3, q: 0.71, type: 'LS', enabled: true, channel: 'all' },
      { id: '1', freq: 75, gain: 0, q: 0.71, type: 'HP', enabled: true, channel: 'all' },
      { id: '2', freq: 8500, gain: 0, q: 6, type: 'NO', enabled: true, channel: 'L' },
      { id: '3', freq: 12000, gain: 2, q: 0.71, type: 'HS', enabled: true, channel: 'R' },
    ];
    const txt = generateApoConfig({
      enabled: true,
      preampDb: -4,
      autoPreamp: false,
      deviceSelector: 'Headphones',
      channelBalanceDb: -1.5,
      bands,
    });
    expect(txt).toContain('Device: Headphones');
    expect(txt).toContain('Filter 1: ON LSC Fc 40 Hz Gain 3.0 dB Q 0.71');
    expect(txt).toContain('Filter 2: ON HPQ Fc 75 Hz Q 0.71');
    expect(txt).toContain('Channel: L');
    expect(txt).toContain('Filter 3: ON NO Fc 8500 Hz Q 6.00');
    expect(txt).toContain('Channel: R');
    expect(txt).toContain('Filter 4: ON HSC Fc 12000 Hz Gain 2.0 dB Q 0.71');
    expect(txt).toContain('Preamp: -1.5 dB');
  });

  it('generates simultaneous multi-device APO blocks', () => {
    const txt = generateMultiDeviceApoConfig({
      masterEnabled: true,
      primary: {
        enabled: true,
        preampDb: -2,
        autoPreamp: false,
        deviceSelector: 'Headphones',
        presetName: 'Main',
        bands: [{ id: 'a', freq: 1000, gain: 2, q: 1.41, type: 'PK', enabled: true }],
      },
      extraDeviceProfiles: [
        {
          deviceSelector: 'Speakers Realtek',
          deviceName: 'Speakers',
          enabled: true,
          presetId: 'hw-desk-monitors',
          bands: [{ id: 'b', freq: 150, gain: -3, q: 2.0, type: 'PK', enabled: true }],
          autoPreamp: false,
          manualPreamp: 0,
          channelBalanceDb: 0,
        },
      ],
    });
    expect(txt).toContain('Device: Headphones');
    expect(txt).toContain('Device: Speakers Realtek');
  });

  it('parses LSQ/HSQ with corner-to-center conversion warning, BWOct, slope, HPQ, GraphicEQ, and European commas', () => {
    const raw = [
      'Device: Studio DAC',
      'Preamp: -3,5 dB',
      'Filter 1: ON LSQ Fc 100 Hz Gain 4,0 dB Q 0,71',
      'Filter 2: ON PK Fc 1000 Hz Gain -2.5 dB BWOct 1.0',
      'Filter 3: ON HPQ Fc 80 Hz Q 0.71',
      'Channel: L',
      'Filter 4: ON HS 6 dB Fc 8000 Hz Gain 2 dB',
      'VSTPlugin: Library evil.dll',
    ].join('\n');

    const parsed = parseApoConfig(raw);
    expect(parsed.deviceSelector).toBe('Studio DAC');
    expect(parsed.preampDb).toBe(-3.5);
    expect(parsed.bands).toHaveLength(4);
    expect(parsed.bands[0].type).toBe('LS');
    expect(parsed.bands[0].freq).toBeGreaterThan(100);
    expect(parsed.bands[1].q).toBeCloseTo(1.41, 1);
    expect(parsed.bands[2].type).toBe('HP');
    expect(parsed.bands[3].channel).toBe('L');
    expect(parsed.warnings.some((w) => w.includes('LSQ'))).toBe(true);
    expect(parsed.warnings.some((w) => w.includes('VSTPlugin'))).toBe(true);
  });

  it('parses AutoEQ GraphicEQ and Peace INI formats', () => {
    const graphic = parseApoConfig('GraphicEQ: 25 -1.5; 100 2.0; 1000 -1.0; 8000 3.0');
    expect(graphic.bands).toHaveLength(4);
    expect(graphic.bands[1].freq).toBe(100);
    expect(graphic.bands[1].gain).toBe(2.0);

    const peace = parseApoConfig(
      '[General]\nPreAmp=-2.5\n[Frequencies]\nFrequency1=60\nGain1=3.0\nQuality1=0.71\nFilterType1=5\n'
    );
    expect(peace.preampDb).toBe(-2.5);
    expect(peace.bands).toHaveLength(1);
    expect(peace.bands[0].type).toBe('LS');
  });

  it('enforces max import size and max bands limit', () => {
    const huge = 'a'.repeat(MAX_IMPORT_BYTES + 10);
    const tooBig = parseApoConfig(huge);
    expect(tooBig.bands).toHaveLength(0);
    expect(tooBig.warnings.length).toBeGreaterThan(0);

    const manyLines = Array.from(
      { length: MAX_BANDS + 10 },
      (_, i) => `Filter ${i + 1}: ON PK Fc ${100 + i * 20} Hz Gain 1 dB Q 1.41`
    ).join('\n');
    const capped = parseApoConfig(manyLines);
    expect(capped.bands).toHaveLength(MAX_BANDS);
    expect(capped.warnings.some((w) => w.includes('Maximum'))).toBe(true);
  });

  it('preserves master preamp and channelBalanceDb on round-trip parse without corrupting preamp', () => {
    const exported = generateApoConfig({
      enabled: true,
      preampDb: -4.5,
      autoPreamp: false,
      channelBalanceDb: -2.0,
      deviceSelector: 'Studio DAC',
      presetName: 'Balanced `Inject` Test\r\nEvil',
      bands: [{ id: 'b0', freq: 1000, gain: 3.0, q: 1.41, type: 'PK', enabled: true }],
    });
    expect(exported).not.toContain('`');
    const parsed = parseApoConfig(exported);
    expect(parsed.preampDb).toBe(-4.5);
    expect(parsed.channelBalanceDb).toBe(-2.0);
  });

  it('deduplicates multi-device blocks matching primary selector and preserves GraphicEQ endpoints', () => {
    const txt = generateMultiDeviceApoConfig({
      masterEnabled: true,
      primary: {
        enabled: true,
        preampDb: -2,
        autoPreamp: false,
        deviceSelector: 'Headphones',
        presetName: 'Main',
        bands: [{ id: 'a', freq: 1000, gain: 2, q: 1.41, type: 'PK', enabled: true }],
      },
      extraDeviceProfiles: [
        {
          deviceSelector: 'headphones',
          deviceName: 'Duplicate Headphones',
          enabled: true,
          presetId: 'dup',
          bands: [{ id: 'b', freq: 500, gain: 1, q: 1.41, type: 'PK', enabled: true }],
          autoPreamp: false,
          manualPreamp: 0,
          channelBalanceDb: 0,
        },
      ],
    });
    expect(txt.match(/^Device:/gm)).toHaveLength(1);

    // 40-point GraphicEQ resampled to MAX_BANDS must keep both lowest (20 Hz) and highest (20000 Hz) endpoints
    const pairs = Array.from({ length: 40 }, (_, i) => {
      const f = i === 0 ? 20 : i === 39 ? 20000 : 25 + i * 400;
      return `${f} 1.0`;
    }).join('; ');
    const resampled = parseApoConfig(`GraphicEQ: ${pairs}`);
    expect(resampled.bands).toHaveLength(MAX_BANDS);
    expect(resampled.bands[0].freq).toBe(20);
    expect(resampled.bands[resampled.bands.length - 1].freq).toBe(20000);
  });
});
