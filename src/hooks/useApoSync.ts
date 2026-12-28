import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApoStatus } from '../types/eq';
import { BUILT_IN_PRESETS } from '../data/presets';
import { generateMultiDeviceApoConfig } from '../audio/apoConfig';
import {
  applyApoConfig,
  getApoStatus,
  getAutostartPreference,
  getForegroundProcessName,
  installApoInclude,
  setCloseToTrayPreference,
} from '../bridge/tauriBridge';
import { useEqStore } from '../store/useEqStore';
import { useToastStore } from './useToast';

const FOCUS_REFRESH_COOLDOWN_MS = 3500;
const AUTO_SWITCH_POLL_MS = 2500;

export function isApoHealthy(status: ApoStatus | null): boolean {
  if (!status || status.platform !== 'windows') return false;
  return (
    status.installed &&
    status.configWritable &&
    status.eqzerIncludeActive &&
    status.apoActiveDeviceCount > 0 &&
    !status.devices.some((d) => d.apoInstalled && d.enhancementsDisabled)
  );
}

/**
 * Manages Windows Equalizer APO status polling, single-flight latest-wins serialized writes
 * (eliminating race conditions and boot double-writes), tray sync, and foreground app Auto-Switch.
 */
export function useApoSync() {
  const [apoStatus, setApoStatus] = useState<ApoStatus | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [audibleTestActive, setAudibleTestActive] = useState(false);

  const masterEnabled = useEqStore((s) => s.masterEnabled);
  const activeSlot = useEqStore((s) => s.activeSlot);
  const slotA = useEqStore((s) => s.slotA);
  const slotB = useEqStore((s) => s.slotB);
  const selectedDeviceSelector = useEqStore((s) => s.selectedDeviceSelector);
  const deviceProfiles = useEqStore((s) => s.deviceProfiles);
  const safetyMarginDb = useEqStore((s) => s.safetyMarginDb);
  const sampleRate = useEqStore((s) => s.sampleRate);
  const closeToTray = useEqStore((s) => s.closeToTray);
  const autoSwitchEnabled = useEqStore((s) => s.autoSwitchEnabled);
  const autoSwitchRules = useEqStore((s) => s.autoSwitchRules);
  const customPresets = useEqStore((s) => s.customPresets);

  const currentSlot = activeSlot === 'A' ? slotA : slotB;
  const activePresetName = useMemo(() => {
    const found =
      customPresets.find((p) => p.id === currentSlot.presetId) ??
      BUILT_IN_PRESETS.find((p) => p.id === currentSlot.presetId);
    const base = found?.name ?? 'Custom Tuning';
    return currentSlot.isDirty ? `${base} (Modified)` : base;
  }, [currentSlot.presetId, currentSlot.isDirty, customPresets]);

  const effectiveConfigText = useMemo(() => {
    if (audibleTestActive) {
      return generateMultiDeviceApoConfig({
        masterEnabled: true,
        primary: {
          enabled: true,
          preampDb: -12,
          autoPreamp: false,
          deviceSelector: selectedDeviceSelector,
          presetName: 'Audible APO Verification Test (-12 dB)',
          bands: [{ id: 'test-lp', freq: 400, gain: 0, q: 0.71, type: 'LP', enabled: true }],
        },
        safetyMarginDb,
        sampleRate,
      });
    }
    return generateMultiDeviceApoConfig({
      masterEnabled,
      primary: {
        enabled: masterEnabled,
        preampDb: currentSlot.manualPreamp,
        autoPreamp: currentSlot.autoPreamp,
        deviceSelector: selectedDeviceSelector,
        presetName: activePresetName,
        bands: currentSlot.bands,
        channelBalanceDb: currentSlot.channelBalanceDb,
      },
      extraDeviceProfiles: deviceProfiles,
      safetyMarginDb,
      sampleRate,
    });
  }, [
    audibleTestActive,
    masterEnabled,
    currentSlot,
    selectedDeviceSelector,
    activePresetName,
    deviceProfiles,
    safetyMarginDb,
    sampleRate,
  ]);

  // Single-flight latest-wins write queue
  const writeInFlightRef = useRef(false);
  const pendingWriteRef = useRef<{ content: string; enabled: boolean; name: string } | null>(null);
  const lastWrittenContentRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  const refreshInFlightRef = useRef(false);
  const lastFocusRefreshRef = useRef(0);
  const lastForegroundProcessRef = useRef<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const drainWriteQueue = useCallback(async () => {
    if (writeInFlightRef.current) return;
    writeInFlightRef.current = true;
    try {
      while (pendingWriteRef.current && isMountedRef.current) {
        const job = pendingWriteRef.current;
        pendingWriteRef.current = null;
        if (job.content === lastWrittenContentRef.current) {
          continue;
        }
        const res = await applyApoConfig(job.content, job.enabled, job.name);
        if (!isMountedRef.current) return;
        if (res.ok) {
          lastWrittenContentRef.current = job.content;
          setSyncError(null);
        } else {
          setSyncError(res.message);
        }
      }
    } finally {
      writeInFlightRef.current = false;
    }
  }, []);

  const enqueueWrite = useCallback(
    (content: string, enabled: boolean, name: string) => {
      pendingWriteRef.current = { content, enabled, name };
      void drainWriteQueue();
    },
    [drainWriteQueue]
  );

  const canSyncApo =
    apoStatus !== null &&
    (apoStatus.platform !== 'windows' || (apoStatus.installed && apoStatus.configWritable));

  // Sync config changes through debounced single-flight queue (eliminates boot double-write & races)
  useEffect(() => {
    if (!canSyncApo) return;
    const timer = setTimeout(() => {
      enqueueWrite(
        effectiveConfigText,
        audibleTestActive ? true : masterEnabled,
        audibleTestActive ? 'Audible Verification Test' : activePresetName
      );
    }, 40);
    return () => clearTimeout(timer);
  }, [
    canSyncApo,
    effectiveConfigText,
    masterEnabled,
    activePresetName,
    audibleTestActive,
    enqueueWrite,
  ]);

  // Sync close-to-tray preference with Tauri backend & pull real OS autostart status on mount
  useEffect(() => {
    void setCloseToTrayPreference(closeToTray);
  }, [closeToTray]);

  useEffect(() => {
    void getAutostartPreference().then((enabled) => {
      if (enabled !== null && isMountedRef.current) {
        useEqStore.getState().setAutostart(enabled);
      }
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return;
    let unlistenToggle: (() => void) | undefined;
    let unlistenSlot: (() => void) | undefined;
    let active = true;

    void import('@tauri-apps/api/event').then(async ({ listen }) => {
      if (!active) return;
      unlistenToggle = await listen('eqzer://tray-toggle-eq', () => {
        useEqStore.getState().toggleMasterEnabled();
      });
      unlistenSlot = await listen<string>('eqzer://tray-slot', (ev) => {
        if (ev.payload === 'A' || ev.payload === 'B') {
          useEqStore.getState().setActiveSlot(ev.payload);
        }
      });
    });

    return () => {
      active = false;
      unlistenToggle?.();
      unlistenSlot?.();
    };
  }, []);

  const refreshApoStatus = useCallback(async (autoConnect = false): Promise<ApoStatus | null> => {
    if (refreshInFlightRef.current) return null;
    refreshInFlightRef.current = true;
    try {
      let status = await getApoStatus();
      if (!isMountedRef.current) return null;

      if (
        autoConnect &&
        status.platform === 'windows' &&
        status.installed &&
        status.configWritable &&
        !status.eqzerIncludeActive
      ) {
        const hookRes = await installApoInclude();
        if (!isMountedRef.current) return null;
        if (hookRes.ok) {
          status = await getApoStatus();
          if (!isMountedRef.current) return null;
        } else {
          setSyncError(hookRes.message);
        }
      }

      // Sync Windows default device sample rate if reported
      const defaultDev = status.devices.find((d) => d.isDefault && d.sampleRate);
      if (
        defaultDev?.sampleRate &&
        (defaultDev.sampleRate === 44100 ||
          defaultDev.sampleRate === 48000 ||
          defaultDev.sampleRate === 96000 ||
          defaultDev.sampleRate === 192000)
      ) {
        useEqStore.getState().setSampleRate(defaultDev.sampleRate);
      }

      setApoStatus(status);
      setIsLoadingStatus(false);
      return status;
    } finally {
      refreshInFlightRef.current = false;
      if (isMountedRef.current) setIsLoadingStatus(false);
    }
  }, []);

  // Initial scan on mount + throttled focus refresh
  useEffect(() => {
    void refreshApoStatus(true);
    const onFocus = () => {
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < FOCUS_REFRESH_COOLDOWN_MS) return;
      lastFocusRefreshRef.current = now;
      void refreshApoStatus(true);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshApoStatus]);

  // Auto-Switch by foreground game/app process name on Windows (single-flight guarded)
  useEffect(() => {
    if (!autoSwitchEnabled || autoSwitchRules.length === 0) return;
    if (apoStatus?.platform !== 'windows') return;

    let pollInFlight = false;
    const timer = setInterval(async () => {
      if (pollInFlight) return;
      pollInFlight = true;
      try {
        const proc = await getForegroundProcessName();
        if (!proc || !isMountedRef.current) return;
        const normalized = proc.toLowerCase();
        if (normalized === lastForegroundProcessRef.current) return;
        lastForegroundProcessRef.current = normalized;

        const matchedRule = autoSwitchRules.find(
          (r) => r.enabled && r.processName.toLowerCase() === normalized
        );
        if (!matchedRule) return;

        const store = useEqStore.getState();
        const targetPreset = store.getAllPresets().find((p) => p.id === matchedRule.presetId);
        if (!targetPreset) return;

        const active = store.getActiveSlotState();
        if (active.presetId !== targetPreset.id) {
          store.selectPreset(targetPreset);
          useToastStore
            .getState()
            .pushToast(`Auto-switched to ${targetPreset.name} (${proc})`, { tone: 'info' });
        }
      } finally {
        pollInFlight = false;
      }
    }, AUTO_SWITCH_POLL_MS);

    return () => clearInterval(timer);
  }, [autoSwitchEnabled, autoSwitchRules, apoStatus?.platform]);

  const apoHealthy = isApoHealthy(apoStatus);
  const apoActiveForWindows =
    apoStatus !== null &&
    apoStatus.platform === 'windows' &&
    apoStatus.installed &&
    apoStatus.eqzerIncludeActive &&
    apoStatus.apoActiveDeviceCount > 0;

  return {
    apoStatus,
    isLoadingStatus,
    syncError,
    setSyncError,
    apoHealthy,
    apoActiveForWindows,
    effectiveConfigText,
    audibleTestActive,
    setAudibleTestActive,
    refreshApoStatus,
  };
}
