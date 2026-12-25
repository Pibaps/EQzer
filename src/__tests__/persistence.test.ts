import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllPersistedState,
  createDefaultState,
  LEGACY_STORAGE_KEY_V1,
  loadState,
  PRESETS_STORAGE_KEY,
  sanitizeBand,
  sanitizePreset,
  saveStateNow,
  SESSION_STORAGE_KEY,
} from '../services/persistence';

describe('Persistence Service (v2 schema & v1 migration)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saves and reloads full v2 state roundtrip including isolated Slot A & Slot B preamps', () => {
    const state = createDefaultState();
    state.activeSlot = 'B';
    state.slotA.autoPreamp = false;
    state.slotA.manualPreamp = -4.5;
    state.slotB.autoPreamp = true;
    state.slotB.manualPreamp = -1.0;
    state.slotB.channelBalanceDb = -2.0;
    state.theme = 'dark';
    state.sampleRate = 96000;
    state.customPresets = [
      {
        id: 'custom-1',
        name: 'My Studio Curve',
        subtitle: 'Custom',
        category: 'custom',
        description: 'Test',
        tags: ['Custom'],
        preamp: -2,
        bands: state.slotA.bands,
        isCustom: true,
      },
    ];

    const res = saveStateNow(state);
    expect(res.ok).toBe(true);
    expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBeTruthy();
    expect(localStorage.getItem(PRESETS_STORAGE_KEY)).toBeTruthy();

    const loaded = loadState();
    expect(loaded.activeSlot).toBe('B');
    expect(loaded.slotA.manualPreamp).toBe(-4.5);
    expect(loaded.slotA.autoPreamp).toBe(false);
    expect(loaded.slotB.channelBalanceDb).toBe(-2.0);
    expect(loaded.theme).toBe('dark');
    expect(loaded.sampleRate).toBe(96000);
    expect(loaded.customPresets).toHaveLength(1);
    expect(loaded.customPresets[0].name).toBe('My Studio Curve');
  });

  it('migrates legacy v1 state cleanly to v2 schema', () => {
    const legacy = {
      masterEnabled: false,
      autoPreamp: false,
      manualPreamp: -3.2,
      activeSlot: 'A',
      presetIdA: 'music-harman-tilt',
      selectedDeviceSelector: 'Headphones',
      bandsA: [{ id: 'b0', freq: 100, gain: 2, q: 1.41, type: 'PK', enabled: true }],
      bandsB: [{ id: 'b0', freq: 200, gain: -2, q: 1.41, type: 'PK', enabled: true }],
      customPresets: [],
      favorites: ['music-harman-tilt'],
    };
    localStorage.setItem(LEGACY_STORAGE_KEY_V1, JSON.stringify(legacy));

    const loaded = loadState();
    expect(loaded.masterEnabled).toBe(false);
    expect(loaded.slotA.manualPreamp).toBe(-3.2);
    expect(loaded.slotA.bands[0].freq).toBe(100);
    expect(loaded.selectedDeviceSelector).toBe('Headphones');
  });

  it('backs up corrupt JSON and falls back to defaults', () => {
    localStorage.setItem(SESSION_STORAGE_KEY, '{corrupt-json');
    const loaded = loadState();
    expect(loaded.masterEnabled).toBe(true);
    const keys = Object.keys(localStorage);
    expect(keys.some((k) => k.startsWith(`${SESSION_STORAGE_KEY}.corrupt.`))).toBe(true);
  });

  it('sanitizes out-of-range bands and presets safely', () => {
    const band = sanitizeBand({ freq: 999999, gain: 99, q: 0.001, type: 'INVALID' }, 0);
    expect(band).not.toBeNull();
    expect(band?.freq).toBe(20000);
    expect(band?.gain).toBe(24);
    expect(band?.q).toBe(0.1);
    expect(band?.type).toBe('PK');

    expect(sanitizePreset({ name: 'Broken', bands: [] }, 0)).toBeNull();
    clearAllPersistedState();
  });
});
