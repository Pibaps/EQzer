import { describe, it, expect } from 'vitest';
import { BUILT_IN_PRESETS, DEFAULT_PRESET_ID } from '../presets';
import { generateApoConfig, parseApoConfig } from '../../audio/apoConfig';
import { MAX_FREQ, MAX_GAIN, MIN_FREQ, MIN_GAIN } from '../../audio/dsp';
import { CATEGORY_META, FilterType, PREAMP_MAX_DB, PREAMP_MIN_DB } from '../../types/eq';

const VALID_CATEGORIES = new Set(Object.keys(CATEGORY_META));
const VALID_FILTER_TYPES = new Set<FilterType>(['PK', 'LS', 'HS']);

describe('Built-in preset library', () => {
  it('contains at least 70 presets with unique IDs and valid metadata', () => {
    expect(BUILT_IN_PRESETS.length).toBeGreaterThanOrEqual(70);

    const seenIds = new Set<string>();
    for (const preset of BUILT_IN_PRESETS) {
      expect(preset.id.trim().length).toBeGreaterThan(0);
      expect(seenIds.has(preset.id)).toBe(false);
      seenIds.add(preset.id);

      expect(preset.name.trim().length).toBeGreaterThan(0);
      expect(preset.subtitle.trim().length).toBeGreaterThan(0);
      expect(preset.description.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(preset.tags)).toBe(true);
      expect(preset.tags.length).toBeGreaterThan(0);
      for (const tag of preset.tags) {
        expect(typeof tag).toBe('string');
        expect(tag.trim().length).toBeGreaterThan(0);
      }

      expect(VALID_CATEGORIES.has(preset.category)).toBe(true);
      expect(Number.isFinite(preset.preamp)).toBe(true);
      expect(preset.preamp).toBeGreaterThanOrEqual(PREAMP_MIN_DB);
      expect(preset.preamp).toBeLessThanOrEqual(PREAMP_MAX_DB);
    }
  });

  it('has valid finite band parameters for every band in every preset', () => {
    for (const preset of BUILT_IN_PRESETS) {
      expect(preset.bands.length).toBeGreaterThan(0);
      for (const band of preset.bands) {
        expect(band.id.trim().length).toBeGreaterThan(0);
        expect(Number.isFinite(band.freq)).toBe(true);
        expect(band.freq).toBeGreaterThanOrEqual(MIN_FREQ);
        expect(band.freq).toBeLessThanOrEqual(MAX_FREQ);

        expect(Number.isFinite(band.gain)).toBe(true);
        expect(band.gain).toBeGreaterThanOrEqual(MIN_GAIN);
        expect(band.gain).toBeLessThanOrEqual(MAX_GAIN);

        expect(Number.isFinite(band.q)).toBe(true);
        expect(band.q).toBeGreaterThanOrEqual(0.1);
        expect(band.q).toBeLessThanOrEqual(18);

        expect(VALID_FILTER_TYPES.has(band.type)).toBe(true);
        expect(typeof band.enabled).toBe('boolean');
      }
    }
  });

  it('includes DEFAULT_PRESET_ID and music-flat-reference', () => {
    const defaultPreset = BUILT_IN_PRESETS.find((p) => p.id === DEFAULT_PRESET_ID);
    expect(defaultPreset).toBeDefined();

    const flatPreset = BUILT_IN_PRESETS.find((p) => p.id === 'music-flat-reference');
    expect(flatPreset).toBeDefined();
    expect(flatPreset?.bands.every((b) => b.gain === 0)).toBe(true);
  });

  it('round-trips cleanly through generateApoConfig and parseApoConfig for every built-in preset', () => {
    for (const preset of BUILT_IN_PRESETS) {
      const cfg = generateApoConfig({
        enabled: true,
        preampDb: preset.preamp,
        autoPreamp: false,
        deviceSelector: preset.recommendedDevice ?? 'all',
        presetName: preset.name,
        bands: preset.bands,
      });

      const parsed = parseApoConfig(cfg);
      expect(parsed.preampDb).toBeCloseTo(preset.preamp, 1);
      expect(parsed.bands).toHaveLength(preset.bands.length);

      preset.bands.forEach((band, idx) => {
        const parsedBand = parsed.bands[idx];
        expect(parsedBand.type).toBe(band.type);
        expect(parsedBand.freq).toBeCloseTo(band.freq, 1);
        expect(parsedBand.gain).toBeCloseTo(band.gain, 1);
        expect(parsedBand.q).toBeCloseTo(band.q, 2);
        expect(parsedBand.enabled).toBe(band.enabled);
      });
    }
  });
});
