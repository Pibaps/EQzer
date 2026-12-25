import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Headphones,
  Music,
  Play,
  Power,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  ApoStatus,
  EqBand,
  EqPreset,
  PREAMP_MAX_DB,
  PREAMP_MIN_DB,
  makeBandsFromGains,
} from './types/eq';
import { BUILT_IN_PRESETS, DEFAULT_PRESET_ID } from './data/presets';
import { clamp, computeAutoPreampDb, formatDb } from './audio/dsp';
import { generateApoConfig, parseApoConfig } from './audio/apoConfig';
import { AuditionEngine } from './audio/auditionEngine';
import { applyApoConfig, getApoStatus, installApoInclude } from './bridge/tauriBridge';
import { EqGraph } from './components/EqGraph';
import { BandSliders } from './components/BandSliders';
import { PresetLibrary } from './components/PresetLibrary';
import { SetupModal } from './components/SetupModal';

export const STORAGE_KEY = 'eqzer.state.v1';

export interface PersistedState {
  masterEnabled: boolean;
  autoPreamp: boolean;
  manualPreamp: number;
  activeSlot: 'A' | 'B';
  presetIdA: string;
  presetIdB: string;
  activePresetId?: string; // legacy v1 field
  selectedDeviceSelector: string;
  customPresets: EqPreset[];
  favorites: string[];
  bands: EqBand[];
  bandsB?: EqBand[];
}

function normalizeDeviceSelector(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'all') return 'all';
  return trimmed;
}

export function sanitizeBand(b: unknown, idx: number): EqBand | null {
  if (!b || typeof b !== 'object') return null;
  const band = b as Record<string, unknown>;
  if (
    typeof band.id !== 'string' ||
    typeof band.freq !== 'number' ||
    !Number.isFinite(band.freq) ||
    typeof band.gain !== 'number' ||
    !Number.isFinite(band.gain) ||
    typeof band.q !== 'number' ||
    !Number.isFinite(band.q) ||
    (band.type !== 'PK' && band.type !== 'LS' && band.type !== 'HS') ||
    typeof band.enabled !== 'boolean'
  ) {
    return null;
  }
  const cleanId = band.id.trim();
  return {
    id: cleanId || `band-${idx}`,
    freq: clamp(band.freq, 20, 20000),
    gain: clamp(band.gain, -15, 15),
    q: clamp(band.q, 0.1, 18),
    type: band.type,
    enabled: band.enabled,
  };
}

function sanitizeBandArray(raw: unknown): EqBand[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: EqBand[] = [];
  raw.forEach((b, i) => {
    const clean = sanitizeBand(b, i);
    if (!clean) return;
    let id = clean.id;
    if (seen.has(id)) {
      id = `${id}-${i}`;
    }
    seen.add(id);
    out.push({ ...clean, id });
  });
  return out;
}

export function sanitizePreset(p: unknown): EqPreset | null {
  if (!p || typeof p !== 'object') return null;
  const obj = p as Record<string, unknown>;
  if (typeof obj.id !== 'string' || typeof obj.name !== 'string' || !Array.isArray(obj.bands)) {
    return null;
  }
  const cleanId = obj.id.trim();
  const cleanName = obj.name.trim();
  if (!cleanId || !cleanName) return null;

  const cleanBands = sanitizeBandArray(obj.bands);
  if (cleanBands.length === 0) return null;

  return {
    id: cleanId,
    name: cleanName,
    subtitle: typeof obj.subtitle === 'string' ? obj.subtitle : 'Custom User Profile',
    category: 'custom',
    description:
      typeof obj.description === 'string' ? obj.description : 'Saved from EQzer custom curve.',
    tags: Array.isArray(obj.tags)
      ? obj.tags.filter((t): t is string => typeof t === 'string')
      : ['Custom'],
    preamp:
      typeof obj.preamp === 'number' && Number.isFinite(obj.preamp)
        ? clamp(obj.preamp, PREAMP_MIN_DB, PREAMP_MAX_DB)
        : 0,
    autoPreamp: typeof obj.autoPreamp === 'boolean' ? obj.autoPreamp : true,
    recommendedDevice:
      typeof obj.recommendedDevice === 'string'
        ? normalizeDeviceSelector(obj.recommendedDevice)
        : 'all',
    bands: cleanBands,
    isCustom: true,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : Date.now(),
  };
}

