import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  FileText,
  Gamepad2,
  Loader2,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Speaker,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { ApoStatus, SampleRateHz, ThemePreference } from '../types/eq';
import { BUILT_IN_PRESETS } from '../data/presets';
import {
  exportDiagnosticLogs,
  fixApoPermissions,
  installApoEngine,
  installApoInclude,
  openApoConfigurator,
  openSoundSettings,
  removeApoInclude,
  restartAudioService,
  setAutostartPreference,
} from '../bridge/tauriBridge';
import { useEqStore } from '../store/useEqStore';
import { ModalDialog } from './ModalDialog';

export type SetupTab = 'status' | 'devices' | 'autoswitch' | 'troubleshoot' | 'settings';

interface SetupModalProps {
  isOpen: boolean;
  initialTab?: SetupTab;
  apoStatus: ApoStatus | null;
  isLoadingStatus: boolean;
  apoHealthy: boolean;
  syncError: string | null;
  configText: string;
  audibleTestActive: boolean;
  onToggleAudibleTest: () => void;
  onClose: () => void;
  onRefresh: () => Promise<ApoStatus | null>;
}

const TABS: { id: SetupTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'status', label: 'Audio Engine', icon: ShieldCheck },
  { id: 'devices', label: 'Devices', icon: Speaker },
  { id: 'autoswitch', label: 'Auto-Switch', icon: Gamepad2 },
  { id: 'troubleshoot', label: 'Troubleshoot', icon: Wrench },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const SAMPLE_RATES: SampleRateHz[] = [44100, 48000, 96000, 192000];
const THEMES: ThemePreference[] = ['system', 'light', 'dark'];

