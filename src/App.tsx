import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Power,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Volume2,
  Play,
  Square,
  Music,
  Upload,
  Check,
  Copy,
  Headphones,
} from 'lucide-react';
import { ApoStatus, EqBand, EqPreset, makeBandsFromGains } from './types/eq';
import { BUILT_IN_PRESETS, DEFAULT_PRESET_ID } from './data/presets';
import { computeAutoPreampDb, formatDb } from './audio/dsp';
import { generateApoConfig, parseApoConfig } from './audio/apoConfig';
import { AuditionEngine } from './audio/auditionEngine';
import { applyApoConfig, getApoStatus, installApoInclude } from './bridge/tauriBridge';
import { EqGraph } from './components/EqGraph';
import { BandSliders } from './components/BandSliders';
import { PresetLibrary } from './components/PresetLibrary';
import { SetupModal } from './components/SetupModal';

const STORAGE_KEY = 'eqzer.state.v1';

interface PersistedState {
  masterEnabled: boolean;
  autoPreamp: boolean;
  manualPreamp: number;
  activePresetId: string;
  selectedDeviceSelector: string;
  customPresets: EqPreset[];
  favorites: string[];
  bands: EqBand[];
}

function isValidBand(b: unknown): b is EqBand {
  if (!b || typeof b !== 'object') return false;
  const band = b as Record<string, unknown>;
  return (
    typeof band.id === 'string' &&
    typeof band.freq === 'number' &&
    Number.isFinite(band.freq) &&
    typeof band.gain === 'number' &&
    Number.isFinite(band.gain) &&
    typeof band.q === 'number' &&
    Number.isFinite(band.q) &&
    (band.type === 'PK' || band.type === 'LS' || band.type === 'HS') &&
    typeof band.enabled === 'boolean'
  );
}

function loadState(): Partial<PersistedState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (parsed.bands && (!Array.isArray(parsed.bands) || !parsed.bands.every(isValidBand))) {
      delete parsed.bands;
    }
    return parsed;
  } catch {
    return {};
  }
}

