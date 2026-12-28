import { create } from 'zustand';
import {
  ChannelTarget,
  DeviceEqProfile,
  EqBand,
  EqPreset,
  EqSlotState,
  FilterType,
  GraphScaleDb,
  MAX_BANDS,
  MAX_FREQ,
  MAX_GAIN,
  MAX_Q,
  MIN_FREQ,
  MIN_GAIN,
  MIN_Q,
  PREAMP_MAX_DB,
  PREAMP_MIN_DB,
  SampleRateHz,
  ThemePreference,
} from '../types/eq';
import { BUILT_IN_PRESETS } from '../data/presets';
import { clamp, computeAutoPreampDb } from '../audio/dsp';
import { cloneBands, loadState, PersistedState, saveStateNow } from '../services/persistence';

const MAX_UNDO_STACK = 50;

interface UndoSnapshot {
  activeSlot: 'A' | 'B';
  slotA: EqSlotState;
  slotB: EqSlotState;
}

export interface EqStoreState extends PersistedState {
  selectedBandId: string | null;
  soloBandId: string | null;
  past: UndoSnapshot[];
  future: UndoSnapshot[];
  storageError: string | null;

  // Derived helpers
  getActiveSlotState: () => EqSlotState;
  getEffectivePreampDb: (slot?: EqSlotState) => number;
  getAllPresets: () => EqPreset[];

  // Actions — Master & Slot
  setMasterEnabled: (enabled: boolean) => void;
  toggleMasterEnabled: () => void;
  setActiveSlot: (slot: 'A' | 'B') => void;
  copyActiveSlotToOther: () => void;
  setSelectedDeviceSelector: (selector: string) => void;
  setSelectedBandId: (bandId: string | null) => void;
  setSoloBandId: (bandId: string | null) => void;

  // Actions — Parametric Band Editing
  pushUndoSnapshot: () => void;
  updateBand: (
    bandId: string,
    patch: Partial<Pick<EqBand, 'freq' | 'gain' | 'q' | 'type' | 'enabled' | 'channel'>>,
    recordHistory?: boolean
  ) => void;
  addBand: (freq?: number, gain?: number, type?: FilterType, q?: number) => EqBand | null;
  removeBand: (bandId: string) => void;
  setAutoPreamp: (enabled: boolean) => void;
  setManualPreamp: (db: number) => void;
  setChannelBalanceDb: (db: number) => void;
  flattenActiveSlot: () => void;
  revertActiveSlot: () => void;

  // Actions — Undo/Redo
  undo: () => boolean;
  redo: () => boolean;

  // Actions — Presets CRUD
  selectPreset: (preset: EqPreset) => void;
  saveCustomPreset: (name: string, description: string, recommendedDevice?: string) => EqPreset;
  updateCustomPreset: (presetId: string) => boolean;
  renameCustomPreset: (presetId: string, newName: string) => void;
  duplicatePreset: (preset: EqPreset) => EqPreset;
  deleteCustomPreset: (presetId: string) => EqPreset | null;
  restoreCustomPreset: (preset: EqPreset) => void;
  importCustomPresets: (presets: EqPreset[]) => number;
  toggleFavorite: (presetId: string) => void;

  // Actions — Multi-Device Profiles & Auto-Switch
  upsertDeviceProfile: (profile: DeviceEqProfile) => void;
  removeDeviceProfile: (deviceSelector: string) => void;
  toggleDeviceProfile: (deviceSelector: string) => void;
  setAutoSwitchEnabled: (enabled: boolean) => void;
  addAutoSwitchRule: (processName: string, presetId: string) => void;
  removeAutoSwitchRule: (ruleId: string) => void;
  toggleAutoSwitchRule: (ruleId: string) => void;

  // Actions — Preferences
  setTheme: (theme: ThemePreference) => void;
  setGraphScaleDb: (scale: GraphScaleDb) => void;
  setSampleRate: (rate: SampleRateHz) => void;
  setSafetyMarginDb: (margin: number) => void;
  setLoudnessMatch: (enabled: boolean) => void;
  setCloseToTray: (enabled: boolean) => void;
  setAutostart: (enabled: boolean) => void;
  dismissStorageError: () => void;
}

