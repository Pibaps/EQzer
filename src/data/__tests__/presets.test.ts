import { describe, expect, it } from 'vitest';
import { BUILT_IN_PRESETS, DEFAULT_PRESET_ID } from '../presets';
import { detectClippingRisk } from '../../audio/dsp';

describe('Built-in Presets Integrity', () => {
  it('has unique IDs and valid default preset', () => {
    const ids = BUILT_IN_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(DEFAULT_PRESET_ID);
  });

  it('guarantees ZERO built-in presets clip even when autoPreamp is disabled', () => {
    for (const preset of BUILT_IN_PRESETS) {
      const { isClipping, peakAfterPreampDb } = detectClippingRisk(
        preset.bands,
        preset.preamp,
        48000
      );
      expect(
        isClipping,
        `Preset "${preset.id}" clips with peakAfterPreampDb=${peakAfterPreampDb} (preamp=${preset.preamp})`
      ).toBe(false);
    }
  });

  it('uses a genuine High-Pass filter in hw-laptop-rescue', () => {
    const laptop = BUILT_IN_PRESETS.find((p) => p.id === 'hw-laptop-rescue');
    expect(laptop).toBeDefined();
    expect(laptop?.bands.some((b) => b.type === 'HP')).toBe(true);
  });

  it('uses true parametric Q > 2.5 on Beyerdynamic DT 990 Pro treble spike correction', () => {
    const dt990 = BUILT_IN_PRESETS.find((p) => p.id === 'hp-dt990-pro');
    expect(dt990).toBeDefined();
    expect(dt990?.bands.some((b) => b.freq >= 8000 && b.q >= 3.5 && b.gain <= -5)).toBe(true);
  });
});