export const SetupModal: React.FC<SetupModalProps> = ({
  isOpen,
  initialTab = 'status',
  apoStatus,
  isLoadingStatus,
  apoHealthy,
  syncError,
  configText,
  audibleTestActive,
  onToggleAudibleTest,
  onClose,
  onRefresh,
}) => {
  const customPresets = useEqStore((s) => s.customPresets);
  const selectedDeviceSelector = useEqStore((s) => s.selectedDeviceSelector);
  const allPresets = useMemo(() => [...customPresets, ...BUILT_IN_PRESETS], [customPresets]);
  const [prevOpen, setPrevOpen] = useState(isOpen);
  const [tab, setTab] = useState<SetupTab>(initialTab);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto-Switch form state
  const [newProcessName, setNewProcessName] = useState('');
  const [newRulePresetId, setNewRulePresetId] = useState(() => allPresets[0]?.id ?? '');

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Reset transient modal state only on closed -> open transition (preserves state across parent re-renders)
  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setTab(initialTab);
      setActionMsg(null);
      setCopiedConfig(false);
    }
  }

  // Store selectors
  const deviceProfiles = useEqStore((s) => s.deviceProfiles);
  const upsertDeviceProfile = useEqStore((s) => s.upsertDeviceProfile);
  const removeDeviceProfile = useEqStore((s) => s.removeDeviceProfile);
  const toggleDeviceProfile = useEqStore((s) => s.toggleDeviceProfile);
  const autoSwitchEnabled = useEqStore((s) => s.autoSwitchEnabled);
  const setAutoSwitchEnabled = useEqStore((s) => s.setAutoSwitchEnabled);
  const autoSwitchRules = useEqStore((s) => s.autoSwitchRules);
  const addAutoSwitchRule = useEqStore((s) => s.addAutoSwitchRule);
  const removeAutoSwitchRule = useEqStore((s) => s.removeAutoSwitchRule);
  const toggleAutoSwitchRule = useEqStore((s) => s.toggleAutoSwitchRule);
  const theme = useEqStore((s) => s.theme);
  const setTheme = useEqStore((s) => s.setTheme);
  const sampleRate = useEqStore((s) => s.sampleRate);
  const setSampleRate = useEqStore((s) => s.setSampleRate);
  const safetyMarginDb = useEqStore((s) => s.safetyMarginDb);
  const setSafetyMarginDb = useEqStore((s) => s.setSafetyMarginDb);
  const closeToTray = useEqStore((s) => s.closeToTray);
  const setCloseToTray = useEqStore((s) => s.setCloseToTray);
  const autostart = useEqStore((s) => s.autostart);
  const setAutostart = useEqStore((s) => s.setAutostart);

  const runAction = async (
    key: string,
    fn: () => Promise<{ ok: boolean; message: string }>,
    refreshAfter = true
  ): Promise<{ ok: boolean; message: string }> => {
    setBusyAction(key);
    setActionMsg(null);
    try {
      const res = await fn();
      setActionMsg({ ok: res.ok, text: res.message });
      if (refreshAfter) await onRefresh();
      return res;
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyConfig = async () => {
    try {
      await navigator.clipboard.writeText(configText);
      setCopiedConfig(true);
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedConfig(false);
      }, 2000);
    } catch {
      setActionMsg({ ok: false, text: 'Clipboard access was denied.' });
    }
  };

  const handleDownloadConfig = () => {
    const blob = new Blob([configText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'eqzer.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const isScanning = isLoadingStatus || apoStatus === null;

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy="setup-modal-title"
      maxWidthClass="max-w-3xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <div>
          <h2 id="setup-modal-title" className="text-sm font-bold text-ink-primary">
            Audio Engine, Devices & Settings
          </h2>
          <p className="text-xs text-ink-secondary">
            Zero-hijack Windows 11 audio configuration — no virtual audio cables.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close setup and settings dialog"
          className="rounded-md p-1.5 text-ink-muted hover:bg-well hover:text-ink-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tab Navigation */}
      <div
        role="tablist"
        aria-label="Setup and settings sections"
        className="flex flex-wrap gap-1 border-b border-hairline bg-well/60 px-4 py-2"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-spruce text-white'
                  : 'text-ink-secondary hover:bg-panel hover:text-ink-primary'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="min-h-[340px] flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        {actionMsg && (
          <div
            role={actionMsg.ok ? 'status' : 'alert'}
            className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 ${
              actionMsg.ok
                ? 'border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                : 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
            }`}
          >
            {actionMsg.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span className="text-ink-primary">{actionMsg.text}</span>
          </div>
        )}

        {syncError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2.5 text-ink-primary"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]" />
            <div className="flex-1">
              <p className="font-semibold text-[var(--status-danger)]">Configuration sync issue</p>
              <p className="mt-0.5 text-ink-secondary">{syncError}</p>
            </div>
          </div>
        )}

        {/* TAB 1: AUDIO ENGINE STATUS */}
        {tab === 'status' && (
          <div className="space-y-4">
            {isScanning ? (
              <div className="panel-well flex items-center gap-3 rounded-lg p-4">
                <Loader2 className="h-5 w-5 animate-spin text-spruce" />
                <div>
                  <p className="font-semibold text-ink-primary">Scanning Windows Audio Engine…</p>
                  <p className="text-ink-secondary">
                    Checking Equalizer APO installation, permissions, and active output devices.
                  </p>
                </div>
              </div>
            ) : (
              <div className="panel-well space-y-3 rounded-lg p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {apoHealthy ? (
                      <CheckCircle2 className="h-5 w-5 text-[var(--status-ok)]" />
                    ) : (
                      <AlertTriangle className="h-5 w-5 text-[var(--status-warning)]" />
                    )}
                    <div>
                      <h3 className="text-sm font-bold text-ink-primary">
                        {apoStatus.platform === 'web-preview'
                          ? 'Browser Preview Mode'
                          : apoStatus.platform === 'unsupported-os'
                            ? 'Windows 11 Desktop Required'
                            : !apoStatus.installed
                              ? 'Audio Engine Not Installed Yet'
                              : apoHealthy
                                ? 'Audio Engine Connected & Active'
                                : 'Audio Engine Needs Quick Setup'}
                      </h3>
                      <p className="text-ink-secondary">{apoStatus.message}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onRefresh()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-panel px-2.5 py-1.5 text-xs font-medium text-ink-primary hover:bg-well"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Rescan
                  </button>
                </div>

                {/* Primary Plain-Language Actions */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {!apoStatus.installed && apoStatus.platform === 'windows' && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void runAction('install', installApoEngine)}
                      className="rounded-md bg-spruce px-3.5 py-2 text-xs font-semibold text-white hover:bg-spruce-hover disabled:opacity-50"
                    >
                      {busyAction === 'install' ? 'Launching Installer…' : 'Install Audio Engine'}
                    </button>
                  )}

                  {apoStatus.installed && !apoStatus.eqzerIncludeActive && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void runAction('hook', installApoInclude)}
                      className="rounded-md bg-spruce px-3.5 py-2 text-xs font-semibold text-white hover:bg-spruce-hover disabled:opacity-50"
                    >
                      Connect EQzer Automatically
                    </button>
                  )}

                  {apoStatus.installed && apoStatus.apoActiveDeviceCount === 0 && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void runAction('cfg', openApoConfigurator, false)}
                      className="rounded-md bg-spruce px-3.5 py-2 text-xs font-semibold text-white hover:bg-spruce-hover disabled:opacity-50"
                    >
                      Select Audio Output Devices
                    </button>
                  )}

                  {apoStatus.installed && !apoStatus.configWritable && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void runAction('perms', fixApoPermissions)}
                      className="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs font-semibold text-[var(--status-warning)]"
                    >
                      Repair Folder Permissions
                    </button>
                  )}

                  {apoStatus.eqzerIncludeActive && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void runAction('unhook', removeApoInclude)}
                      className="rounded-md border border-hairline bg-panel px-3 py-2 text-xs font-medium text-ink-secondary hover:text-ink-primary"
                    >
                      Disconnect EQzer Safely
                    </button>
                  )}
                </div>

                {/* Collapsible Technical Details (keeps surface jargon-free) */}
                <div className="border-t border-hairline pt-2">
                  <button
                    type="button"
                    onClick={() => setShowTechDetails((v) => !v)}
                    aria-expanded={showTechDetails}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-secondary hover:text-ink-primary"
                  >
                    {showTechDetails ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    Technical Details (Paths, APO Hook & Warnings)
                  </button>
                  {showTechDetails && (
                    <div className="mt-2 space-y-1.5 rounded-md bg-panel p-3 font-mono-num text-[11px] text-ink-secondary">
                      <p>Platform: {apoStatus.platform}</p>
                      <p>Install Path: {apoStatus.installPath}</p>
                      <p>Config File: {apoStatus.configPath}</p>
                      <p>Main Config: {apoStatus.mainConfigPath}</p>
                      <p>
                        Writable: {String(apoStatus.configWritable)} · Include Active:{' '}
                        {String(apoStatus.eqzerIncludeActive)} · Active APO Devices:{' '}
                        {apoStatus.apoActiveDeviceCount}
                      </p>
                      {apoStatus.warnings.length > 0 && (
                        <ul className="mt-1 space-y-0.5 text-[var(--status-warning)]">
                          {apoStatus.warnings.map((w, i) => (
                            <li key={i}>• {w}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: DEVICES & MULTI-DEVICE PROFILES (Single responsive table) */}
        {tab === 'devices' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-ink-primary">Windows Output Devices</h3>
                <p className="text-ink-secondary">
                  Assign independent EQ profiles to run simultaneously on different outputs (e.g.,
                  Headphones + Speakers).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void runAction('sound', openSoundSettings, false)}
                className="rounded-md border border-hairline bg-panel px-2.5 py-1.5 text-xs font-medium text-ink-primary hover:bg-well"
              >
                Windows Sound Settings
              </button>
            </div>

            {selectedDeviceSelector === 'all' && deviceProfiles.some((p) => p.enabled) && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-ink-primary"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
                <span>
                  Primary target is currently set to <strong>All Output Devices</strong>. Select a
                  specific primary device in the header so pinned profiles do not stack on top of
                  the global EQ.
                </span>
              </div>
            )}

            <div className="overflow-x-auto rounded-lg border border-hairline">
              <table className="w-full text-left text-xs">
                <thead className="bg-well text-[11px] uppercase text-ink-muted">
                  <tr>
                    <th className="px-3 py-2">Device</th>
                    <th className="px-3 py-2">APO Status</th>
                    <th className="px-3 py-2">Sample Rate</th>
                    <th className="px-3 py-2 text-right">Multi-Device Profile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline bg-panel">
                  {(apoStatus?.devices ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-4 text-center text-ink-muted">
                        No active audio output devices detected.
                      </td>
                    </tr>
                  ) : (
                    (apoStatus?.devices ?? []).map((dev) => {
                      const assigned = deviceProfiles.find(
                        (p) => p.deviceSelector === dev.apoSelector
                      );
                      return (
                        <tr key={dev.id}>
                          <td className="px-3 py-2">
                            <div className="font-semibold text-ink-primary">
                              {dev.name}
                              {dev.isDefault && (
                                <span className="ml-1.5 rounded bg-[var(--accent-spruce-soft)] px-1.5 py-0.5 text-[10px] text-spruce">
                                  Default
                                </span>
                              )}
                            </div>
                            {dev.enhancementsDisabled && (
                              <span className="text-[11px] text-[var(--status-danger)]">
                                Audio Enhancements disabled in Windows
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex rounded px-1.5 py-0.5 font-mono-num text-[11px] font-semibold ${
                                dev.apoInstalled
                                  ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
                                  : 'bg-well text-ink-muted'
                              }`}
                            >
                              {dev.apoInstalled ? `Active (${dev.apoMode})` : 'Not Hooked'}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono-num text-ink-secondary">
                            {dev.sampleRate ? `${(dev.sampleRate / 1000).toFixed(1)} kHz` : '—'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {assigned ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => toggleDeviceProfile(dev.apoSelector)}
                                  className={`rounded px-2 py-1 text-[11px] font-semibold ${
                                    assigned.enabled
                                      ? 'bg-spruce text-white'
                                      : 'bg-well text-ink-secondary'
                                  }`}
                                >
                                  {assigned.enabled ? 'Active' : 'Paused'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeDeviceProfile(dev.apoSelector)}
                                  aria-label={`Remove multi-device profile for ${dev.name}`}
                                  className="rounded p-1 text-ink-muted hover:text-[var(--status-danger)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const slot = useEqStore.getState().getActiveSlotState();
                                  upsertDeviceProfile({
                                    deviceSelector: dev.apoSelector,
                                    deviceName: dev.name,
                                    enabled: true,
                                    presetId: slot.presetId,
                                    bands: slot.bands.map((b) => ({ ...b })),
                                    autoPreamp: slot.autoPreamp,
                                    manualPreamp: slot.manualPreamp,
                                    channelBalanceDb: slot.channelBalanceDb,
                                  });
                                }}
                                className="rounded border border-hairline bg-well px-2 py-1 text-[11px] font-medium text-ink-primary hover:border-spruce"
                              >
                                Pin Current EQ
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: AUTO-SWITCH BY GAME / APPLICATION */}
        {tab === 'autoswitch' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-ink-primary">Per-App Auto-Switch</h3>
                <p className="text-ink-secondary">
                  Automatically load a preset when a specific Windows game or application takes
                  focus.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoSwitchEnabled}
                onClick={() => setAutoSwitchEnabled(!autoSwitchEnabled)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                  autoSwitchEnabled
                    ? 'bg-spruce text-white'
                    : 'border border-hairline bg-well text-ink-secondary'
                }`}
              >
                {autoSwitchEnabled ? 'Auto-Switch ON' : 'Auto-Switch OFF'}
              </button>
            </div>

            <div className="panel-well flex flex-wrap items-end gap-2 rounded-lg p-3">
              <label className="min-w-[180px] flex-1 space-y-1">
                <span className="block text-[11px] font-semibold text-ink-secondary">
                  Executable Name
                </span>
                <input
                  type="text"
                  placeholder="e.g., cs2.exe, valorant.exe"
                  value={newProcessName}
                  onChange={(e) => setNewProcessName(e.target.value)}
                  className="h-8 w-full rounded border border-hairline bg-panel px-2.5 font-mono-num text-xs text-ink-primary"
                />
              </label>

              <label className="min-w-[180px] flex-1 space-y-1">
                <span className="block text-[11px] font-semibold text-ink-secondary">
                  Target Preset
                </span>
                <select
                  value={newRulePresetId}
                  onChange={(e) => setNewRulePresetId(e.target.value)}
                  className="h-8 w-full rounded border border-hairline bg-panel px-2 text-xs text-ink-primary"
                >
                  {allPresets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                disabled={!newProcessName.trim() || !newRulePresetId}
                onClick={() => {
                  addAutoSwitchRule(newProcessName.trim(), newRulePresetId);
                  setNewProcessName('');
                }}
                className="inline-flex h-8 items-center gap-1 rounded bg-spruce px-3 text-xs font-semibold text-white hover:bg-spruce-hover disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Rule
              </button>
            </div>

            {autoSwitchRules.length === 0 ? (
              <p className="py-6 text-center text-ink-muted">
                No Auto-Switch rules configured yet. Add a game or app executable above.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {autoSwitchRules.map((rule) => {
                  const presetName =
                    allPresets.find((p) => p.id === rule.presetId)?.name ?? rule.presetId;
                  return (
                    <li
                      key={rule.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-panel px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono-num font-semibold text-ink-primary">
                          {rule.processName}
                        </p>
                        <p className="truncate text-[11px] text-ink-secondary">→ {presetName}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleAutoSwitchRule(rule.id)}
                          className={`rounded px-2 py-1 text-[11px] font-semibold ${
                            rule.enabled ? 'bg-spruce text-white' : 'bg-well text-ink-muted'
                          }`}
                        >
                          {rule.enabled ? 'Active' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeAutoSwitchRule(rule.id)}
                          aria-label={`Delete rule for ${rule.processName}`}
                          className="rounded p-1 text-ink-muted hover:text-[var(--status-danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* TAB 4: TROUBLESHOOT & LOGS */}
        {tab === 'troubleshoot' && (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runAction('perms', fixApoPermissions)}
                className="panel-well flex flex-col items-start gap-1 rounded-lg p-3 text-left hover:border-spruce"
              >
                <span className="font-semibold text-ink-primary">Repair Folder Permissions</span>
                <span className="text-[11px] text-ink-secondary">
                  Grants write access to your user account on Equalizer APO config files.
                </span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runAction('restart', restartAudioService)}
                className="panel-well flex flex-col items-start gap-1 rounded-lg p-3 text-left hover:border-spruce"
              >
                <span className="font-semibold text-ink-primary">
                  Restart Windows Audio Service
                </span>
                <span className="text-[11px] text-ink-secondary">
                  Briefly interrupts active playback (~2s) to reload audio drivers without
                  rebooting.
                </span>
              </button>

              <button
                type="button"
                onClick={onToggleAudibleTest}
                className={`panel-well flex flex-col items-start gap-1 rounded-lg p-3 text-left ${
                  audibleTestActive
                    ? 'border-[var(--status-danger)] bg-[var(--status-danger-bg)]'
                    : 'hover:border-spruce'
                }`}
              >
                <span className="font-semibold text-ink-primary">
                  {audibleTestActive
                    ? 'Stop Audible Verification Test'
                    : 'Run Audible Verification Test'}
                </span>
                <span className="text-[11px] text-ink-secondary">
                  Applies a temporary -12 dB low-pass filter so you can immediately hear if APO is
                  active.
                </span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runAction('logs', exportDiagnosticLogs, false)}
                className="panel-well flex flex-col items-start gap-1 rounded-lg p-3 text-left hover:border-spruce"
              >
                <span className="inline-flex items-center gap-1.5 font-semibold text-ink-primary">
                  <FileText className="h-3.5 w-3.5" />
                  Export Diagnostic Logs
                </span>
                <span className="text-[11px] text-ink-secondary">
                  Opens or exports the EQzer diagnostic log folder for support troubleshooting.
                </span>
              </button>
            </div>

            {/* Live eqzer.txt Preview */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="engraved-label">Live Generated eqzer.txt</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyConfig}
                    className="inline-flex items-center gap-1 rounded border border-hairline bg-panel px-2 py-1 text-[11px] font-medium text-ink-primary hover:bg-well"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedConfig ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadConfig}
                    className="inline-flex items-center gap-1 rounded border border-hairline bg-panel px-2 py-1 text-[11px] font-medium text-ink-primary hover:bg-well"
                  >
                    <Download className="h-3 w-3" />
                    Download
                  </button>
                </div>
              </div>
              <pre className="max-h-44 overflow-auto rounded-lg bg-well p-3 font-mono-num text-[11px] text-ink-primary">
                {configText}
              </pre>
            </div>
          </div>
        )}

        {/* TAB 5: APPLICATION SETTINGS */}
        {tab === 'settings' && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="panel-well space-y-2 rounded-lg p-3">
                <span className="font-semibold text-ink-primary">Appearance Theme</span>
                <div className="flex gap-1.5">
                  {THEMES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTheme(t)}
                      aria-pressed={theme === t}
                      className={`flex-1 rounded py-1.5 text-xs font-semibold capitalize ${
                        theme === t
                          ? 'bg-spruce text-white'
                          : 'border border-hairline bg-panel text-ink-secondary'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel-well space-y-2 rounded-lg p-3">
                <span className="inline-flex items-center gap-1.5 font-semibold text-ink-primary">
                  <Cpu className="h-3.5 w-3.5" />
                  DSP Sample Rate
                </span>
                <select
                  aria-label="DSP sample rate"
                  value={sampleRate}
                  onChange={(e) => setSampleRate(Number(e.target.value) as SampleRateHz)}
                  className="h-8 w-full rounded border border-hairline bg-panel px-2 font-mono-num text-xs text-ink-primary"
                >
                  {SAMPLE_RATES.map((sr) => (
                    <option key={sr} value={sr}>
                      {(sr / 1000).toFixed(sr % 1000 === 0 ? 0 : 1)} kHz
                    </option>
                  ))}
                </select>
              </div>

              <div className="panel-well space-y-2 rounded-lg p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink-primary">
                    Auto-Headroom Safety Margin
                  </span>
                  <span className="font-mono-num font-semibold text-spruce">
                    {safetyMarginDb.toFixed(1)} dB
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Auto headroom safety margin in dB"
                  aria-valuetext={`${safetyMarginDb.toFixed(1)} dB`}
                  min={0.2}
                  max={3.0}
                  step={0.1}
                  value={safetyMarginDb}
                  onChange={(e) => setSafetyMarginDb(parseFloat(e.target.value))}
                  className="eq-range w-full"
                />
                <p className="text-[11px] text-ink-secondary">
                  1.0 dB recommended to avoid Inter-Sample Peaks triggering the Windows 11 limiter.
                </p>
              </div>

              <div className="panel-well space-y-2.5 rounded-lg p-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="setting-close-to-tray" className="cursor-pointer">
                    <span className="block font-semibold text-ink-primary">
                      Close to System Tray
                    </span>
                    <span className="text-[11px] text-ink-secondary">
                      Keep EQzer running quietly when closing the window.
                    </span>
                  </label>
                  <input
                    id="setting-close-to-tray"
                    type="checkbox"
                    checked={closeToTray}
                    onChange={(e) => setCloseToTray(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent-spruce)]"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-hairline pt-2">
                  <label htmlFor="setting-autostart" className="cursor-pointer">
                    <span className="block font-semibold text-ink-primary">Start with Windows</span>
                    <span className="text-[11px] text-ink-secondary">
                      Launch minimized to tray on Windows sign-in.
                    </span>
                  </label>
                  <input
                    id="setting-autostart"
                    type="checkbox"
                    checked={autostart}
                    disabled={busyAction !== null}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAutostart(next);
                      void runAction('autostart', () => setAutostartPreference(next), false).then(
                        (res) => {
                          if (!res.ok) setAutostart(!next);
                        }
                      );
                    }}
                    className="h-4 w-4 accent-[var(--accent-spruce)]"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-hairline pt-3 text-[11px] text-ink-muted">
              <span>EQzer v{__APP_VERSION__} · Zero-Hijack Parametric Equalizer</span>
              <span>MIT License</span>
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
};