function cloneSlot(slot: EqSlotState): EqSlotState {
  return {
    ...slot,
    bands: cloneBands(slot.bands),
  };
}

function makeSnapshot(state: Pick<EqStoreState, 'activeSlot' | 'slotA' | 'slotB'>): UndoSnapshot {
  return {
    activeSlot: state.activeSlot,
    slotA: cloneSlot(state.slotA),
    slotB: cloneSlot(state.slotB),
  };
}

function generateUniqueId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function extractPersistedState(s: EqStoreState): PersistedState {
  return {
    masterEnabled: s.masterEnabled,
    activeSlot: s.activeSlot,
    selectedDeviceSelector: s.selectedDeviceSelector,
    slotA: s.slotA,
    slotB: s.slotB,
    customPresets: s.customPresets,
    favorites: s.favorites,
    deviceProfiles: s.deviceProfiles,
    autoSwitchEnabled: s.autoSwitchEnabled,
    autoSwitchRules: s.autoSwitchRules,
    theme: s.theme,
    graphScaleDb: s.graphScaleDb,
    sampleRate: s.sampleRate,
    safetyMarginDb: s.safetyMarginDb,
    loudnessMatch: s.loudnessMatch,
    closeToTray: s.closeToTray,
    autostart: s.autostart,
  };
}

const initialPersisted = loadState();
const initialActiveSlot =
  initialPersisted.activeSlot === 'B' ? initialPersisted.slotB : initialPersisted.slotA;

