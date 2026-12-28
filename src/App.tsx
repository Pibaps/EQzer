import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RotateCcw, Save, SlidersHorizontal, Volume2 } from 'lucide-react';
import { BUILT_IN_PRESETS } from './data/presets';
import { computeAutoPreampDb } from './audio/dsp';
import { useEqStore } from './store/useEqStore';
import { useApoSync } from './hooks/useApoSync';
import { useAudition } from './hooks/useAudition';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useToastStore } from './hooks/useToast';
import { TitleBar } from './components/TitleBar';
import { HeaderConsole } from './components/HeaderConsole';
import { EqGraph } from './components/EqGraph';
import { BandInspector } from './components/BandInspector';
import { BandSliders } from './components/BandSliders';
import { SignalGeneratorBar } from './components/SignalGeneratorBar';
import { PresetLibrary } from './components/PresetLibrary';
import { SetupModal, SetupTab } from './components/SetupModal';
import { SavePresetModal } from './components/SavePresetModal';
import { ToastContainer } from './components/ToastContainer';

export function App() {
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupInitialTab, setSetupInitialTab] = useState<SetupTab>('status');
  const [saveModalOpen, setSaveModalOpen] = useState(false);

  // Store selectors
  const masterEnabled = useEqStore((s) => s.masterEnabled);
  const activeSlot = useEqStore((s) => s.activeSlot);
  const slotA = useEqStore((s) => s.slotA);
  const slotB = useEqStore((s) => s.slotB);
  const selectedDeviceSelector = useEqStore((s) => s.selectedDeviceSelector);
  const selectedBandId = useEqStore((s) => s.selectedBandId);
  const soloBandId = useEqStore((s) => s.soloBandId);
  const customPresets = useEqStore((s) => s.customPresets);
  const theme = useEqStore((s) => s.theme);
  const graphScaleDb = useEqStore((s) => s.graphScaleDb);
  const sampleRate = useEqStore((s) => s.sampleRate);
  const safetyMarginDb = useEqStore((s) => s.safetyMarginDb);
  const storageError = useEqStore((s) => s.storageError);

  const setSelectedBandId = useEqStore((s) => s.setSelectedBandId);
  const setSoloBandId = useEqStore((s) => s.setSoloBandId);
  const pushUndoSnapshot = useEqStore((s) => s.pushUndoSnapshot);
  const updateBand = useEqStore((s) => s.updateBand);
  const addBand = useEqStore((s) => s.addBand);
  const removeBand = useEqStore((s) => s.removeBand);
  const setAutoPreamp = useEqStore((s) => s.setAutoPreamp);
  const setManualPreamp = useEqStore((s) => s.setManualPreamp);
  const setChannelBalanceDb = useEqStore((s) => s.setChannelBalanceDb);
  const flattenActiveSlot = useEqStore((s) => s.flattenActiveSlot);
  const revertActiveSlot = useEqStore((s) => s.revertActiveSlot);
  const selectPreset = useEqStore((s) => s.selectPreset);
  const saveCustomPreset = useEqStore((s) => s.saveCustomPreset);
  const updateCustomPreset = useEqStore((s) => s.updateCustomPreset);
  const setGraphScaleDb = useEqStore((s) => s.setGraphScaleDb);
  const dismissStorageError = useEqStore((s) => s.dismissStorageError);

  const currentSlot = activeSlot === 'A' ? slotA : slotB;

  const effectivePreampDb = useMemo(
    () =>
      currentSlot.autoPreamp
        ? computeAutoPreampDb(currentSlot.bands, safetyMarginDb, sampleRate)
        : currentSlot.manualPreamp,
    [
      currentSlot.autoPreamp,
      currentSlot.bands,
      currentSlot.manualPreamp,
      safetyMarginDb,
      sampleRate,
    ]
  );

  const allPresets = useMemo(() => [...customPresets, ...BUILT_IN_PRESETS], [customPresets]);

  const activePreset = useMemo(
    () => allPresets.find((p) => p.id === currentSlot.presetId) ?? null,
    [allPresets, currentSlot.presetId]
  );

  const basePresetExists = useMemo(
    () =>
      Boolean(
        currentSlot.basePresetId && allPresets.some((p) => p.id === currentSlot.basePresetId)
      ),
    [allPresets, currentSlot.basePresetId]
  );

  const selectedBandIndex = useMemo(() => {
    const idx = currentSlot.bands.findIndex((b) => b.id === selectedBandId);
    return idx >= 0 ? idx : 0;
  }, [currentSlot.bands, selectedBandId]);

  const selectedBand = currentSlot.bands[selectedBandIndex] ?? null;

  // Theme resolution (Light / Dark / System)
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const resolved =
        theme === 'system'
          ? window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light'
          : theme;
      root.setAttribute('data-theme', resolved);
    };
    apply();
    if (theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    return undefined;
  }, [theme]);

  // Disable browser context menu in production desktop build
  useEffect(() => {
    if (import.meta.env.DEV) return;
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      e.preventDefault();
    };
    window.addEventListener('contextmenu', onContextMenu);
    return () => window.removeEventListener('contextmenu', onContextMenu);
  }, []);

  // Windows Equalizer APO sync & foreground Auto-Switch
  const apo = useApoSync();

  // Web Audio audition engine (automatically bypasses Web Audio EQ when Windows APO is active -> zero double-EQ!)
  const audition = useAudition(apo.apoActiveForWindows);

  // Stable modal callbacks (never recreate inline arrow functions that break memoization/effects)
  const openSetupTab = useCallback((tab: SetupTab) => {
    setSetupInitialTab(tab);
    setSetupOpen(true);
  }, []);
  const handleOpenSetup = useCallback(() => openSetupTab('status'), [openSetupTab]);
  const handleOpenSettings = useCallback(() => openSetupTab('settings'), [openSetupTab]);
  const handleCloseSetup = useCallback(() => setSetupOpen(false), []);
  const handleOpenSaveModal = useCallback(() => setSaveModalOpen(true), []);
  const handleCloseSaveModal = useCallback(() => setSaveModalOpen(false), []);

  useKeyboardShortcuts({
    onOpenSaveModal: handleOpenSaveModal,
    disabled: setupOpen || saveModalOpen,
  });

  const handleBandUpdate = useCallback(
    (bandId: string, patch: Parameters<typeof updateBand>[1], recordHistory = false) => {
      // If audible test was active, exit test mode cleanly AND still apply the user's edit
      if (apo.audibleTestActive) {
        apo.setAudibleTestActive(false);
      }
      updateBand(bandId, patch, recordHistory);
    },
    [apo, updateBand]
  );

  return (
    <div className="flex h-full flex-col overflow-hidden bg-chassis text-ink-primary">
      <TitleBar onOpenSettings={handleOpenSettings} />

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5 min-[960px]:overflow-hidden">
        <HeaderConsole
          apoStatus={apo.apoStatus}
          isLoadingStatus={apo.isLoadingStatus}
          apoHealthy={apo.apoHealthy}
          syncError={apo.syncError}
          onOpenSetup={handleOpenSetup}
        />

        {/* Storage Quota Alert */}
        {storageError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-1.5 text-xs text-ink-primary"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-[var(--status-danger)]" />
              Failed to save settings locally: {storageError}
            </span>
            <button
              type="button"
              onClick={dismissStorageError}
              className="rounded px-2 py-0.5 text-[11px] font-semibold hover:bg-well"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Audible Verification Test Banner (visible directly in main workspace) */}
        {apo.audibleTestActive && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-1.5 text-xs"
          >
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--status-warning)]">
              <Volume2 className="h-4 w-4" />
              Audible APO Test Active (-12 dB Low-Pass at 400 Hz) — Your audio should sound muffled.
            </span>
            <button
              type="button"
              onClick={() => apo.setAudibleTestActive(false)}
              className="rounded bg-spruce px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-spruce-hover"
            >
              Stop Test & Restore EQ
            </button>
          </div>
        )}

        {/* Main Desktop 2-Column Grid aligned at minWidth 960px (no 1440px cap, fits 960x640 cleanly) */}
        <main className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 min-[960px]:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_330px]">
          {/* Left: Parametric Workspace */}
          <div className="flex min-h-0 flex-col gap-2">
            {/* Active Preset Strip */}
            <div className="panel-plate flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-1.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-sm font-bold tracking-tight text-ink-primary">
                    {activePreset?.name ?? 'Custom Tuning'}
                  </h1>
                  {currentSlot.isDirty && (
                    <span className="shrink-0 rounded bg-[var(--status-warning-bg)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--status-warning)]">
                      Modified
                    </span>
                  )}
                </div>
                <p className="truncate text-[11px] text-ink-secondary">
                  {activePreset?.subtitle ?? 'Parametric curve in Slot ' + activeSlot}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {currentSlot.isDirty && basePresetExists && (
                  <button
                    type="button"
                    onClick={() => {
                      revertActiveSlot();
                      useToastStore.getState().pushToast('Reverted to base preset');
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded border border-hairline bg-well px-2 text-xs font-medium text-ink-primary hover:bg-panel"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Revert
                  </button>
                )}

                {currentSlot.isDirty && activePreset?.isCustom && (
                  <button
                    type="button"
                    onClick={() => {
                      if (updateCustomPreset(activePreset.id)) {
                        useToastStore
                          .getState()
                          .pushToast(`Updated "${activePreset.name}"`, { tone: 'success' });
                      }
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded bg-spruce px-2 text-xs font-semibold text-white hover:bg-spruce-hover"
                  >
                    <Save className="h-3 w-3" />
                    Update
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleOpenSaveModal}
                  title="Save current curve as custom preset (Ctrl+S)"
                  className="inline-flex h-7 items-center gap-1 rounded border border-hairline bg-panel px-2 text-xs font-medium text-ink-primary hover:bg-well"
                >
                  <Save className="h-3 w-3" />
                  Save As
                </button>

                <button
                  type="button"
                  onClick={() => {
                    flattenActiveSlot();
                    useToastStore.getState().pushToast('Flattened EQ to 0 dB (Ctrl+Z to undo)');
                  }}
                  title="Reset all bands to 0 dB (undoable with Ctrl+Z)"
                  className="inline-flex h-7 items-center gap-1 rounded border border-hairline bg-panel px-2 text-xs font-medium text-ink-secondary hover:bg-well hover:text-ink-primary"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  Flat
                </button>
              </div>
            </div>

            {/* Parametric Graph */}
            <EqGraph
              bands={currentSlot.bands}
              masterEnabled={masterEnabled}
              effectivePreampDb={effectivePreampDb}
              scaleDb={graphScaleDb}
              sampleRate={sampleRate}
              selectedBandId={selectedBand?.id ?? null}
              soloBandId={soloBandId}
              auditionEngineRef={audition.engineRef}
              isAuditionPlaying={audition.mode !== 'off'}
              onSelectBand={setSelectedBandId}
              onChangeScale={setGraphScaleDb}
              onBeginDrag={pushUndoSnapshot}
              onUpdateBand={handleBandUpdate}
              onAddBand={(freq, gain) => {
                const added = addBand(freq, gain);
                if (added) {
                  useToastStore.getState().pushToast(`Added band at ${Math.round(freq)} Hz`);
                }
              }}
              onRemoveBand={removeBand}
            />

            {/* Selected Band Parametric Inspector */}
            <BandInspector
              band={selectedBand}
              bandIndex={selectedBandIndex}
              totalBands={currentSlot.bands.length}
              isSolo={selectedBand !== null && soloBandId === selectedBand.id}
              onUpdate={handleBandUpdate}
              onToggleSolo={setSoloBandId}
              onRemove={removeBand}
            />

            {/* Precision Vertical Faders */}
            <BandSliders
              bands={currentSlot.bands}
              masterEnabled={masterEnabled}
              scaleDb={graphScaleDb}
              selectedBandId={selectedBand?.id ?? null}
              soloBandId={soloBandId}
              onSelectBand={setSelectedBandId}
              onBeginDrag={pushUndoSnapshot}
              onUpdateBand={handleBandUpdate}
            />

            {/* Preamp, Balance & Signal Generator */}
            <SignalGeneratorBar
              autoPreamp={currentSlot.autoPreamp}
              effectivePreampDb={effectivePreampDb}
              channelBalanceDb={currentSlot.channelBalanceDb}
              mode={audition.mode}
              volume={audition.volume}
              sineFreq={audition.sineFreq}
              fileState={audition.fileState}
              bypassWebAudioEq={apo.apoActiveForWindows}
              engineRef={audition.engineRef}
              onBeginDrag={pushUndoSnapshot}
              onToggleAutoPreamp={setAutoPreamp}
              onChangeManualPreamp={setManualPreamp}
              onChangeBalance={setChannelBalanceDb}
              onToggleSource={(src) => void audition.toggleSource(src)}
              onPlayFile={(f) => void audition.playFile(f)}
              onToggleFilePause={audition.toggleFilePause}
              onSeekFile={audition.seekFile}
              onStop={audition.stop}
              onChangeVolume={audition.setVolume}
              onChangeSineFreq={audition.setSineFreq}
            />
          </div>

          {/* Right: Preset Library */}
          <PresetLibrary
            activePresetId={currentSlot.presetId}
            isDirty={currentSlot.isDirty}
            detectedDevices={apo.apoStatus?.detectedDevices ?? []}
            onSelectPreset={(preset) => {
              selectPreset(preset);
              useToastStore.getState().pushToast(`Loaded "${preset.name}"`);
            }}
            onOpenSaveModal={handleOpenSaveModal}
          />
        </main>
      </div>

      {/* Accessible Focus-Trapped Modals */}
      <SetupModal
        isOpen={setupOpen}
        initialTab={setupInitialTab}
        apoStatus={apo.apoStatus}
        isLoadingStatus={apo.isLoadingStatus}
        apoHealthy={apo.apoHealthy}
        syncError={apo.syncError}
        configText={apo.effectiveConfigText}
        audibleTestActive={apo.audibleTestActive}
        onToggleAudibleTest={() => apo.setAudibleTestActive((v) => !v)}
        onClose={handleCloseSetup}
        onRefresh={() => apo.refreshApoStatus(false)}
      />

      <SavePresetModal
        isOpen={saveModalOpen}
        defaultDevice={selectedDeviceSelector}
        onClose={handleCloseSaveModal}
        onSave={(name, desc, dev) => {
          const created = saveCustomPreset(name, desc, dev);
          useToastStore
            .getState()
            .pushToast(`Saved custom preset "${created.name}"`, { tone: 'success' });
        }}
      />

      <ToastContainer />
    </div>
  );
}

export default App;