export function loadState(): Partial<PersistedState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};

    const result: Partial<PersistedState> = {};
    if (typeof parsed.masterEnabled === 'boolean') result.masterEnabled = parsed.masterEnabled;
    if (typeof parsed.autoPreamp === 'boolean') result.autoPreamp = parsed.autoPreamp;
    if (typeof parsed.manualPreamp === 'number' && Number.isFinite(parsed.manualPreamp)) {
      result.manualPreamp = clamp(parsed.manualPreamp, PREAMP_MIN_DB, PREAMP_MAX_DB);
    }
    if (parsed.activeSlot === 'A' || parsed.activeSlot === 'B') {
      result.activeSlot = parsed.activeSlot;
    }
    if (typeof parsed.presetIdA === 'string' && parsed.presetIdA.trim()) {
      result.presetIdA = parsed.presetIdA.trim();
    } else if (typeof parsed.activePresetId === 'string' && parsed.activePresetId.trim()) {
      result.presetIdA = parsed.activePresetId.trim();
    }
    if (typeof parsed.presetIdB === 'string' && parsed.presetIdB.trim()) {
      result.presetIdB = parsed.presetIdB.trim();
    }
    if (typeof parsed.selectedDeviceSelector === 'string' && parsed.selectedDeviceSelector.trim()) {
      result.selectedDeviceSelector = normalizeDeviceSelector(parsed.selectedDeviceSelector);
    }
    if (Array.isArray(parsed.favorites)) {
      result.favorites = parsed.favorites.filter((f): f is string => typeof f === 'string');
    }
    if (Array.isArray(parsed.customPresets)) {
      result.customPresets = parsed.customPresets
        .map(sanitizePreset)
        .filter((p): p is EqPreset => p !== null);
    }
    const cleanA = sanitizeBandArray(parsed.bands);
    if (cleanA.length > 0) result.bands = cleanA;

    const cleanB = sanitizeBandArray(parsed.bandsB);
    if (cleanB.length > 0) result.bandsB = cleanB;

    return result;
  } catch {
    return {};
  }
}

// Extreme telephone/band-pass curve used by "Test If EQ Works" so the user hears
// an immediate, unmistakable difference if Equalizer APO is active on their device.
const AUDIBLE_TEST_BANDS: EqBand[] = makeBandsFromGains([
  -15, -15, -12, -4, 4, 8, 4, -8, -15, -15,
]);