export const useEqStore = create<EqStoreState>((set, get) => ({
  ...initialPersisted,
  selectedBandId: initialActiveSlot.bands[0]?.id ?? null,
  soloBandId: null,
  past: [],
  future: [],
  storageError: null,

  getActiveSlotState: () => {
    const s = get();
    return s.activeSlot === 'A' ? s.slotA : s.slotB;
  },

  getEffectivePreampDb: (slot) => {
    const s = get();
    const target = slot ?? (s.activeSlot === 'A' ? s.slotA : s.slotB);
    return target.autoPreamp
      ? computeAutoPreampDb(target.bands, s.safetyMarginDb, s.sampleRate)
      : target.manualPreamp;
  },

  getAllPresets: () => {
    const s = get();
    return [...s.customPresets, ...BUILT_IN_PRESETS];
  },

  setMasterEnabled: (enabled) => set({ masterEnabled: enabled }),
  toggleMasterEnabled: () => set((s) => ({ masterEnabled: !s.masterEnabled })),

  setActiveSlot: (slot) =>
    set((s) => {
      const targetSlot = slot === 'A' ? s.slotA : s.slotB;
      return {
        activeSlot: slot,
        selectedBandId: targetSlot.bands[0]?.id ?? null,
        soloBandId: null,
      };
    }),

  copyActiveSlotToOther: () =>
    set((s) => {
      const snap = makeSnapshot(s);
      const past = [...s.past.slice(-(MAX_UNDO_STACK - 1)), snap];
      if (s.activeSlot === 'A') {
        return { slotB: cloneSlot(s.slotA), past, future: [] };
      }
      return { slotA: cloneSlot(s.slotB), past, future: [] };
    }),

  setSelectedDeviceSelector: (selector) => set({ selectedDeviceSelector: selector }),
  setSelectedBandId: (bandId) => set({ selectedBandId: bandId }),
  setSoloBandId: (bandId) => set((s) => ({ soloBandId: s.soloBandId === bandId ? null : bandId })),

  pushUndoSnapshot: () =>
    set((s) => ({
      past: [...s.past.slice(-(MAX_UNDO_STACK - 1)), makeSnapshot(s)],
      future: [],
    })),

  updateBand: (bandId, patch, recordHistory = false) =>
    set((s) => {
      const slotKey = s.activeSlot === 'A' ? 'slotA' : 'slotB';
      const current = s[slotKey];
      const nextBands = current.bands.map((b) => {
        if (b.id !== bandId) return b;
        const nextType: FilterType = patch.type ?? b.type;
        const nextChannel: ChannelTarget = patch.channel ?? b.channel ?? 'all';
        return {
          ...b,
          freq:
            patch.freq !== undefined
              ? Math.round(clamp(patch.freq, MIN_FREQ, MAX_FREQ) * 10) / 10
              : b.freq,
          gain:
            patch.gain !== undefined
              ? Math.round(clamp(patch.gain, MIN_GAIN, MAX_GAIN) * 10) / 10
              : b.gain,
          q: patch.q !== undefined ? Math.round(clamp(patch.q, MIN_Q, MAX_Q) * 100) / 100 : b.q,
          type: nextType,
          enabled: patch.enabled !== undefined ? patch.enabled : b.enabled,
          channel: nextChannel,
        };
      });
      const past = recordHistory
        ? [...s.past.slice(-(MAX_UNDO_STACK - 1)), makeSnapshot(s)]
        : s.past;
      return {
        [slotKey]: {
          ...current,
          bands: nextBands,
          isDirty: true,
        },
        past,
        future: recordHistory ? [] : s.future,
      };
    }),

  addBand: (freq = 1000, gain = 0, type = 'PK', q = 1.41) => {
    const s = get();
    const slotKey = s.activeSlot === 'A' ? 'slotA' : 'slotB';
    const current = s[slotKey];
    if (current.bands.length >= MAX_BANDS) return null;

    const newBand: EqBand = {
      id: generateUniqueId('band'),
      freq: Math.round(clamp(freq, MIN_FREQ, MAX_FREQ) * 10) / 10,
      gain: Math.round(clamp(gain, MIN_GAIN, MAX_GAIN) * 10) / 10,
      q: Math.round(clamp(q, MIN_Q, MAX_Q) * 100) / 100,
      type,
      enabled: true,
      channel: 'all',
    };
    const nextBands = [...current.bands, newBand].sort((a, b) => a.freq - b.freq);
    set({
      [slotKey]: {
        ...current,
        bands: nextBands,
        isDirty: true,
      },
      selectedBandId: newBand.id,
      past: [...s.past.slice(-(MAX_UNDO_STACK - 1)), makeSnapshot(s)],
      future: [],
    });
    return newBand;
  },

  removeBand: (bandId) =>
    set((s) => {
      const slotKey = s.activeSlot === 'A' ? 'slotA' : 'slotB';
      const current = s[slotKey];
      if (current.bands.length <= 1) return s;
      const nextBands = current.bands.filter((b) => b.id !== bandId);
      const nextSelected =
        s.selectedBandId === bandId ? (nextBands[0]?.id ?? null) : s.selectedBandId;
      return {
        [slotKey]: {
          ...current,
          bands: nextBands,
          isDirty: true,
        },
        selectedBandId: nextSelected,
        soloBandId: s.soloBandId === bandId ? null : s.soloBandId,
        past: [...s.past.slice(-(MAX_UNDO_STACK - 1)), makeSnapshot(s)],
        future: [],
      };
    }),

  setAutoPreamp: (enabled) =>
    set((s) => {
      const slotKey = s.activeSlot === 'A' ? 'slotA' : 'slotB';
      const current = s[slotKey];
      return {
        [slotKey]: {
          ...current,
          autoPreamp: enabled,
          manualPreamp: enabled
            ? current.manualPreamp
            : computeAutoPreampDb(current.bands, s.safetyMarginDb, s.sampleRate),
          isDirty: true,
        },
        past: [...s.past.slice(-(MAX_UNDO_STACK - 1)), makeSnapshot(s)],
        future: [],
      };
    }),

  setManualPreamp: (db) =>
    set((s) => {
      const slotKey = s.activeSlot === 'A' ? 'slotA' : 'slotB';
      const current = s[slotKey];
      return {
        [slotKey]: {
          ...current,
          autoPreamp: false,
          manualPreamp: Math.round(clamp(db, PREAMP_MIN_DB, PREAMP_MAX_DB) * 10) / 10,
          isDirty: true,
        },
      };
    }),

  setChannelBalanceDb: (db) =>
    set((s) => {
      const slotKey = s.activeSlot === 'A' ? 'slotA' : 'slotB';
      const current = s[slotKey];
      return {
        [slotKey]: {
          ...current,
          channelBalanceDb: Math.round(clamp(db, -6, 6) * 10) / 10,
          isDirty: true,
        },
      };
    }),

  flattenActiveSlot: () =>
    set((s) => {
      const slotKey = s.activeSlot === 'A' ? 'slotA' : 'slotB';
      const current = s[slotKey];
      return {
        [slotKey]: {
          ...current,
          bands: current.bands.map((b) => ({ ...b, gain: 0, enabled: true })),
          manualPreamp: 0,
          channelBalanceDb: 0,
          isDirty: true,
        },
        soloBandId: null,
        past: [...s.past.slice(-(MAX_UNDO_STACK - 1)), makeSnapshot(s)],
        future: [],
      };
    }),

  revertActiveSlot: () =>
    set((s) => {
      const slotKey = s.activeSlot === 'A' ? 'slotA' : 'slotB';
      const current = s[slotKey];
      const baseId = current.basePresetId;
      if (!baseId) return s;
      const preset = [...s.customPresets, ...BUILT_IN_PRESETS].find((p) => p.id === baseId);
      if (!preset) return s;
      return {
        [slotKey]: {
          presetId: preset.id,
          basePresetId: preset.id,
          isDirty: false,
          bands: cloneBands(preset.bands),
          autoPreamp: preset.autoPreamp ?? true,
          manualPreamp: preset.preamp,
          channelBalanceDb: 0,
        },
        selectedBandId: preset.bands[0]?.id ?? null,
        soloBandId: null,
        past: [...s.past.slice(-(MAX_UNDO_STACK - 1)), makeSnapshot(s)],
        future: [],
      };
    }),

  undo: () => {
    const s = get();
    if (s.past.length === 0) return false;
    const previous = s.past[s.past.length - 1];
    const currentSnap = makeSnapshot(s);
    const targetSlot = previous.activeSlot === 'A' ? previous.slotA : previous.slotB;
    const preservedSelected =
      s.selectedBandId && targetSlot.bands.some((b) => b.id === s.selectedBandId)
        ? s.selectedBandId
        : (targetSlot.bands[0]?.id ?? null);
    set({
      activeSlot: previous.activeSlot,
      slotA: previous.slotA,
      slotB: previous.slotB,
      selectedBandId: preservedSelected,
      past: s.past.slice(0, -1),
      future: [...s.future.slice(-(MAX_UNDO_STACK - 1)), currentSnap],
    });
    return true;
  },

  redo: () => {
    const s = get();
    if (s.future.length === 0) return false;
    const next = s.future[s.future.length - 1];
    const currentSnap = makeSnapshot(s);
    const targetSlot = next.activeSlot === 'A' ? next.slotA : next.slotB;
    const preservedSelected =
      s.selectedBandId && targetSlot.bands.some((b) => b.id === s.selectedBandId)
        ? s.selectedBandId
        : (targetSlot.bands[0]?.id ?? null);
    set({
      activeSlot: next.activeSlot,
      slotA: next.slotA,
      slotB: next.slotB,
      selectedBandId: preservedSelected,
      past: [...s.past.slice(-(MAX_UNDO_STACK - 1)), currentSnap],
      future: s.future.slice(0, -1),
    });
    return true;
  },

  selectPreset: (preset) =>
    set((s) => {
      const slotKey = s.activeSlot === 'A' ? 'slotA' : 'slotB';
      return {
        [slotKey]: {
          presetId: preset.id,
          basePresetId: preset.id,
          isDirty: false,
          bands: cloneBands(preset.bands),
          autoPreamp: preset.autoPreamp ?? true,
          manualPreamp: preset.preamp,
          channelBalanceDb: 0,
        },
        selectedBandId: preset.bands[0]?.id ?? null,
        soloBandId: null,
        past: [...s.past.slice(-(MAX_UNDO_STACK - 1)), makeSnapshot(s)],
        future: [],
      };
    }),

  saveCustomPreset: (name, description, recommendedDevice) => {
    const s = get();
    const slotKey = s.activeSlot === 'A' ? 'slotA' : 'slotB';
    const current = s[slotKey];
    const effectivePreamp = s.getEffectivePreampDb(current);
    const preset: EqPreset = {
      id: generateUniqueId('custom'),
      name: name.trim() || 'Custom Preset',
      subtitle: `${current.bands.length}-Band Custom Profile`,
      category: 'custom',
      description: description.trim() || 'Saved from EQzer parametric workspace.',
      tags: ['Custom'],
      preamp: effectivePreamp,
      autoPreamp: current.autoPreamp,
      recommendedDevice:
        recommendedDevice && recommendedDevice !== 'all' ? recommendedDevice : undefined,
      bands: cloneBands(current.bands),
      isCustom: true,
      createdAt: Date.now(),
    };
    set({
      customPresets: [preset, ...s.customPresets],
      [slotKey]: {
        ...current,
        presetId: preset.id,
        basePresetId: preset.id,
        isDirty: false,
      },
    });
    return preset;
  },

  updateCustomPreset: (presetId) => {
    const s = get();
    const idx = s.customPresets.findIndex((p) => p.id === presetId);
    if (idx === -1) return false;
    const slotKey = s.activeSlot === 'A' ? 'slotA' : 'slotB';
    const current = s[slotKey];
    const effectivePreamp = s.getEffectivePreampDb(current);
    const updated = [...s.customPresets];
    updated[idx] = {
      ...updated[idx],
      bands: cloneBands(current.bands),
      preamp: effectivePreamp,
      autoPreamp: current.autoPreamp,
      subtitle: `${current.bands.length}-Band Custom Profile`,
    };
    set({
      customPresets: updated,
      [slotKey]: { ...current, isDirty: false },
    });
    return true;
  },

  renameCustomPreset: (presetId, newName) =>
    set((s) => ({
      customPresets: s.customPresets.map((p) =>
        p.id === presetId ? { ...p, name: newName.trim() || p.name } : p
      ),
    })),

  duplicatePreset: (preset) => {
    const copy: EqPreset = {
      ...preset,
      id: generateUniqueId('custom'),
      name: `${preset.name} (Copy)`,
      category: 'custom',
      bands: cloneBands(preset.bands),
      isCustom: true,
      createdAt: Date.now(),
    };
    set((s) => ({ customPresets: [copy, ...s.customPresets] }));
    return copy;
  },

  deleteCustomPreset: (presetId) => {
    const s = get();
    const target = s.customPresets.find((p) => p.id === presetId) ?? null;
    if (!target) return null;
    const detachSlot = (slot: EqSlotState): EqSlotState =>
      slot.basePresetId === presetId ? { ...slot, basePresetId: null, isDirty: true } : slot;
    set({
      customPresets: s.customPresets.filter((p) => p.id !== presetId),
      favorites: s.favorites.filter((f) => f !== presetId),
      slotA: detachSlot(s.slotA),
      slotB: detachSlot(s.slotB),
    });
    return target;
  },

  restoreCustomPreset: (preset) =>
    set((s) => ({
      customPresets: s.customPresets.some((p) => p.id === preset.id)
        ? s.customPresets
        : [preset, ...s.customPresets],
    })),

  importCustomPresets: (presets) => {
    if (presets.length === 0) return 0;
    const s = get();
    const existingIds = new Set(s.customPresets.map((p) => p.id));
    const additions = presets.map((p) => {
      const nextId = existingIds.has(p.id) ? generateUniqueId('custom') : p.id;
      existingIds.add(nextId);
      return {
        ...p,
        id: nextId,
        category: 'custom' as const,
        isCustom: true,
        bands: cloneBands(p.bands),
      };
    });
    set({ customPresets: [...additions, ...s.customPresets] });
    return additions.length;
  },

  toggleFavorite: (presetId) =>
    set((s) => ({
      favorites: s.favorites.includes(presetId)
        ? s.favorites.filter((id) => id !== presetId)
        : [...s.favorites, presetId],
    })),

  upsertDeviceProfile: (profile) =>
    set((s) => {
      const exists = s.deviceProfiles.some((d) => d.deviceSelector === profile.deviceSelector);
      return {
        deviceProfiles: exists
          ? s.deviceProfiles.map((d) => (d.deviceSelector === profile.deviceSelector ? profile : d))
          : [...s.deviceProfiles, profile],
      };
    }),

  removeDeviceProfile: (deviceSelector) =>
    set((s) => ({
      deviceProfiles: s.deviceProfiles.filter((d) => d.deviceSelector !== deviceSelector),
    })),

  toggleDeviceProfile: (deviceSelector) =>
    set((s) => ({
      deviceProfiles: s.deviceProfiles.map((d) =>
        d.deviceSelector === deviceSelector ? { ...d, enabled: !d.enabled } : d
      ),
    })),

  setAutoSwitchEnabled: (enabled) => set({ autoSwitchEnabled: enabled }),

  addAutoSwitchRule: (processName, presetId) =>
    set((s) => {
      const raw = processName.trim();
      const base = raw.split(/[\\/]/).pop()?.trim() ?? '';
      if (!base || !presetId.trim()) return s;
      const lower = base.toLowerCase();
      const existing = s.autoSwitchRules.find((r) => r.processName.toLowerCase() === lower);
      if (existing) {
        return {
          autoSwitchRules: s.autoSwitchRules.map((r) =>
            r.id === existing.id ? { ...r, processName: base, presetId, enabled: true } : r
          ),
        };
      }
      return {
        autoSwitchRules: [
          ...s.autoSwitchRules,
          {
            id: generateUniqueId('rule'),
            processName: base,
            presetId,
            enabled: true,
          },
        ],
      };
    }),

  removeAutoSwitchRule: (ruleId) =>
    set((s) => ({
      autoSwitchRules: s.autoSwitchRules.filter((r) => r.id !== ruleId),
    })),

  toggleAutoSwitchRule: (ruleId) =>
    set((s) => ({
      autoSwitchRules: s.autoSwitchRules.map((r) =>
        r.id === ruleId ? { ...r, enabled: !r.enabled } : r
      ),
    })),

  setTheme: (theme) => set({ theme }),
  setGraphScaleDb: (graphScaleDb) => set({ graphScaleDb }),
  setSampleRate: (sampleRate) => set({ sampleRate }),
  setSafetyMarginDb: (margin) => set({ safetyMarginDb: clamp(margin, 0.2, 3.0) }),
  setLoudnessMatch: (loudnessMatch) => set({ loudnessMatch }),
  setCloseToTray: (closeToTray) => set({ closeToTray }),
  setAutostart: (autostart) => set({ autostart }),
  dismissStorageError: () => set({ storageError: null }),
}));

