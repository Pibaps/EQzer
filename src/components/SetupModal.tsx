import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ShieldCheck,
  X,
  AlertCircle,
  Upload,
} from 'lucide-react';
import { ApoStatus } from '../types/eq';
import {
  installApoEngine,
  installApoInclude,
  openApoConfigurator,
  removeApoInclude,
} from '../bridge/tauriBridge';

interface SetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  apoStatus: ApoStatus | null;
  onRefreshStatus: () => void;
  apoConfigText: string;
  onImportApoText: (text: string) => void;
}

export const SetupModal: React.FC<SetupModalProps> = ({
  isOpen,
  onClose,
  apoStatus,
  onRefreshStatus,
  apoConfigText,
  onImportApoText,
}) => {
  const [copied, setCopied] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [importDraft, setImportDraft] = useState('');

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(apoConfigText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setActionMsg('Clipboard blocked — use Export .txt instead.');
    }
  };

  const handleDownload = () => {
    const blob = new Blob([apoConfigText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'eqzer.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleHook = async () => {
    const res = await installApoInclude();
    setActionMsg(res.message);
    onRefreshStatus();
  };

  const handleUnhook = async () => {
    const res = await removeApoInclude();
    setActionMsg(res.message);
    onRefreshStatus();
  };

  const handleOneClickInstall = async () => {
    setInstalling(true);
    setActionMsg('Lancement du moteur audio embarqué...');
    const res = await installApoEngine();
    setActionMsg(res.message);
    setInstalling(false);
    onRefreshStatus();
  };

  const handleOpenConfigurator = async () => {
    const res = await openApoConfigurator();
    setActionMsg(res.message);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#131824] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                Windows 11 Zero-Hijack Audio Engine
              </h3>
              <p className="text-xs text-slate-400">
                Built-in native Windows APO bridge — never touches your default output device.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Status Card */}
        <div className="mt-4 rounded-xl border border-white/[0.07] bg-black/25 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {apoStatus?.installed && apoStatus?.hooked ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-400" />
              ) : (
                <AlertCircle className="h-5 w-5 text-amber-300" />
              )}
              <div>
                <p className="text-sm font-medium text-slate-100">
                  {apoStatus?.installed
                    ? apoStatus.hooked
                      ? 'Audio Engine Active (Zero-Hijack)'
                      : 'Audio Engine Ready — Click Connect'
                    : apoStatus?.platform === 'web-preview'
                      ? 'Browser Preview Mode'
                      : 'Audio Engine Not Installed Yet'}
                </p>
                <p className="text-xs text-slate-400">{apoStatus?.message}</p>
              </div>
            </div>

            {apoStatus?.installed ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleOpenConfigurator()}
                  className="rounded-lg bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/[0.15]"
                >
                  Select Devices
                </button>
                {apoStatus.hooked ? (
                  <button
                    type="button"
                    onClick={handleUnhook}
                    className="rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/25"
                  >
                    Unhook Safely
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleHook}
                    className="rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-200 ring-1 ring-emerald-400/40 transition hover:bg-emerald-500/30"
                  >
                    Connect EQzer Safely
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                disabled={installing}
                onClick={() => void handleOneClickInstall()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {installing ? 'Launching...' : 'Install Bundled Audio Engine'}
              </button>
            )}
          </div>
          {actionMsg && (
            <p className="mt-2 rounded-lg bg-white/[0.04] px-3 py-1.5 text-xs text-cyan-200">
              {actionMsg}
            </p>
          )}
        </div>

        {/* Why Zero Hijack */}
        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          {[
            {
              title: 'No Virtual Cables',
              desc: 'Unlike Sonar or Voicemeeter, EQzer never replaces your Windows default speaker/headset.',
            },
            {
              title: 'Hot-Swap Safe',
              desc: 'Unplug your Sony INZONE H9 II or switch to speakers freely — zero broken audio routing.',
            },
            {
              title: 'True Instant ON/OFF',
              desc: 'Toggling OFF writes a pure comment bypass in eqzer.txt. Zero pop, zero latency, zero CPU.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3"
            >
              <p className="text-xs font-semibold text-slate-200">{item.title}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{item.desc}</p>
            </div>
          ))}
        </div>

        {/* Live eqzer.txt Preview */}
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">
              Generated <code className="text-cyan-300">eqzer.txt</code>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 py-1 text-xs text-slate-200 transition hover:bg-white/[0.12]"
              >
                <Copy className="h-3.5 w-3.5" />
                {copied ? 'Copied!' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/20 px-2.5 py-1 text-xs text-indigo-200 ring-1 ring-indigo-400/30 transition hover:bg-indigo-500/30"
              >
                <Download className="h-3.5 w-3.5" />
                Export .txt
              </button>
            </div>
          </div>
          <pre className="max-h-44 overflow-auto rounded-xl border border-white/[0.07] bg-black/40 p-3 font-mono-num text-[11px] leading-relaxed text-slate-300">
            {apoConfigText}
          </pre>
        </div>

        {/* Import AutoEQ / Peace */}
        <div className="mt-5 border-t border-white/[0.06] pt-4">
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
            <Upload className="h-3.5 w-3.5 text-indigo-300" />
            Import AutoEQ / Equalizer APO / Peace Config
          </label>
          <textarea
            value={importDraft}
            onChange={(e) => setImportDraft(e.target.value)}
            placeholder="Paste Filter lines here (e.g. Filter 1: ON PK Fc 1000 Hz Gain +2.5 dB Q 1.41)..."
            rows={3}
            className="w-full rounded-xl border border-white/[0.08] bg-black/30 p-2.5 font-mono-num text-[11px] text-slate-200 placeholder-slate-500 outline-none focus:border-indigo-400/50"
          />
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              disabled={!importDraft.trim()}
              onClick={() => {
                onImportApoText(importDraft);
                setImportDraft('');
                onClose();
              }}
              className="rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Import Bands
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