export default function App() {
  const initialPreset =
    BUILT_IN_PRESETS.find((p) => p.id === DEFAULT_PRESET_ID) ?? BUILT_IN_PRESETS[0];

  const [saved] = useState<Partial<PersistedState>>(() => loadState());

  const [masterEnabled, setMasterEnabled] = useState<boolean>(saved.masterEnabled ?? true);
  const [autoPreamp, setAutoPreamp] = useState<boolean>(saved.autoPreamp ?? true);
  const [manualPreamp, setManualPreamp] = useState<number>(saved.manualPreamp ?? 0);
  const [selectedDeviceSelector, setSelectedDeviceSelector] = useState<string>(
    saved.selectedDeviceSelector ?? 'all'
  );
  const [customPresets, setCustomPresets] = useState<EqPreset[]>(saved.customPresets ?? []);
  const [favorites, setFavorites] = useState<string[]>(
    saved.favorites ?? ['h9ii-harman-xm6-fix', 'h9ii-fps-valorant', 'h9ii-music-hifi']
  );

  // A/B instant comparison slots with independent preset IDs & curves
  const [activeSlot, setActiveSlot] = useState<'A' | 'B'>(saved.activeSlot ?? 'A');
  const [presetIdA, setPresetIdA] = useState<string>(saved.presetIdA ?? initialPreset.id);
  const [presetIdB, setPresetIdB] = useState<string>(saved.presetIdB ?? 'music-flat-reference');
  const [bandsA, setBandsA] = useState<EqBand[]>(
    saved.bands && saved.bands.length > 0 ? saved.bands : initialPreset.bands
  );
  const [bandsB, setBandsB] = useState<EqBand[]>(() =>
    saved.bandsB && saved.bandsB.length > 0
      ? saved.bandsB
      : makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  );

  const [selectedBandId, setSelectedBandId] = useState<string | null>(null);
  const [apoStatus, setApoStatus] = useState<ApoStatus | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncToast, setSyncToast] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveSubtitle, setSaveSubtitle] = useState('');
  const [eqTestActive, setEqTestActive] = useState(false);

  // Live audio audition state & concurrency refs
  const auditionRef = useRef<AuditionEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const refreshInFlightRef = useRef<boolean>(false);
  const refreshQueuedRef = useRef<{ queued: boolean; autoConnect: boolean }>({
    queued: false,
    autoConnect: false,
  });
  const syncSeqRef = useRef<number>(0);
  const auditionSeqRef = useRef<number>(0);

  const [auditionMode, setAuditionMode] = useState<'off' | 'pink' | 'chord' | 'file'>('off');
  const [auditionVol, setAuditionVol] = useState<number>(0.25);

  const allPresets = useMemo(
    () => [...BUILT_IN_PRESETS, ...customPresets],
    [customPresets]
  );

  const activePresetId = activeSlot === 'A' ? presetIdA : presetIdB;
  const setActivePresetId = useCallback(
    (id: string) => {
      if (activeSlot === 'A') setPresetIdA(id);
      else setPresetIdB(id);
    },
    [activeSlot]
  );

  const activePreset = useMemo(
    () => allPresets.find((p) => p.id === activePresetId),
    [allPresets, activePresetId]
  );

  const currentBands = activeSlot === 'A' ? bandsA : bandsB;
  const setCurrentBands = useCallback(
    (updater: (prev: EqBand[]) => EqBand[]) => {
      if (activeSlot === 'A') setBandsA(updater);
      else setBandsB(updater);
    },
    [activeSlot]
  );

  const effectiveBands = eqTestActive ? AUDIBLE_TEST_BANDS : currentBands;
  const effectiveEnabled = eqTestActive ? true : masterEnabled;

  const effectivePreampDb = useMemo(
    () => (autoPreamp ? computeAutoPreampDb(effectiveBands) : manualPreamp),
    [autoPreamp, effectiveBands, manualPreamp]
  );

  const apoConfigText = useMemo(
    () =>
      generateApoConfig({
        enabled: effectiveEnabled,
        preampDb: manualPreamp,
        autoPreamp,
        deviceSelector: selectedDeviceSelector,
        presetName: eqTestActive ? 'EQzer Audible Verification Test' : (activePreset?.name ?? 'Custom'),
        bands: effectiveBands,
      }),
    [
      effectiveEnabled,
      manualPreamp,
      autoPreamp,
      selectedDeviceSelector,
      eqTestActive,
      activePreset?.name,
      effectiveBands,
    ]
  );

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setSyncToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setSyncToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  const latestSyncRef = useRef({
    apoConfigText,
    effectiveEnabled,
    presetName: activePreset?.name ?? 'Custom',
  });
  latestSyncRef.current = {
    apoConfigText,
    effectiveEnabled,
    presetName: eqTestActive ? 'EQzer Audible Verification Test' : (activePreset?.name ?? 'Custom'),
  };

  // Load APO status, optionally auto-connect once on startup, and queue follow-up refreshes
  const refreshApoStatus = useCallback((autoConnect = false) => {
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = {
        queued: true,
        autoConnect: refreshQueuedRef.current.autoConnect || autoConnect,
      };
      return;
    }
    refreshInFlightRef.current = true;

    void (async () => {
      try {
        let status = await getApoStatus();
        if (autoConnect && status.installed && !status.hooked && status.configWritable) {
          const hookRes = await installApoInclude();
          if (hookRes.ok) {
            status = await getApoStatus();
          } else {
            setSyncError(hookRes.message);
          }
        }
        setApoStatus(status);
        if (status.installed && status.hooked) {
          const seq = ++syncSeqRef.current;
          const latest = latestSyncRef.current;
          const syncRes = await applyApoConfig(
            latest.apoConfigText,
            latest.effectiveEnabled,
            latest.presetName
          );
          if (seq === syncSeqRef.current) {
            setSyncError(syncRes.ok ? null : syncRes.message);
          }
        } else {
          // Not installed or intentionally unhooked — clear any stale write error
          setSyncError(null);
        }
      } catch (err) {
        setSyncError(String(err));
      } finally {
        refreshInFlightRef.current = false;
        if (refreshQueuedRef.current.queued) {
          const nextAuto = refreshQueuedRef.current.autoConnect;
          refreshQueuedRef.current = { queued: false, autoConnect: false };
          refreshApoStatus(nextAuto);
        }
      }
    })();
  }, []);

  useEffect(() => {
    refreshApoStatus(true);
    const onFocus = () => refreshApoStatus(false);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      auditionRef.current?.dispose();
      auditionRef.current = null;
    };
  }, [refreshApoStatus]);

  // Close Save Preset modal on Escape
  useEffect(() => {
    if (!saveModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSaveModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saveModalOpen]);

  // Persist state locally (including Slot B and per-slot preset IDs)
  useEffect(() => {
    const payload: PersistedState = {
      masterEnabled,
      autoPreamp,
      manualPreamp,
      activeSlot,
      presetIdA,
      presetIdB,
      selectedDeviceSelector,
      customPresets,
      favorites,
      bands: bandsA,
      bandsB,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    masterEnabled,
    autoPreamp,
    manualPreamp,
    activeSlot,
    presetIdA,
    presetIdB,
    selectedDeviceSelector,
    customPresets,
    favorites,
    bandsA,
    bandsB,
  ]);

  // Debounced, latest-wins sync to Equalizer APO (only when preview or installed & hooked!)
  const canSyncApo =
    apoStatus?.platform === 'web-preview' ||
    Boolean(apoStatus?.installed && apoStatus?.hooked);

  useEffect(() => {
    if (!canSyncApo) return;
    const seq = ++syncSeqRef.current;
    const presetLabel = eqTestActive
      ? 'EQzer Audible Verification Test'
      : (activePreset?.name ?? 'Custom');

    const timer = window.setTimeout(() => {
      void applyApoConfig(apoConfigText, effectiveEnabled, presetLabel)
        .then((res) => {
          if (seq !== syncSeqRef.current) return;
          setSyncError(res.ok ? null : res.message);
        })
        .catch((err) => {
          if (seq !== syncSeqRef.current) return;
          setSyncError(String(err));
        });
    }, 45);

    return () => {
      window.clearTimeout(timer);
    };
  }, [canSyncApo, apoConfigText, effectiveEnabled, eqTestActive, activePreset?.name]);

  // Sync live audition audio engine
  useEffect(() => {
    auditionRef.current?.update(effectiveBands, effectiveEnabled, manualPreamp, autoPreamp);
  }, [effectiveBands, effectiveEnabled, manualPreamp, autoPreamp]);

  const handleSelectPreset = (preset: EqPreset) => {
    setEqTestActive(false);
    setActivePresetId(preset.id);
    setCurrentBands(() => preset.bands.map((b) => ({ ...b })));
    if (typeof preset.autoPreamp === 'boolean') {
      setAutoPreamp(preset.autoPreamp);
    }
    if (typeof preset.preamp === 'number' && Number.isFinite(preset.preamp)) {
      setManualPreamp(clamp(preset.preamp, PREAMP_MIN_DB, PREAMP_MAX_DB));
    }
    showToast(`Applied "${preset.name}"`);
  };

  const handleChangeGain = (id: string, gain: number) => {
    if (eqTestActive) {
      setEqTestActive(false);
      showToast('Exited Audible EQ Test — adjust your curve now');
      return;
    }
    setActivePresetId('custom-live');
    setCurrentBands((prev) => prev.map((b) => (b.id === id ? { ...b, gain } : b)));
  };

  const handleToggleBand = (id: string) => {
    if (eqTestActive) {
      setEqTestActive(false);
      showToast('Exited Audible EQ Test');
      return;
    }
    setActivePresetId('custom-live');
    setCurrentBands((prev) =>
      prev.map((b) => (b.id === id ? { ...b, enabled: !b.enabled } : b))
    );
  };

  const handleResetFlat = () => {
    setEqTestActive(false);
    setActivePresetId('music-flat-reference');
    setCurrentBands(() => makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
    setManualPreamp(0);
    showToast('Reset to Flat (0.0 dB)');
  };

  const handleToggleFavorite = (id: string) => {
    setFavorites((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSaveCustomPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const name = saveName.trim();
    if (!name) return;
    // Always compute saved preamp from user's real curve (never AUDIBLE_TEST_BANDS)
    const userPreamp = autoPreamp ? computeAutoPreampDb(currentBands) : manualPreamp;
    const newPreset: EqPreset = {
      id: `custom-${Date.now()}`,
      name,
      subtitle: saveSubtitle.trim() || 'Custom User Profile',
      category: 'custom',
      description: 'Saved from EQzer custom curve.',
      tags: ['Custom'],
      preamp: userPreamp,
      autoPreamp,
      recommendedDevice: selectedDeviceSelector,
      bands: currentBands.map((b) => ({ ...b })),
      isCustom: true,
      createdAt: Date.now(),
    };
    setCustomPresets((prev) => [newPreset, ...prev]);
    setActivePresetId(newPreset.id);
    setSaveName('');
    setSaveSubtitle('');
    setSaveModalOpen(false);
    showToast(`Saved "${name}"`);
  };

  const handleDeleteCustom = (id: string) => {
    setCustomPresets((prev) => prev.filter((p) => p.id !== id));
    setFavorites((prev) => prev.filter((f) => f !== id));
    if (presetIdA === id) setPresetIdA('custom-live');
    if (presetIdB === id) setPresetIdB('custom-live');
    showToast('Deleted custom preset');
  };

  const handleImportApoText = (rawText: string): boolean => {
    const parsed = parseApoConfig(rawText);
    if (parsed.bands.length === 0) {
      return false;
    }
    setEqTestActive(false);
    setCurrentBands(() => parsed.bands);
    if (parsed.hasPreamp) {
      setManualPreamp(parsed.preampDb);
      setAutoPreamp(false);
    } else {
      setAutoPreamp(true);
    }
    if (parsed.deviceSelector) {
      setSelectedDeviceSelector(normalizeDeviceSelector(parsed.deviceSelector));
    }
    setActivePresetId('custom-live');
    showToast(`Imported ${parsed.bands.length} filter bands`);
    return true;
  };

  const ensureAudition = () => {
    if (!auditionRef.current) {
      auditionRef.current = new AuditionEngine();
      auditionRef.current.setVolume(auditionVol);
    }
    return auditionRef.current;
  };

  const toggleAudition = (mode: 'pink' | 'chord') => {
    auditionSeqRef.current += 1;
    try {
      const engine = ensureAudition();
      if (auditionMode === mode) {
        engine.stop();
        setAuditionMode('off');
      } else {
        if (mode === 'pink') {
          engine.startPinkNoise(effectiveBands, effectiveEnabled, manualPreamp, autoPreamp);
        } else {
          engine.startWarmChord(effectiveBands, effectiveEnabled, manualPreamp, autoPreamp);
        }
        setAuditionMode(mode);
      }
    } catch {
      setAuditionMode('off');
      showToast('Web Audio playback is unavailable in this environment');
    }
  };

  const handleFileAudition = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const seq = ++auditionSeqRef.current;
    try {
      const engine = ensureAudition();
      const started = await engine.startFile(
        file,
        effectiveBands,
        effectiveEnabled,
        manualPreamp,
        autoPreamp
      );
      if (seq !== auditionSeqRef.current) return;
      if (started) {
        setAuditionMode('file');
        showToast(`Previewing ${file.name}`);
      } else {
        setAuditionMode('off');
        showToast(`Could not play ${file.name}`);
      }
    } catch {
      if (seq !== auditionSeqRef.current) return;
      setAuditionMode('off');
      showToast(`Could not play ${file.name}`);
    }
  };

  const stopAudition = () => {
    auditionSeqRef.current += 1;
    auditionRef.current?.stop();
    setAuditionMode('off');
  };

  const handleCopySlot = () => {
    setEqTestActive(false);
    if (activeSlot === 'A') {
      setBandsB(bandsA.map((b) => ({ ...b })));
      setPresetIdB(presetIdA);
      showToast('Copied Slot A → B');
    } else {
      setBandsA(bandsB.map((b) => ({ ...b })));
      setPresetIdA(presetIdB);
      showToast('Copied Slot B → A');
    }
  };

  const handleToggleMaster = () => {
    const next = !effectiveEnabled;
    setEqTestActive(false);
    setMasterEnabled(next);
    showToast(next ? 'EQzer ON — Active' : 'EQzer OFF — Clean Bypass');
  };

  // Real detected Windows APO selectors + 'all' (normalized case-insensitively)
  const deviceOptions = useMemo(() => {
    const detected = (apoStatus?.detectedDevices ?? []).map(normalizeDeviceSelector);
    return Array.from(
      new Set(['all', ...detected, normalizeDeviceSelector(selectedDeviceSelector)].filter(Boolean))
    );
  }, [apoStatus?.detectedDevices, selectedDeviceSelector]);

  // Warn if user has a stale/mismatched device selector that matches zero active Windows devices
  const deviceMismatch = useMemo(() => {
    if (selectedDeviceSelector.toLowerCase() === 'all') return false;
    const devices = apoStatus?.devices ?? [];
    if (devices.length === 0) return false;
    const needle = selectedDeviceSelector.toLowerCase();
    return !devices.some(
      (d) =>
        (d.apoSelector && d.apoSelector.toLowerCase().includes(needle)) ||
        d.name.toLowerCase().includes(needle) ||
        d.connectionName.toLowerCase().includes(needle)
    );
  }, [selectedDeviceSelector, apoStatus?.devices]);

  const apoWarningsCount =
    (apoStatus?.warnings?.length ?? 0) + (syncError ? 1 : 0) + (deviceMismatch ? 1 : 0);
  const apoHealthy = Boolean(
    apoStatus?.installed &&
      apoStatus?.hooked &&
      apoStatus?.configWritable &&
      apoWarningsCount === 0
  );

  return (
    <div className="min-h-screen bg-[#eae6dc] text-[#181c19]">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-3 p-3 sm:p-4 lg:h-screen lg:overflow-hidden">
        {/* TOP INSTRUMENT CONSOLE HEADER */}
        <header className="panel-plate flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5">
          {/* Brand & Model Plate */}
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                effectiveEnabled
                  ? 'border-[#1f5c47] bg-[#1f5c47] text-[#f4f1ea]'
                  : 'border-[#181c19]/20 bg-[#e1dcd0] text-[#4e5650]'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight text-[#181c19] sm:text-base">
                  EQzer
                </h1>
                <span className="rounded border border-[#181c19]/15 bg-[#eae6dc] px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-[#4e5650]">
                  TYPE {effectiveBands.length}-B · WIN11
                </span>
              </div>
              <p className="hidden text-[11px] text-[#4e5650] sm:block">
                Zero-hijack parametric equalizer · Direct APO bus
              </p>
            </div>
          </div>

          {/* Center Controls: Output Target, A/B Bus, Flat Reset */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Target Device */}
            <div
              className={`panel-well flex items-center gap-2 rounded-lg px-2.5 py-1.5 ${
                deviceMismatch ? 'border-[#c94624] bg-[#c94624]/10' : ''
              }`}
            >
              <Headphones
                className={`h-3.5 w-3.5 shrink-0 ${
                  deviceMismatch ? 'text-[#c94624]' : 'text-[#1f5c47]'
                }`}
              />
              <span className="engraved-label hidden sm:inline">TARGET</span>
              <select
                value={selectedDeviceSelector}
                onChange={(e) => {
                  const normalized = normalizeDeviceSelector(e.target.value);
                  setSelectedDeviceSelector(normalized);
                  showToast(
                    normalized === 'all'
                      ? 'Targeting All Output Devices'
                      : `Targeting "${normalized}"`
                  );
                }}
                aria-label="Target audio device selector"
                className="max-w-[155px] truncate bg-transparent font-mono-num text-xs font-medium text-[#181c19] outline-none sm:max-w-[200px]"
              >
                {deviceOptions.map((dev) => (
                  <option key={dev} value={dev} className="bg-[#f4f1ea] text-[#181c19]">
                    {dev === 'all' ? 'All Output Devices' : dev}
                  </option>
                ))}
              </select>
            </div>

            {/* A/B Instant Switch */}
            <div className="panel-well flex items-center rounded-lg p-0.5">
              {(['A', 'B'] as const).map((slot) => (
                <button
                  key={slot}
                  type="button"
                  aria-pressed={activeSlot === slot}
                  onClick={() => {
                    setEqTestActive(false);
                    setActiveSlot(slot);
                  }}
                  className={`rounded-md px-2.5 py-1 font-mono-num text-xs font-semibold transition ${
                    activeSlot === slot
                      ? 'bg-[#181c19] text-[#f4f1ea]'
                      : 'text-[#4e5650] hover:text-[#181c19]'
                  }`}
                >
                  {slot}
                </button>
              ))}
              <button
                type="button"
                onClick={handleCopySlot}
                title="Copy current slot to the other slot"
                aria-label="Copy current slot to the other slot"
                className="ml-0.5 rounded-md px-2 py-1 text-[#4e5650] transition hover:bg-[#181c19]/10 hover:text-[#181c19]"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Flat Reset */}
            <button
              type="button"
              onClick={handleResetFlat}
              title="Reset all bands to 0.0 dB"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#181c19]/18 bg-[#f4f1ea] px-2.5 py-1.5 text-xs font-medium text-[#181c19] transition hover:border-[#181c19]/40 hover:bg-[#eae6dc]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Flat
            </button>
          </div>

          {/* Right: Diagnostics/Setup Badge + Tactile Hardware Power Switch */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSetupOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                apoWarningsCount > 0
                  ? 'border-[#c94624]/45 bg-[#c94624]/12 text-[#9c3216] hover:bg-[#c94624]/20'
                  : apoHealthy
                    ? 'border-[#1f5c47]/40 bg-[#1f5c47]/12 text-[#164535] hover:bg-[#1f5c47]/20'
                    : 'border-[#181c19]/20 bg-[#eae6dc] text-[#181c19] hover:bg-[#e1dcd0]'
              }`}
            >
              {apoWarningsCount > 0 ? (
                <AlertTriangle className="h-3.5 w-3.5 text-[#c94624]" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-[#1f5c47]" />
              )}
              {apoWarningsCount > 0
                ? `Fix Setup (${apoWarningsCount})`
                : apoHealthy
                  ? 'APO Active'
                  : 'Setup / Diagnostics'}
            </button>

            <button
              type="button"
              aria-pressed={effectiveEnabled}
              onClick={handleToggleMaster}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-1.5 font-mono-num text-xs font-bold tracking-wider uppercase transition ${
                effectiveEnabled
                  ? 'border-[#181c19] bg-[#181c19] text-[#f4f1ea] hover:bg-[#2a312d]'
                  : 'border-[#181c19]/25 bg-[#e1dcd0] text-[#4e5650] hover:bg-[#d8d2c3]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  effectiveEnabled ? 'bg-[#6be5a6]' : 'bg-[#c94624]'
                }`}
              />
              <Power className="h-3.5 w-3.5" />
              {effectiveEnabled ? 'EQ ON' : 'BYPASS'}
            </button>
          </div>
        </header>

        {/* Actionable Warning Strip if Device Mismatch, Sync Error, or EQ Test */}
        {(deviceMismatch || syncError || eqTestActive) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#c94624]/40 bg-[#c94624]/10 px-3.5 py-2 text-xs text-[#8f2d14]">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#c94624]" />
              <span className="truncate font-medium">
                {eqTestActive
                  ? 'Audible EQ Verification Test is active (-15 dB telephone filter). Can you hear the difference?'
                  : deviceMismatch
                    ? `Target "${selectedDeviceSelector}" does not match any active Windows playback device — switch to "All Output Devices".`
                    : syncError}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {eqTestActive && (
                <button
                  type="button"
                  onClick={() => setEqTestActive(false)}
                  className="rounded bg-[#c94624] px-2.5 py-1 text-[11px] font-semibold text-[#f4f1ea] hover:bg-[#a8381b]"
                >
                  Stop Test
                </button>
              )}
              {deviceMismatch && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDeviceSelector('all');
                    showToast('Switched to All Output Devices');
                  }}
                  className="rounded bg-[#c94624] px-2.5 py-1 text-[11px] font-semibold text-[#f4f1ea] hover:bg-[#a8381b]"
                >
                  Switch to All Devices
                </button>
              )}
              {syncError && !eqTestActive && (
                <button
                  type="button"
                  onClick={() => setSetupOpen(true)}
                  className="rounded bg-[#181c19] px-2.5 py-1 text-[11px] font-semibold text-[#f4f1ea] hover:bg-[#1f5c47]"
                >
                  Open Diagnostics
                </button>
              )}
            </div>
          </div>
        )}

        {/* MAIN CONTENT GRID */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_310px] xl:grid-cols-[minmax(0,1fr)_340px]">
          {/* Left Instrument Stage */}
          <main className="flex min-h-0 min-w-0 flex-col gap-3 lg:overflow-y-auto lg:pr-0.5">
            {/* Active Preset Strip — wraps cleanly on 390px mobile so title never collapses */}
            <div className="panel-plate flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="shrink-0 whitespace-nowrap rounded border border-[#181c19]/15 bg-[#eae6dc] px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-[#181c19]">
                    SLOT {activeSlot}
                  </span>
                  <span className="min-w-0 truncate text-sm font-bold text-[#181c19]">
                    {eqTestActive
                      ? 'Audible Verification Test'
                      : (activePreset?.name ?? 'Custom Tuning')}
                  </span>
                  {!eqTestActive && activePreset?.category === 'inzone-h9-ii' && (
                    <span className="shrink-0 whitespace-nowrap rounded bg-[#1f5c47]/15 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-[#1f5c47]">
                      SONY INZONE H9 II
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-xs text-[#4e5650]">
                  {eqTestActive
                    ? 'Temporary extreme curve to confirm Equalizer APO is processing your Windows audio.'
                    : (activePreset?.description ?? 'Custom user adjustment active.')}
                </p>
              </div>

              {syncToast && (
                <div
                  role="status"
                  aria-live="polite"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#1f5c47]/35 bg-[#1f5c47]/12 px-2.5 py-1 font-mono-num text-[11px] font-medium text-[#164535]"
                >
                  <Check className="h-3.5 w-3.5 text-[#1f5c47]" />
                  {syncToast}
                </div>
              )}
            </div>

            {/* Recessed Optical Frequency Response Screen */}
            <EqGraph
              bands={effectiveBands}
              enabled={effectiveEnabled}
              preampDb={effectivePreampDb}
              selectedBandId={selectedBandId}
              onSelectBand={setSelectedBandId}
              onChangeBandGain={handleChangeGain}
            />

            {/* Calibrated Band Fader Bank */}
            <BandSliders
              bands={effectiveBands}
              enabled={effectiveEnabled}
              selectedBandId={selectedBandId}
              onSelectBand={setSelectedBandId}
              onChangeGain={handleChangeGain}
              onToggleBand={handleToggleBand}
            />

            {/* Bottom Utility Bar: Headroom + Built-in Signal Generator */}
            <div className="panel-plate mt-auto flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2.5">
              {/* Preamp & Anti-clipping */}
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#181c19]">
                  <input
                    type="checkbox"
                    checked={autoPreamp}
                    onChange={(e) => setAutoPreamp(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1f5c47]"
                  />
                  Auto-Headroom
                </label>

                <div className="flex items-center gap-2">
                  <span className="engraved-label">PREAMP</span>
                  <input
                    type="range"
                    aria-label="Manual preamp gain"
                    min={PREAMP_MIN_DB}
                    max={PREAMP_MAX_DB}
                    step={0.5}
                    disabled={autoPreamp}
                    value={clamp(effectivePreampDb, PREAMP_MIN_DB, PREAMP_MAX_DB)}
                    onChange={(e) => setManualPreamp(parseFloat(e.target.value))}
                    className="eq-range w-24 disabled:opacity-40"
                  />
                  <span className="w-16 font-mono-num text-xs font-semibold text-[#1f5c47]">
                    {formatDb(effectivePreampDb)}
                  </span>
                </div>
              </div>

              {/* Built-in Signal Generator / Audition */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="engraved-label mr-1">SIGNAL GEN</span>
                <button
                  type="button"
                  aria-pressed={auditionMode === 'chord'}
                  onClick={() => toggleAudition('chord')}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    auditionMode === 'chord'
                      ? 'border-[#1f5c47] bg-[#1f5c47] text-[#f4f1ea]'
                      : 'border-[#181c19]/15 bg-[#eae6dc] text-[#181c19] hover:border-[#181c19]/35'
                  }`}
                >
                  {auditionMode === 'chord' ? (
                    <Square className="h-3 w-3 fill-current" />
                  ) : (
                    <Play className="h-3 w-3 fill-current" />
                  )}
                  Warm Synth
                </button>
                <button
                  type="button"
                  aria-pressed={auditionMode === 'pink'}
                  onClick={() => toggleAudition('pink')}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    auditionMode === 'pink'
                      ? 'border-[#1f5c47] bg-[#1f5c47] text-[#f4f1ea]'
                      : 'border-[#181c19]/15 bg-[#eae6dc] text-[#181c19] hover:border-[#181c19]/35'
                  }`}
                >
                  {auditionMode === 'pink' ? (
                    <Square className="h-3 w-3 fill-current" />
                  ) : (
                    <Music className="h-3 w-3" />
                  )}
                  Pink Noise
                </button>
                <button
                  type="button"
                  aria-pressed={auditionMode === 'file'}
                  onClick={() => fileInputRef.current?.click()}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    auditionMode === 'file'
                      ? 'border-[#1f5c47] bg-[#1f5c47] text-[#f4f1ea]'
                      : 'border-[#181c19]/15 bg-[#eae6dc] text-[#181c19] hover:border-[#181c19]/35'
                  }`}
                >
                  <Upload className="h-3 w-3" />
                  Audio File
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={(e) => void handleFileAudition(e)}
                  className="hidden"
                />
                {auditionMode !== 'off' && (
                  <>
                    <Volume2 className="ml-1 h-3.5 w-3.5 text-[#4e5650]" />
                    <input
                      type="range"
                      aria-label="Preview volume"
                      min={0}
                      max={1}
                      step={0.02}
                      value={auditionVol}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        setAuditionVol(v);
                        auditionRef.current?.setVolume(v);
                      }}
                      className="eq-range w-16"
                    />
                    <button
                      type="button"
                      onClick={stopAudition}
                      className="rounded-md border border-[#c94624]/35 bg-[#c94624]/12 px-2 py-1 text-[11px] font-semibold text-[#9c3216] hover:bg-[#c94624]/20"
                    >
                      Stop
                    </button>
                  </>
                )}
              </div>
            </div>
          </main>

          {/* Right Sidebar: Preset Bank */}
          <div className="h-[480px] sm:h-[520px] lg:h-auto lg:min-h-0">
            <PresetLibrary
              presets={allPresets}
              activePresetId={activePresetId}
              favorites={favorites}
              onSelectPreset={handleSelectPreset}
              onToggleFavorite={handleToggleFavorite}
              onDeleteCustom={handleDeleteCustom}
              onOpenSaveModal={() => setSaveModalOpen(true)}
            />
          </div>
        </div>
      </div>

      {/* Save Custom Preset Modal */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#141916]/65 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSaveModalOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="save-preset-title"
            onSubmit={handleSaveCustomPreset}
            className="panel-plate w-full max-w-sm rounded-xl p-5"
          >
            <p className="engraved-label">USER BANK</p>
            <h3 id="save-preset-title" className="mt-0.5 text-sm font-bold text-[#181c19]">
              Save Custom Preset
            </h3>
            <p className="mt-1 text-xs text-[#4e5650]">
              Store your current Slot {activeSlot} curve in Custom presets.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="save-preset-name"
                  className="mb-1 block text-xs font-medium text-[#181c19]"
                >
                  Preset Name
                </label>
                <input
                  id="save-preset-name"
                  type="text"
                  required
                  autoFocus
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="e.g. My H9 II CS2"
                  className="panel-well w-full rounded-lg px-3 py-2 text-xs text-[#181c19] placeholder-[#727a74] outline-none focus:border-[#1f5c47]"
                />
              </div>
              <div>
                <label
                  htmlFor="save-preset-subtitle"
                  className="mb-1 block text-xs font-medium text-[#181c19]"
                >
                  Subtitle (optional)
                </label>
                <input
                  id="save-preset-subtitle"
                  type="text"
                  value={saveSubtitle}
                  onChange={(e) => setSaveSubtitle(e.target.value)}
                  placeholder="e.g. Crisp footsteps + warm bass"
                  className="panel-well w-full rounded-lg px-3 py-2 text-xs text-[#181c19] placeholder-[#727a74] outline-none focus:border-[#1f5c47]"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="rounded-md border border-[#181c19]/18 bg-[#eae6dc] px-3 py-1.5 text-xs font-medium text-[#181c19] hover:bg-[#e1dcd0]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-md bg-[#1f5c47] px-3 py-1.5 text-xs font-semibold text-[#f4f1ea] hover:bg-[#174736]"
              >
                Save Preset
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Setup / Zero-Hijack Equalizer APO Diagnostics Modal */}
      <SetupModal
        isOpen={setupOpen}
        onClose={() => setSetupOpen(false)}
        apoStatus={apoStatus}
        syncError={syncError}
        deviceMismatch={deviceMismatch}
        selectedDeviceSelector={selectedDeviceSelector}
        onSelectDevice={(dev) => {
          const normalized = normalizeDeviceSelector(dev);
          setSelectedDeviceSelector(normalized);
          showToast(
            normalized === 'all'
              ? 'Targeting All Output Devices'
              : `Targeting "${normalized}"`
          );
        }}
        onRefreshStatus={refreshApoStatus}
        apoConfigText={apoConfigText}
        onImportApoText={handleImportApoText}
        eqTestActive={eqTestActive}
        onToggleEqTest={() => setEqTestActive((v) => !v)}
      />
    </div>
  );
}