// Debounced persistence (350ms) with flush on beforeunload / visibilitychange
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingFlush = false;

function flushPersistenceNow() {
  if (!pendingFlush) return;
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  pendingFlush = false;
  const result = saveStateNow(extractPersistedState(useEqStore.getState()));
  if (!result.ok) {
    useEqStore.setState({ storageError: result.error ?? 'Failed to persist settings.' });
  }
}

useEqStore.subscribe((state, prev) => {
  if (
    state.masterEnabled === prev.masterEnabled &&
    state.activeSlot === prev.activeSlot &&
    state.selectedDeviceSelector === prev.selectedDeviceSelector &&
    state.slotA === prev.slotA &&
    state.slotB === prev.slotB &&
    state.customPresets === prev.customPresets &&
    state.favorites === prev.favorites &&
    state.deviceProfiles === prev.deviceProfiles &&
    state.autoSwitchEnabled === prev.autoSwitchEnabled &&
    state.autoSwitchRules === prev.autoSwitchRules &&
    state.theme === prev.theme &&
    state.graphScaleDb === prev.graphScaleDb &&
    state.sampleRate === prev.sampleRate &&
    state.safetyMarginDb === prev.safetyMarginDb &&
    state.loudnessMatch === prev.loudnessMatch &&
    state.closeToTray === prev.closeToTray &&
    state.autostart === prev.autostart
  ) {
    return;
  }
  pendingFlush = true;
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushPersistenceNow, 350);
});

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushPersistenceNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPersistenceNow();
  });
}
