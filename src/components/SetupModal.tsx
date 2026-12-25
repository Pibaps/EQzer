import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Upload,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import { ApoStatus } from '../types/eq';
import {
  fixApoPermissions,
  installApoEngine,
  installApoInclude,
  openApoConfigurator,
  openSoundSettings,
  removeApoInclude,
  restartAudioService,
} from '../bridge/tauriBridge';

interface SetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  apoStatus: ApoStatus | null;
  syncError: string | null;
  deviceMismatch: boolean;
  selectedDeviceSelector: string;
  onSelectDevice: (selector: string) => void;
  onRefreshStatus: (autoConnect?: boolean) => void;
  apoConfigText: string;
  onImportApoText: (text: string) => boolean;
  eqTestActive: boolean;
  onToggleEqTest: () => void;
}

export const SetupModal: React.FC<SetupModalProps> = ({
  isOpen,
  onClose,
  apoStatus,
  syncError,
  deviceMismatch,
  selectedDeviceSelector,
  onSelectDevice,
  onRefreshStatus,
  apoConfigText,
  onImportApoText,
  eqTestActive,
  onToggleEqTest,
}) => {
  const [copied, setCopied] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [importDraft, setImportDraft] = useState('');
  const copiedTimerRef = useRef<number | null>(null);

  // Reset transient feedback on open & support Escape key to close
  useEffect(() => {
    if (!isOpen) return;
    setActionMsg(null);
    setImportError(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const runAction = async (
    key: string,
    pendingMsg: string,
    fn: () => Promise<{ ok: boolean; message: string }>,
    refreshAutoConnect = false
  ) => {
    setBusyAction(key);
    setActionMsg({ ok: true, text: pendingMsg });
    try {
      const res = await fn();
      setActionMsg({ ok: res.ok, text: res.message });
      onRefreshStatus(refreshAutoConnect);
    } catch (err) {
      setActionMsg({ ok: false, text: String(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(apoConfigText);
      setCopied(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copiedTimerRef.current = null;
      }, 1800);
    } catch {
      setActionMsg({ ok: false, text: 'Clipboard blocked — use Export .txt instead.' });
    }
  };

  const handleDownload = () => {
    const blob = new Blob([apoConfigText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'eqzer.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const warnings = apoStatus?.warnings ?? [];
  const devices = apoStatus?.devices ?? [];
  const isHealthy =
    Boolean(apoStatus?.installed) &&
    Boolean(apoStatus?.hooked) &&
    Boolean(apoStatus?.configWritable) &&
    !syncError &&
    !deviceMismatch &&
    warnings.length === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141916]/65 p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Windows 11 Audio Engine & Diagnostics"
        className="panel-plate max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl p-4 sm:p-6 text-[#181c19]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#181c19]/12 pb-4">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                isHealthy
                  ? 'border-[#1f5c47]/35 bg-[#1f5c47]/12 text-[#1f5c47]'
                  : 'border-[#c94624]/35 bg-[#c94624]/12 text-[#c94624]'
              }`}
            >
              {isHealthy ? (
                <ShieldCheck className="h-5 w-5" />
              ) : (
                <ShieldAlert className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <p className="engraved-label">SYSTEM BRIDGE & DIAGNOSTICS</p>
              <h3 className="truncate text-base font-bold tracking-tight text-[#181c19]">
                Windows 11 Zero-Hijack Audio Engine
              </h3>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onRefreshStatus(false)}
              title="Re-scan Equalizer APO & Windows audio devices"
              className="inline-flex items-center gap-1 rounded-md border border-[#181c19]/15 bg-[#eae6dc] px-2.5 py-1.5 font-mono-num text-[11px] font-medium text-[#181c19] transition hover:bg-[#e1dcd0]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Scan
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close setup dialog"
              className="rounded-md p-1.5 text-[#4e5650] transition hover:bg-[#181c19]/10 hover:text-[#181c19]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Live Sync Error Banner */}
        {syncError && (
          <div className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-[#c94624]/40 bg-[#c94624]/10 p-3.5">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#c94624]" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#9c3216]">Sync Error — EQ Not Being Written</p>
                <p className="mt-0.5 break-words font-mono-num text-[11px] text-[#7a2611]">
                  {syncError}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  'perms',
                  'Requesting administrator permission to fix Equalizer APO folder ACLs...',
                  fixApoPermissions
                )
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#c94624] px-3 py-1.5 text-xs font-semibold text-[#f4f1ea] transition hover:bg-[#ad3a1c] disabled:opacity-50"
            >
              <Wrench className="h-3.5 w-3.5" />
              Fix Permissions (Admin)
            </button>
          </div>
        )}

        {/* Device Selector Mismatch Banner */}
        {deviceMismatch && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[#c94624]/40 bg-[#c94624]/10 p-3 text-xs text-[#8f2d14]">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#c94624]" />
              <span>
                Target <strong className="font-mono-num">&quot;{selectedDeviceSelector}&quot;</strong>{' '}
                does not match any active Windows playback device — Equalizer APO will ignore your EQ.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectDevice('all')}
              className="shrink-0 rounded-md bg-[#c94624] px-2.5 py-1 text-[11px] font-semibold text-[#f4f1ea] hover:bg-[#ad3a1c]"
            >
              Switch to All Devices
            </button>
          </div>
        )}

        {/* Warnings from Windows Registry Diagnostics */}
        {warnings.length > 0 && (
          <div className="mt-3 space-y-2">
            {warnings.map((w, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2.5 rounded-lg border border-[#b86e28]/40 bg-[#b86e28]/10 px-3.5 py-2.5 text-xs text-[#693e14]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#b86e28]" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Engine Status & Recovery Controls */}
        <div className="panel-well mt-4 rounded-lg p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              {isHealthy ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#1f5c47]" />
              ) : (
                <AlertTriangle className="h-5 w-5 shrink-0 text-[#c94624]" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#181c19]">
                  {apoStatus?.installed
                    ? apoStatus.hooked
                      ? isHealthy
                        ? 'Audio Engine Active & Verified'
                        : 'Connected — Action Required Below'
                      : 'Audio Engine Found — Click Connect'
                    : apoStatus?.platform === 'web-preview'
                      ? 'Browser Preview Mode'
                      : 'Equalizer APO Not Installed Yet'}
                </p>
                <p className="text-xs text-[#4e5650]">{apoStatus?.message}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!apoStatus?.installed ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runAction(
                      'install',
                      'Launching bundled Equalizer APO installer...',
                      installApoEngine
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#1f5c47] px-3 py-1.5 text-xs font-semibold text-[#f4f1ea] transition hover:bg-[#174736] disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {busyAction === 'install' ? 'Launching...' : 'Install Audio Engine'}
                </button>
              ) : (
                <>
                  {apoStatus.hooked ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void runAction('unhook', 'Unhooking EQzer from config.txt...', removeApoInclude, false)
                      }
                      className="rounded-md border border-[#c94624]/35 bg-[#c94624]/10 px-3 py-1.5 text-xs font-semibold text-[#9c3216] transition hover:bg-[#c94624]/20 disabled:opacity-50"
                    >
                      Unhook Safely
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void runAction('hook', 'Connecting EQzer safely to config.txt...', installApoInclude, false)
                      }
                      className="rounded-md bg-[#1f5c47] px-3 py-1.5 text-xs font-semibold text-[#f4f1ea] transition hover:bg-[#174736] disabled:opacity-50"
                    >
                      Connect EQzer Safely
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* 1-Click Windows 11 Recovery Toolbar */}
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#181c19]/10 pt-3">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  'configurator',
                  'Opening Equalizer APO Device Selector...',
                  openApoConfigurator
                )
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-[#181c19]/18 bg-[#f4f1ea] px-2.5 py-1.5 text-xs font-medium text-[#181c19] transition hover:border-[#1f5c47] hover:text-[#1f5c47] disabled:opacity-50"
            >
              <Sliders className="h-3.5 w-3.5" />
              1. Open Device Selector
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  'restart',
                  'Restarting Windows Audio Services (AudioEndpointBuilder + Audiosrv)...',
                  restartAudioService
                )
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-[#181c19]/18 bg-[#f4f1ea] px-2.5 py-1.5 text-xs font-medium text-[#181c19] transition hover:border-[#1f5c47] hover:text-[#1f5c47] disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              2. Restart Audio Service (No Reboot)
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  'perms',
                  'Updating config folder permissions...',
                  fixApoPermissions
                )
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-[#181c19]/18 bg-[#f4f1ea] px-2.5 py-1.5 text-xs font-medium text-[#181c19] transition hover:border-[#1f5c47] hover:text-[#1f5c47] disabled:opacity-50"
            >
              <Wrench className="h-3.5 w-3.5" />
              Fix Permissions
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  'sound',
                  'Opening Windows 11 Sound Settings...',
                  openSoundSettings
                )
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-[#181c19]/18 bg-[#f4f1ea] px-2.5 py-1.5 text-xs font-medium text-[#181c19] transition hover:border-[#1f5c47] hover:text-[#1f5c47] disabled:opacity-50"
            >
              <Settings className="h-3.5 w-3.5" />
              Windows Sound Settings
            </button>

            <button
              type="button"
              onClick={onToggleEqTest}
              className={`sm:ml-auto inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                eqTestActive
                  ? 'bg-[#c94624] text-[#f4f1ea]'
                  : 'border border-[#1f5c47]/35 bg-[#1f5c47]/10 text-[#1f5c47] hover:bg-[#1f5c47]/20'
              }`}
              title="Applies an unmistakable -15 dB telephone filter so you can immediately hear whether Equalizer APO is processing your audio"
            >
              <Volume2 className="h-3.5 w-3.5" />
              {eqTestActive ? 'Stop Audible EQ Test' : 'Test If EQ Works'}
            </button>
          </div>

          {actionMsg && (
            <p
              role="status"
              aria-live="polite"
              className={`mt-2.5 rounded-md border px-3 py-1.5 font-mono-num text-[11px] ${
                actionMsg.ok
                  ? 'border-[#1f5c47]/30 bg-[#1f5c47]/10 text-[#144030]'
                  : 'border-[#c94624]/35 bg-[#c94624]/10 text-[#9c3216]'
              }`}
            >
              {actionMsg.text}
            </p>
          )}
        </div>

        {/* Active Windows Playback Devices — Cards on mobile (< sm), Table on sm+ */}
        {devices.length > 0 && (
          <div className="mt-4">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="engraved-label">
                ACTIVE PLAYBACK ENDPOINTS ({devices.length})
              </span>
              <span className="font-mono-num text-[11px] text-[#4e5650]">
                APO Active: <strong>{apoStatus?.apoActiveDeviceCount ?? 0}</strong> / {devices.length}
              </span>
            </div>

            {/* Mobile stacked cards (prevents horizontal overflow at 390px) */}
            <div className="space-y-2 sm:hidden">
              {devices.map((dev) => {
                const selector = dev.apoSelector || dev.name;
                const isTargeted =
                  selectedDeviceSelector.toLowerCase() === selector.toLowerCase();
                return (
                  <div
                    key={dev.id}
                    className="rounded-lg border border-[#181c19]/14 bg-[#f8f6f0] p-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 flex-1 break-words font-semibold text-[#181c19]">
                        {dev.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectDevice(isTargeted ? 'all' : selector)}
                        className={`shrink-0 rounded px-2 py-0.5 font-mono-num text-[10px] font-semibold transition ${
                          isTargeted
                            ? 'bg-[#1f5c47] text-[#f4f1ea]'
                            : 'border border-[#181c19]/18 bg-[#eae6dc] text-[#181c19]'
                        }`}
                      >
                        {isTargeted ? 'Targeted' : 'Target Only'}
                      </button>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono-num text-[10px]">
                      <span>
                        APO:{' '}
                        <strong
                          className={
                            dev.apoInstalled
                              ? dev.apoMode === 'LFX/GFX'
                                ? 'text-[#7c4916]'
                                : 'text-[#1f5c47]'
                              : 'text-[#9c3216]'
                          }
                        >
                          {dev.apoInstalled ? dev.apoMode : 'Not enabled'}
                        </strong>
                      </span>
                      <span className="text-[#727a74]">·</span>
                      <span>
                        Enhancements:{' '}
                        <strong
                          className={
                            dev.enhancementsDisabled ? 'text-[#c94624]' : 'text-[#1f5c47]'
                          }
                        >
                          {dev.enhancementsDisabled ? 'DISABLED' : 'Enabled'}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop/tablet table */}
            <div className="hidden overflow-x-auto rounded-lg border border-[#181c19]/14 bg-[#f8f6f0] sm:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#181c19]/10 bg-[#eae6dc]/70 font-mono-num text-[10px] uppercase text-[#4e5650]">
                  <tr>
                    <th className="px-3 py-2">Device</th>
                    <th className="px-3 py-2">APO Hook</th>
                    <th className="px-3 py-2">Win11 Enhancements</th>
                    <th className="px-3 py-2 text-right">Target</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#181c19]/8">
                  {devices.map((dev) => {
                    const selector = dev.apoSelector || dev.name;
                    const isTargeted =
                      selectedDeviceSelector.toLowerCase() === selector.toLowerCase();
                    return (
                      <tr key={dev.id} className="hover:bg-[#eae6dc]/45">
                        <td className="max-w-[240px] truncate px-3 py-2 font-medium text-[#181c19]">
                          {dev.name}
                        </td>
                        <td className="px-3 py-2 font-mono-num text-[11px]">
                          {dev.apoInstalled ? (
                            <span
                              className={`inline-flex rounded px-1.5 py-0.5 font-semibold ${
                                dev.apoMode === 'LFX/GFX'
                                  ? 'bg-[#b86e28]/15 text-[#7c4916]'
                                  : 'bg-[#1f5c47]/15 text-[#1f5c47]'
                              }`}
                            >
                              {dev.apoMode}
                            </span>
                          ) : (
                            <span className="inline-flex rounded bg-[#c94624]/12 px-1.5 py-0.5 font-semibold text-[#9c3216]">
                              {dev.apoMode === 'Not installed' ? 'Not enabled' : dev.apoMode}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono-num text-[11px]">
                          {dev.enhancementsDisabled ? (
                            <span className="font-semibold text-[#c94624]">DISABLED</span>
                          ) : (
                            <span className="text-[#1f5c47]">Enabled</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => onSelectDevice(isTargeted ? 'all' : selector)}
                            className={`rounded px-2 py-0.5 font-mono-num text-[10px] font-semibold transition ${
                              isTargeted
                                ? 'bg-[#1f5c47] text-[#f4f1ea]'
                                : 'border border-[#181c19]/18 bg-[#eae6dc] text-[#181c19] hover:border-[#1f5c47]'
                            }`}
                          >
                            {isTargeted ? 'Targeted' : 'Target Only'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Windows 11 Checklist */}
        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          {[
            {
              title: '1. Device Selector (SFX/EFX)',
              desc: 'Check your headset/speakers in Device Selector. On Windows 11, open Troubleshooting Options and try "Install as SFX/EFX" if EQ has no effect.',
            },
            {
              title: '2. Audio Enhancements ON',
              desc: 'In Windows Sound Settings → your device → Audio enhancements MUST be enabled, and Spatial Sound (Windows Sonic / Dolby) OFF.',
            },
            {
              title: '3. Zero Reboot Needed',
              desc: 'Click "Restart Audio Service" after changing devices, then click "Test If EQ Works" while playing music to verify instantly.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-lg border border-[#181c19]/12 bg-[#f8f6f0] p-3"
            >
              <p className="text-xs font-bold text-[#181c19]">{item.title}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-[#4e5650]">{item.desc}</p>
            </div>
          ))}
        </div>

        {/* Live eqzer.txt Preview */}
        <div className="mt-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#181c19]">
              Generated <code className="font-mono-num text-[#1f5c47]">eqzer.txt</code>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1 rounded-md border border-[#181c19]/18 bg-[#eae6dc] px-2.5 py-1 text-xs font-medium text-[#181c19] transition hover:bg-[#e1dcd0]"
              >
                <Copy className="h-3.5 w-3.5" />
                {copied ? 'Copied!' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1 rounded-md bg-[#181c19] px-2.5 py-1 text-xs font-medium text-[#f4f1ea] transition hover:bg-[#1f5c47]"
              >
                <Download className="h-3.5 w-3.5" />
                Export .txt
              </button>
            </div>
          </div>
          <pre className="screen-well max-h-40 overflow-auto rounded-lg p-3 font-mono-num text-[11px] leading-relaxed text-[#b9d4c4]">
            {apoConfigText}
          </pre>
        </div>

        {/* Import AutoEQ / Peace */}
        <div className="mt-5 border-t border-[#181c19]/12 pt-4">
          <label
            htmlFor="apo-import-textarea"
            className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#181c19]"
          >
            <Upload className="h-3.5 w-3.5 text-[#1f5c47]" />
            Import AutoEQ / Equalizer APO / Peace Config
          </label>
          <textarea
            id="apo-import-textarea"
            value={importDraft}
            onChange={(e) => {
              setImportDraft(e.target.value);
              if (importError) setImportError(null);
            }}
            placeholder="Paste Filter lines here (e.g. Filter 1: ON PK Fc 1000 Hz Gain +2.5 dB Q 1.41)..."
            rows={3}
            className="panel-well w-full rounded-lg p-2.5 font-mono-num text-[11px] text-[#181c19] placeholder-[#727a74] outline-none focus:border-[#1f5c47]"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            {importError ? (
              <p
                role="alert"
                className="text-xs font-medium text-[#c94624]"
              >
                {importError}
              </p>
            ) : (
              <span />
            )}
            <button
              type="button"
              disabled={!importDraft.trim()}
              onClick={() => {
                const ok = onImportApoText(importDraft);
                if (ok) {
                  setImportDraft('');
                  setImportError(null);
                  onClose();
                } else {
                  setImportError('No valid Equalizer APO Filter lines found in pasted text.');
                }
              }}
              className="rounded-md bg-[#1f5c47] px-3 py-1.5 text-xs font-semibold text-[#f4f1ea] transition hover:bg-[#174736] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Import Bands
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