export default function App() {
  const initialPreset =
    BUILT_IN_PRESETS.find((p) => p.id === DEFAULT_PRESET_ID) ?? BUILT_IN_PRESETS[0];

  const [saved] = useState<Partial<PersistedState>>(() => loadState());

  const [masterEnabled, setMasterEnabled] = useState<boolean>(saved.masterEnabled ?? true);
  const [autoPreamp, setAutoPreamp] = useState<boolean>(saved.autoPreamp ?? true);
  const [manualPreamp, setManualPreamp] = useState<number>(saved.manualPreamp ?? 0);
  const [activePresetId, setActivePresetId] = useState<string>(
    saved.activePresetId ?? initialPreset.id
  );
  const [selectedDeviceSelector, setSelectedDeviceSelector] = useState<string>(
    saved.selectedDeviceSelector ?? 'all'
  );
  const [customPresets, setCustomPresets] = useState<EqPreset[]>(saved.customPresets ?? []);
  const [favorites, setFavorites] = useState<string[]>(
    saved.favorites ?? ['h9ii-studio-balanced', 'h9ii-fps-footsteps', 'h9ii-music-hifi']
  );

  // A/B instant comparison slots
  const [activeSlot, setActiveSlot] = useState<'A' | 'B'>('A');
  const [bandsA, setBandsA] = useState<EqBand[]>(
    saved.bands && saved.bands.length > 0 ? saved.bands : initialPreset.bands
  );
  const [bandsB, setBandsB] = useState<EqBand[]>(() =>
    makeBandsFromGains([0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  );

  const [selectedBandId, setSelectedBandId] = useState<string | null>(null);
  const [apoStatus, setApoStatus] = useState<ApoStatus | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncToast, setSyncToast] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveSubtitle, setSaveSubtitle] = useState('');

  // Live audio audition state
  const auditionRef = useRef<AuditionEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [auditionMode, setAuditionMode] = useState<'off' | 'pink' | 'chord' | 'file'>('off');
  const [auditionVol, setAuditionVol] = useState<number>(0.25);

  const allPresets = useMemo(
    () => [...BUILT_IN_PRESETS, ...customPresets],
    [customPresets]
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

  const effectivePreampDb = useMemo(
    () => (autoPreamp ? computeAutoPreampDb(currentBands) : manualPreamp),
    [autoPreamp, currentBands, manualPreamp]
  );

  const apoConfigText = useMemo(
    () =>
      generateApoConfig({
        enabled: masterEnabled,
        preampDb: manualPreamp,
        autoPreamp,
        deviceSelector: selectedDeviceSelector,
        presetName: activePreset?.name ?? 'Custom',
        bands: currentBands,
      }),
    [masterEnabled, manualPreamp, autoPreamp, selectedDeviceSelector, activePreset, currentBands]
  );

  const showToast = useCallback((msg: string) => {
    setSyncToast(msg);
    window.setTimeout(() => setSyncToast((curr) => (curr === msg ? null : curr)), 2200);
  }, []);

  const latestSyncRef = useRef({
    apoConfigText,
    masterEnabled,
    presetName: activePreset?.name ?? 'Custom',
  });
  latestSyncRef.current = {
    apoConfigText,
    masterEnabled,
    presetName: activePreset?.name ?? 'Custom',
  };

  // Load APO status, auto-connect safely if Equalizer APO is installed, and immediately sync eqzer.txt
  const refreshApoStatus = useCallback(() => {
    void getApoStatus().then(async (status) => {
      const { apoConfigText: cfg, masterEnabled: en, presetName } = latestSyncRef.current;
      if (status.installed && !status.hooked) {
        const hookRes = await installApoInclude();
        if (hookRes.ok) {
          const updated = await getApoStatus();
          setApoStatus(updated);
          const syncRes = await applyApoConfig(cfg, en, presetName);
          setSyncError(syncRes.ok ? null : syncRes.message);
          return;
        } else {
          setSyncError(hookRes.message);
        }
      }
      setApoStatus(status);
      if (status.installed && status.hooked) {
        const syncRes = await applyApoConfig(cfg, en, presetName);
        setSyncError(syncRes.ok ? null : syncRes.message);
      }
    });
  }, []);

  useEffect(() => {
    refreshApoStatus();
    const onFocus = () => refreshApoStatus();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      auditionRef.current?.dispose();
    };
  }, [refreshApoStatus]);

  // Persist state locally
  useEffect(() => {
    const payload: PersistedState = {
      masterEnabled,
      autoPreamp,
      manualPreamp,
      activePresetId,
      selectedDeviceSelector,
      customPresets,
      favorites,
      bands: bandsA,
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
    activePresetId,
    selectedDeviceSelector,
    customPresets,
    favorites,
    bandsA,
  ]);

  // Sync to Equalizer APO (via Tauri backend on Windows 11)
  useEffect(() => {
    let cancelled = false;
    void applyApoConfig(apoConfigText, masterEnabled, activePreset?.name ?? 'Custom').then(
      (res) => {
        if (cancelled) return;
        setSyncError(res.ok ? null : res.message);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [apoConfigText, masterEnabled, activePreset?.name]);

  // Sync live audition audio engine
  useEffect(() => {
    auditionRef.current?.update(currentBands, masterEnabled, manualPreamp, autoPreamp);
  }, [currentBands, masterEnabled, manualPreamp, autoPreamp]);

  const handleSelectPreset = (preset: EqPreset) => {
    setActivePresetId(preset.id);
    setCurrentBands(() => preset.bands.map((b) => ({ ...b })));
    showToast(`Applied "${preset.name}"`);
  };

  const handleChangeGain = (id: string, gain: number) => {
    setActivePresetId('custom-live');
    setCurrentBands((prev) => prev.map((b) => (b.id === id ? { ...b, gain } : b)));
  };

  const handleToggleBand = (id: string) => {
    setCurrentBands((prev) =>
      prev.map((b) => (b.id === id ? { ...b, enabled: !b.enabled } : b))
    );
  };

  const handleResetFlat = () => {
    setActivePresetId('music-flat-reference');
    setCurrentBands((prev) => prev.map((b) => ({ ...b, gain: 0, enabled: true })));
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
    const newPreset: EqPreset = {
      id: `custom-${Date.now()}`,
      name,
      subtitle: saveSubtitle.trim() || 'Custom User Profile',
      category: 'custom',
      description: 'Saved from EQzer custom curve.',
      tags: ['Custom'],
      preamp: effectivePreampDb,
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
    if (activePresetId === id) {
      setActivePresetId(DEFAULT_PRESET_ID);
    }
    showToast('Deleted custom preset');
  };

  const handleImportApoText = (rawText: string) => {
    const parsed = parseApoConfig(rawText);
    if (parsed.bands.length === 0) {
      showToast('No valid Filter lines found');
      return;
    }
    setCurrentBands(() => parsed.bands);
    setManualPreamp(parsed.preampDb);
    setAutoPreamp(false);
    if (parsed.deviceSelector) {
      setSelectedDeviceSelector(parsed.deviceSelector);
    }
    setActivePresetId('custom-live');
    showToast(`Imported ${parsed.bands.length} filter bands`);
  };

  const ensureAudition = () => {
    if (!auditionRef.current) {
      auditionRef.current = new AuditionEngine();
      auditionRef.current.setVolume(auditionVol);
    }
    return auditionRef.current;
  };

  const toggleAudition = (mode: 'pink' | 'chord') => {
    const engine = ensureAudition();
    if (auditionMode === mode) {
      engine.stop();
      setAuditionMode('off');
    } else {
      if (mode === 'pink') {
        engine.startPinkNoise(currentBands, masterEnabled, manualPreamp, autoPreamp);
      } else {
        engine.startWarmChord(currentBands, masterEnabled, manualPreamp, autoPreamp);
      }
      setAuditionMode(mode);
    }
  };

  const handleFileAudition = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const engine = ensureAudition();
    engine.startFile(file, currentBands, masterEnabled, manualPreamp, autoPreamp);
    setAuditionMode('file');
    showToast(`Previewing ${file.name}`);
  };

  const stopAudition = () => {
    auditionRef.current?.stop();
    setAuditionMode('off');
  };

  const handleCopyAToB = () => {
    if (activeSlot === 'A') {
      setBandsB(bandsA.map((b) => ({ ...b })));
      showToast('Copied Slot A → B');
    } else {
      setBandsA(bandsB.map((b) => ({ ...b })));
      showToast('Copied Slot B → A');
    }
  };

  const deviceOptions = useMemo(() => {
    const base = ['all', 'INZONE H9 II', 'Speakers'];
    const detected = apoStatus?.detectedDevices ?? [];
    return Array.from(new Set([...base, ...detected, selectedDeviceSelector].filter(Boolean)));
  }, [apoStatus?.detectedDevices, selectedDeviceSelector]);

  return (
    <div className="min-h-screen bg-[#0a0d14] text-slate-100">
      {/* Subtle studio ambient glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className={`absolute -top-40 left-1/4 h-[420px] w-[620px] rounded-full blur-[120px] transition-opacity duration-700 ${
            masterEnabled ? 'bg-indigo-600/18 opacity-100' : 'bg-slate-600/10 opacity-40'
          }`}
        />
        <div
          className={`absolute right-0 bottom-0 h-[360px] w-[480px] rounded-full blur-[120px] transition-opacity duration-700 ${
            masterEnabled ? 'bg-cyan-500/12 opacity-100' : 'bg-slate-700/10 opacity-30'
          }`}
        />
      </div>

      <div className="relative mx-auto flex max-w-[1440px] flex-col gap-4 p-4 lg:h-screen lg:p-5">
        {/* TOP HEADER */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#111520]/85 px-4 py-3 backdrop-blur-xl">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all ${
                masterEnabled
                  ? 'bg-gradient-to-br from-indigo-500 to-cyan-400 text-white shadow-lg shadow-indigo-500/30'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">EQzer</h1>
                <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-slate-300">
                  Windows 11
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Zero-hijack equalizer • Instant bypass • Sony INZONE H9 II tuned
              </p>
            </div>
          </div>

          {/* Center controls: Device Selector & A/B Compare */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Target Device */}
            <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-black/25 px-3 py-1.5">
              <Headphones className="h-3.5 w-3.5 text-cyan-300" />
              <span className="text-[11px] text-slate-400">Target:</span>
              <select
                value={selectedDeviceSelector}
                onChange={(e) => {
                  setSelectedDeviceSelector(e.target.value);
                  showToast(`Targeting "${e.target.value}"`);
                }}
                aria-label="Target audio device selector"
                className="bg-transparent text-xs font-medium text-slate-100 outline-none"
              >
                {deviceOptions.map((dev) => (
                  <option key={dev} value={dev} className="bg-[#131824] text-slate-100">
                    {dev === 'all' ? 'All Output Devices' : dev}
                  </option>
                ))}
              </select>
            </div>

            {/* A/B Instant Switch */}
            <div className="flex items-center rounded-xl border border-white/[0.08] bg-black/25 p-1">
              {(['A', 'B'] as const).map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setActiveSlot(slot)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    activeSlot === slot
                      ? 'bg-indigo-500 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {slot}
                </button>
              ))}
              <button
                type="button"
                onClick={handleCopyAToB}
                title="Copy current slot to the other slot"
                className="ml-1 rounded-lg px-2 py-1 text-slate-400 transition hover:bg-white/10 hover:text-slate-200"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Reset */}
            <button
              type="button"
              onClick={handleResetFlat}
              title="Reset all bands to 0 dB"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-black/25 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Flat
            </button>
          </div>

          {/* Right: Setup Badge + HERO MASTER ON/OFF */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSetupOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                apoStatus?.hooked
                  ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20'
                  : 'border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.1]'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              {apoStatus?.hooked ? 'APO Connected' : 'Setup / Export'}
            </button>

            <button
              type="button"
              onClick={() => {
                setMasterEnabled((prev) => {
                  const next = !prev;
                  showToast(next ? 'EQzer ON — Active' : 'EQzer OFF — Clean Bypass');
                  return next;
                });
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold tracking-wide uppercase transition-all ${
                masterEnabled
                  ? 'bg-gradient-to-r from-emerald-500 to-cyan-500 text-slate-950 shadow-lg shadow-emerald-500/25 hover:brightness-110'
                  : 'border border-white/15 bg-slate-800/90 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <Power className="h-4 w-4" />
              {masterEnabled ? 'EQ ON' : 'EQ OFF'}
            </button>
          </div>
        </header>

        {/* MAIN CONTENT GRID */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_340px]">
          {/* Left Stage: Active Preset Info + Graph + 10-Band Sliders + Bottom Controls */}
          <main className="flex min-h-0 flex-col gap-3.5">
            {/* Active Preset Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.07] bg-[#111520]/70 px-4 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-white">
                    {activePreset?.name ?? 'Custom Tuning'}
                  </span>
                  {activePreset?.category === 'inzone-h9-ii' && (
                    <span className="rounded-full bg-cyan-500/20 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 ring-1 ring-cyan-400/30">
                      Sony INZONE H9 II
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-slate-400">
                  {activePreset?.description ?? 'Custom user adjustment active.'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {syncError && (
                  <button
                    type="button"
                    onClick={() => setSetupOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 text-xs font-medium text-amber-200 ring-1 ring-amber-400/40 transition hover:bg-amber-500/30"
                    title={syncError}
                  >
                    Sync warning — click Setup
                  </button>
                )}
                {syncToast && (
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/20 px-3 py-1 text-xs font-medium text-indigo-100 ring-1 ring-indigo-400/30">
                    <Check className="h-3.5 w-3.5 text-cyan-300" />
                    {syncToast}
                  </div>
                )}
              </div>
            </div>

            {/* Interactive SVG Response Curve */}
            <EqGraph
              bands={currentBands}
              enabled={masterEnabled}
              preampDb={effectivePreampDb}
              selectedBandId={selectedBandId}
              onSelectBand={setSelectedBandId}
              onChangeBandGain={handleChangeGain}
            />

            {/* 10-Band Sliders */}
            <BandSliders
              bands={currentBands}
              enabled={masterEnabled}
              selectedBandId={selectedBandId}
              onSelectBand={setSelectedBandId}
              onChangeGain={handleChangeGain}
              onToggleBand={handleToggleBand}
            />

            {/* Bottom Utility Bar: Auto-Preamp + Live Web Audio Audition */}
            <div className="mt-auto flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[#111520]/80 px-4 py-3 backdrop-blur-md">
              {/* Preamp & Anti-clipping */}
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={autoPreamp}
                    onChange={(e) => setAutoPreamp(e.target.checked)}
                    className="h-3.5 w-3.5 accent-cyan-400"
                  />
                  Auto-Headroom
                </label>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400">Preamp</span>
                  <input
                    type="range"
                    min={-15}
                    max={6}
                    step={0.5}
                    disabled={autoPreamp}
                    value={effectivePreampDb}
                    onChange={(e) => setManualPreamp(parseFloat(e.target.value))}
                    className="eq-range w-24 disabled:opacity-40"
                  />
                  <span className="w-16 font-mono-num text-xs text-cyan-300">
                    {formatDb(effectivePreampDb)}
                  </span>
                </div>
              </div>

              {/* Live Audition Preview */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 text-[11px] font-medium text-slate-400">Preview:</span>
                <button
                  type="button"
                  onClick={() => toggleAudition('chord')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    auditionMode === 'chord'
                      ? 'bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/50'
                      : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.1]'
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
                  onClick={() => toggleAudition('pink')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    auditionMode === 'pink'
                      ? 'bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/50'
                      : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.1]'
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
                  onClick={() => fileInputRef.current?.click()}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    auditionMode === 'file'
                      ? 'bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/50'
                      : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.1]'
                  }`}
                >
                  <Upload className="h-3 w-3" />
                  Audio File
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleFileAudition}
                  className="hidden"
                />
                {auditionMode !== 'off' && (
                  <>
                    <Volume2 className="ml-1 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="range"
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
                      className="rounded-lg bg-rose-500/15 px-2 py-1 text-[11px] text-rose-200 hover:bg-rose-500/25"
                    >
                      Stop
                    </button>
                  </>
                )}
              </div>
            </div>
          </main>

          {/* Right Sidebar: Curated Presets */}
          <div className="min-h-[420px] lg:min-h-0">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveCustomPreset}
            className="w-full max-w-sm rounded-2xl border border-white/[0.1] bg-[#131824] p-5 shadow-2xl"
          >
            <h3 className="text-sm font-semibold text-white">Save Custom Preset</h3>
            <p className="mt-1 text-xs text-slate-400">
              Store your current 10-band curve in My Presets.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-slate-300">Preset Name</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="e.g. My H9 II CS2"
                  className="w-full rounded-xl border border-white/[0.1] bg-black/30 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-indigo-400"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Subtitle (optional)</label>
                <input
                  type="text"
                  value={saveSubtitle}
                  onChange={(e) => setSaveSubtitle(e.target.value)}
                  placeholder="e.g. Crisp footsteps + warm bass"
                  className="w-full rounded-xl border border-white/[0.1] bg-black/30 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-indigo-400"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.12]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                Save Preset
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Setup / Zero-Hijack Equalizer APO Modal */}
      <SetupModal
        isOpen={setupOpen}
        onClose={() => setSetupOpen(false)}
        apoStatus={apoStatus}
        onRefreshStatus={refreshApoStatus}
        apoConfigText={apoConfigText}
        onImportApoText={handleImportApoText}
      />
    </div>
  );
}
