import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { STORAGE_KEY, loadState, sanitizeBand, sanitizePreset } from '../App';
import { EqBand, PREAMP_MAX_DB, PREAMP_MIN_DB } from '../types/eq';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Persistence sanitization helpers', () => {
  it('sanitizeBand clamps out-of-range values and falls back for empty id', () => {
    const clean = sanitizeBand(
      { id: '', freq: 5, gain: 42, q: 100, type: 'PK', enabled: true },
      3
    );
    expect(clean).toEqual({
      id: 'band-3',
      freq: 20,
      gain: 15,
      q: 18,
      type: 'PK',
      enabled: true,
    });

    const lowClamped = sanitizeBand(
      { id: 'b0', freq: 99999, gain: -99, q: 0.001, type: 'LS', enabled: false },
      0
    );
    expect(lowClamped).toEqual({
      id: 'b0',
      freq: 20000,
      gain: -15,
      q: 0.1,
      type: 'LS',
      enabled: false,
    });
  });

  it('sanitizeBand rejects invalid band objects', () => {
    expect(sanitizeBand(null, 0)).toBeNull();
    expect(sanitizeBand('not-an-object', 0)).toBeNull();
    expect(sanitizeBand({ id: 'b0', freq: Number.NaN, gain: 0, q: 1, type: 'PK', enabled: true }, 0)).toBeNull();
    expect(sanitizeBand({ id: 'b0', freq: 1000, gain: Number.POSITIVE_INFINITY, q: 1, type: 'PK', enabled: true }, 0)).toBeNull();
    expect(sanitizeBand({ id: 'b0', freq: 1000, gain: 0, q: 1, type: 'NOTCH', enabled: true }, 0)).toBeNull();
    expect(sanitizeBand({ id: 'b0', freq: 1000, gain: 0, q: 1, type: 'PK', enabled: 'yes' }, 0)).toBeNull();
    expect(sanitizeBand({ id: 123, freq: 1000, gain: 0, q: 1, type: 'PK', enabled: true }, 0)).toBeNull();
  });

  it('sanitizePreset filters invalid bands, clamps preamp, and rejects malformed presets', () => {
    expect(sanitizePreset(null)).toBeNull();
    expect(sanitizePreset({ id: 'p1', name: 'No Bands' })).toBeNull();
    expect(sanitizePreset({ id: 'p1', name: 'All Invalid Bands', bands: [null, { bad: true }] })).toBeNull();

    const sanitized = sanitizePreset({
      id: 'custom-1',
      name: 'My Custom Curve',
      preamp: -999,
      tags: ['Valid', 123, null],
      bands: [
        { id: 'b0', freq: 63, gain: 3, q: 1.2, type: 'LS', enabled: true },
        { id: 'bad', freq: 'oops', gain: 0, q: 1, type: 'PK', enabled: true },
        { id: 'b2', freq: 4000, gain: 25, q: 0.01, type: 'HS', enabled: false },
      ],
    });

    expect(sanitized).not.toBeNull();
    expect(sanitized!.id).toBe('custom-1');
    expect(sanitized!.category).toBe('custom');
    expect(sanitized!.isCustom).toBe(true);
    expect(sanitized!.preamp).toBe(PREAMP_MIN_DB);
    expect(sanitized!.tags).toEqual(['Valid']);
    expect(sanitized!.bands).toHaveLength(2);
    expect(sanitized!.bands[1]).toEqual({
      id: 'b2',
      freq: 4000,
      gain: 15,
      q: 0.1,
      type: 'HS',
      enabled: false,
    });
  });
});

describe('loadState localStorage persistence', () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let mockStorage: Storage;

  beforeEach(() => {
    mockStorage = createMemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (originalDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  });

  it('returns empty object when storage is empty, corrupted JSON, or non-object JSON', () => {
    expect(loadState()).toEqual({});

    mockStorage.setItem(STORAGE_KEY, '{not valid json');
    expect(loadState()).toEqual({});

    for (const nonObj of ['null', '"string"', '123', 'true', '[]']) {
      mockStorage.setItem(STORAGE_KEY, nonObj);
      expect(loadState()).toEqual({});
    }
  });

  it('clamps out-of-range values and filters malformed bands, customPresets, and non-array favorites', () => {
    mockStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        manualPreamp: 99,
        favorites: 'not-an-array',
        customPresets: [
          null,
          { id: 'bad', name: 'Bad', bands: [] },
          {
            id: 'good-custom',
            name: 'Good Custom',
            preamp: -50,
            bands: [{ id: 'b0', freq: 1000, gain: 2, q: 1.41, type: 'PK', enabled: true }],
          },
        ],
        bands: [
          { id: 'b0', freq: 10, gain: 99, q: 50, type: 'PK', enabled: true },
          { broken: true },
          null,
        ],
      })
    );

    const state = loadState();
    expect(state.manualPreamp).toBe(PREAMP_MAX_DB);
    expect(state.favorites).toBeUndefined();
    expect(state.customPresets).toHaveLength(1);
    expect(state.customPresets![0].id).toBe('good-custom');
    expect(state.customPresets![0].preamp).toBe(PREAMP_MIN_DB);
    expect(state.bands).toEqual([
      { id: 'b0', freq: 20, gain: 15, q: 18, type: 'PK', enabled: true },
    ]);
  });

  it('migrates legacy activePresetId to presetIdA when presetIdA is absent', () => {
    mockStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        activePresetId: 'h9ii-fps-valorant',
      })
    );
    expect(loadState().presetIdA).toBe('h9ii-fps-valorant');

    // Explicit presetIdA takes precedence over legacy activePresetId
    mockStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        presetIdA: 'h9ii-music-hifi',
        activePresetId: 'h9ii-fps-valorant',
      })
    );
    expect(loadState().presetIdA).toBe('h9ii-music-hifi');
  });

  it('persists full Slot A, Slot B, activeSlot, and state fields accurately', () => {
    const bandsA: EqBand[] = [
      { id: 'a0', freq: 31.5, gain: 3.5, q: 0.71, type: 'LS', enabled: true },
      { id: 'a1', freq: 4000, gain: 4.0, q: 1.5, type: 'PK', enabled: true },
    ];
    const bandsB: EqBand[] = [
      { id: 'b0', freq: 31.5, gain: -2.0, q: 0.71, type: 'LS', enabled: true },
      { id: 'b1', freq: 16000, gain: 1.5, q: 0.71, type: 'HS', enabled: false },
    ];

    mockStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        masterEnabled: false,
        autoPreamp: false,
        manualPreamp: -3.5,
        activeSlot: 'B',
        presetIdA: 'h9ii-harman-xm6-fix',
        presetIdB: 'music-flat-reference',
        selectedDeviceSelector: '  INZONE H9 II  ',
        favorites: ['h9ii-harman-xm6-fix', 42, 'h9ii-fps-valorant'],
        bands: bandsA,
        bandsB,
      })
    );

    const state = loadState();
    expect(state.masterEnabled).toBe(false);
    expect(state.autoPreamp).toBe(false);
    expect(state.manualPreamp).toBe(-3.5);
    expect(state.activeSlot).toBe('B');
    expect(state.presetIdA).toBe('h9ii-harman-xm6-fix');
    expect(state.presetIdB).toBe('music-flat-reference');
    expect(state.selectedDeviceSelector).toBe('INZONE H9 II');
    expect(state.favorites).toEqual(['h9ii-harman-xm6-fix', 'h9ii-fps-valorant']);
    expect(state.bands).toEqual(bandsA);
    expect(state.bandsB).toEqual(bandsB);
  });
});
