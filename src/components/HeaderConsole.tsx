import React from 'react';
import { Activity, Copy, Power, Redo2, Scale, Settings2, Speaker, Undo2 } from 'lucide-react';
import { ApoStatus } from '../types/eq';
import { useEqStore } from '../store/useEqStore';
import { useToastStore } from '../hooks/useToast';

interface HeaderConsoleProps {
  apoStatus: ApoStatus | null;
  isLoadingStatus: boolean;
  apoHealthy: boolean;
  syncError: string | null;
  onOpenSetup: () => void;
}

export const HeaderConsole: React.FC<HeaderConsoleProps> = React.memo(
  ({ apoStatus, isLoadingStatus, apoHealthy, syncError, onOpenSetup }) => {
    const masterEnabled = useEqStore((s) => s.masterEnabled);
    const toggleMasterEnabled = useEqStore((s) => s.toggleMasterEnabled);
    const activeSlot = useEqStore((s) => s.activeSlot);
    const setActiveSlot = useEqStore((s) => s.setActiveSlot);
    const copyActiveSlotToOther = useEqStore((s) => s.copyActiveSlotToOther);
    const loudnessMatch = useEqStore((s) => s.loudnessMatch);
    const setLoudnessMatch = useEqStore((s) => s.setLoudnessMatch);
    const selectedDeviceSelector = useEqStore((s) => s.selectedDeviceSelector);
    const setSelectedDeviceSelector = useEqStore((s) => s.setSelectedDeviceSelector);
    const canUndo = useEqStore((s) => s.past.length > 0);
    const canRedo = useEqStore((s) => s.future.length > 0);
    const undo = useEqStore((s) => s.undo);
    const redo = useEqStore((s) => s.redo);

    const statusTone = isLoadingStatus
      ? 'border-hairline bg-well text-ink-secondary'
      : syncError
        ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
        : apoStatus?.platform === 'web-preview'
          ? 'border-hairline bg-well text-ink-secondary'
          : apoHealthy
            ? 'border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok)]'
            : 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning)]';

    const statusLabel = isLoadingStatus
      ? 'Checking Audio Engine…'
      : syncError
        ? 'Sync Error'
        : apoStatus?.platform === 'web-preview'
          ? 'Preview Mode'
          : apoStatus?.platform === 'unsupported-os'
            ? 'Windows Required'
            : apoHealthy
              ? 'Audio Engine Connected'
              : 'Setup Required';

    const deviceOptions = apoStatus?.devices ?? [];

    return (
      <header className="panel-plate flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2">
        {/* Left: Master Bypass + A/B Comparison + Undo/Redo */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleMasterEnabled}
            aria-pressed={masterEnabled}
            title="Toggle Master EQ (Space)"
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
              masterEnabled
                ? 'bg-spruce text-white hover:bg-spruce-hover'
                : 'border border-hairline bg-well text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            <span>{masterEnabled ? 'EQ ON' : 'BYPASSED'}</span>
          </button>

          {/* A/B Slot Switcher */}
          <div className="flex items-center rounded-md border border-hairline bg-well p-0.5">
            <button
              type="button"
              onClick={() => setActiveSlot('A')}
              aria-pressed={activeSlot === 'A'}
              title="Switch to Slot A (A)"
              className={`h-7 rounded px-2.5 font-mono-num text-xs font-semibold transition-colors ${
                activeSlot === 'A'
                  ? 'bg-spruce text-white'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              A
            </button>
            <button
              type="button"
              onClick={() => setActiveSlot('B')}
              aria-pressed={activeSlot === 'B'}
              title="Switch to Slot B (B)"
              className={`h-7 rounded px-2.5 font-mono-num text-xs font-semibold transition-colors ${
                activeSlot === 'B'
                  ? 'bg-spruce text-white'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              B
            </button>
            <button
              type="button"
              onClick={() => {
                copyActiveSlotToOther();
                useToastStore
                  .getState()
                  .pushToast(`Copied Slot ${activeSlot} to Slot ${activeSlot === 'A' ? 'B' : 'A'}`);
              }}
              title={`Copy Slot ${activeSlot} to Slot ${activeSlot === 'A' ? 'B' : 'A'}`}
              aria-label={`Copy Slot ${activeSlot} to Slot ${activeSlot === 'A' ? 'B' : 'A'}`}
              className="flex h-7 items-center gap-1 rounded px-2 text-xs text-ink-secondary hover:bg-panel hover:text-ink-primary"
            >
              <Copy className="h-3 w-3" />
              <span className="hidden xl:inline">
                {activeSlot}→{activeSlot === 'A' ? 'B' : 'A'}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setLoudnessMatch(!loudnessMatch)}
            aria-pressed={loudnessMatch}
            title="Match perceived loudness between Slot A and Slot B during audition"
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
              loudnessMatch
                ? 'border-spruce bg-[var(--accent-spruce-soft)] text-spruce'
                : 'border-hairline bg-panel text-ink-secondary hover:bg-well hover:text-ink-primary'
            }`}
          >
            <Scale className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Loudness Match</span>
          </button>

          {/* Undo / Redo */}
          <div className="flex items-center gap-0.5 rounded-md border border-hairline bg-well p-0.5">
            <button
              type="button"
              onClick={() => {
                if (undo()) useToastStore.getState().pushToast('Undid last change');
              }}
              disabled={!canUndo}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="flex h-7 w-7 items-center justify-center rounded text-ink-secondary hover:bg-panel hover:text-ink-primary disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (redo()) useToastStore.getState().pushToast('Redid change');
              }}
              disabled={!canRedo}
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
              className="flex h-7 w-7 items-center justify-center rounded text-ink-secondary hover:bg-panel hover:text-ink-primary disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Right: Target Device + Audio Engine Status */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-md border border-hairline bg-well px-2 py-1">
            <Speaker className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
            <label htmlFor="target-device-select" className="sr-only">
              Target audio output device
            </label>
            <select
              id="target-device-select"
              value={selectedDeviceSelector}
              onChange={(e) => setSelectedDeviceSelector(e.target.value)}
              className="max-w-[180px] bg-transparent text-xs font-medium text-ink-primary"
            >
              <option value="all">All Output Devices</option>
              {selectedDeviceSelector !== 'all' &&
                !deviceOptions.some((d) => d.apoSelector === selectedDeviceSelector) && (
                  <option value={selectedDeviceSelector}>
                    {selectedDeviceSelector} (Disconnected)
                  </option>
                )}
              {deviceOptions.map((dev) => (
                <option key={dev.id} value={dev.apoSelector}>
                  {dev.name}
                  {dev.isDefault ? ' (Default)' : ''}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={onOpenSetup}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors hover:opacity-90 ${statusTone}`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>{statusLabel}</span>
            <Settings2 className="h-3.5 w-3.5 opacity-75" />
          </button>
        </div>
      </header>
    );
  }
);

HeaderConsole.displayName = 'HeaderConsole';
