import React, { useEffect, useRef } from 'react';
import {
  Activity,
  AudioLines,
  FileAudio,
  Pause,
  Play,
  Radio,
  Square,
  Volume2,
  Waves,
} from 'lucide-react';
import { AuditionEngine, AuditionMode, FilePlaybackState } from '../audio/auditionEngine';
import { PREAMP_MAX_DB, PREAMP_MIN_DB } from '../types/eq';
import { formatDb, formatFreq } from '../audio/dsp';

interface SignalGeneratorBarProps {
  autoPreamp: boolean;
  effectivePreampDb: number;
  channelBalanceDb: number;
  mode: AuditionMode;
  volume: number;
  sineFreq: number;
  fileState: FilePlaybackState;
  bypassWebAudioEq: boolean;
  engineRef: React.RefObject<AuditionEngine | null>;
  onBeginDrag?: () => void;
  onToggleAutoPreamp: (enabled: boolean) => void;
  onChangeManualPreamp: (db: number) => void;
  onChangeBalance: (db: number) => void;
  onToggleSource: (source: Exclude<AuditionMode, 'off' | 'file'>) => void;
  onPlayFile: (file: File) => void;
  onToggleFilePause: () => void;
  onSeekFile: (sec: number) => void;
  onStop: () => void;
  onChangeVolume: (vol: number) => void;
  onChangeSineFreq: (freq: number) => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const SignalGeneratorBar: React.FC<SignalGeneratorBarProps> = React.memo(
  ({
    autoPreamp,
    effectivePreampDb,
    channelBalanceDb,
    mode,
    volume,
    sineFreq,
    fileState,
    bypassWebAudioEq,
    engineRef,
    onBeginDrag,
    onToggleAutoPreamp,
    onChangeManualPreamp,
    onChangeBalance,
    onToggleSource,
    onPlayFile,
    onToggleFilePause,
    onSeekFile,
    onStop,
    onChangeVolume,
    onChangeSineFreq,
  }) => {
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const vuFillRef = useRef<HTMLDivElement | null>(null);

    // Zero-rerender 60fps VU meter updated directly via DOM ref, paused when hidden in tray
    useEffect(() => {
      const fillEl = vuFillRef.current;
      if (mode === 'off') {
        if (fillEl) {
          fillEl.style.width = '0%';
          fillEl.style.backgroundColor = 'var(--accent-spruce)';
        }
        return;
      }
      let raf = 0;
      const tick = () => {
        if (!document.hidden && engineRef.current && vuFillRef.current) {
          const vuDb = engineRef.current.getPeakLevelDb();
          const vuPct = Math.max(0, Math.min(100, ((vuDb + 60) / 60) * 100));
          vuFillRef.current.style.width = `${vuPct.toFixed(1)}%`;
          vuFillRef.current.style.backgroundColor =
            vuDb > -0.5 ? 'var(--status-danger)' : 'var(--accent-spruce)';
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(raf);
    }, [mode, engineRef]);

    return (
      <div className="panel-plate flex shrink-0 flex-col gap-1.5 rounded-lg px-2.5 py-1.5">
        {/* Row 1: Preamp Headroom + L/R Balance */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="engraved-label">Preamp</span>
            <button
              type="button"
              onClick={() => onToggleAutoPreamp(!autoPreamp)}
              aria-pressed={autoPreamp}
              title="Automatically calculate anti-clipping preamp headroom"
              className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                autoPreamp
                  ? 'bg-spruce text-white'
                  : 'border border-hairline bg-well text-ink-secondary hover:text-ink-primary'
              }`}
            >
              Auto Headroom
            </button>
            <input
              type="range"
              aria-label="Preamp gain"
              aria-valuetext={formatDb(effectivePreampDb)}
              min={PREAMP_MIN_DB}
              max={PREAMP_MAX_DB}
              step={0.5}
              value={effectivePreampDb}
              onPointerDown={() => onBeginDrag?.()}
              onChange={(e) => onChangeManualPreamp(parseFloat(e.target.value))}
              className="eq-range w-28"
            />
            <span className="w-16 font-mono-num text-xs font-semibold text-ink-primary">
              {formatDb(effectivePreampDb)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="engraved-label">Balance</span>
            <input
              type="range"
              aria-label="Left Right channel balance"
              aria-valuetext={
                Math.abs(channelBalanceDb) < 0.05
                  ? 'Center'
                  : channelBalanceDb < 0
                    ? `Left ${Math.abs(channelBalanceDb).toFixed(1)} dB`
                    : `Right ${channelBalanceDb.toFixed(1)} dB`
              }
              min={-6}
              max={6}
              step={0.5}
              value={channelBalanceDb}
              onPointerDown={() => onBeginDrag?.()}
              onChange={(e) => onChangeBalance(parseFloat(e.target.value))}
              onDoubleClick={() => {
                onBeginDrag?.();
                onChangeBalance(0);
              }}
              className="eq-range w-20"
            />
            <span className="w-12 font-mono-num text-[11px] text-ink-secondary">
              {Math.abs(channelBalanceDb) < 0.05
                ? 'C'
                : channelBalanceDb < 0
                  ? `L${Math.abs(channelBalanceDb).toFixed(1)}`
                  : `R${channelBalanceDb.toFixed(1)}`}
            </span>
          </div>
        </div>

        {/* Row 2: Unified Signal Generator & File Audition Transport */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="engraved-label mr-1">Signal</span>

            <button
              type="button"
              onClick={() => onToggleSource('pink')}
              aria-pressed={mode === 'pink'}
              className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium ${
                mode === 'pink'
                  ? 'bg-spruce text-white'
                  : 'border border-hairline bg-well text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <AudioLines className="h-3.5 w-3.5" />
              Pink
            </button>

            <button
              type="button"
              onClick={() => onToggleSource('white')}
              aria-pressed={mode === 'white'}
              className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium ${
                mode === 'white'
                  ? 'bg-spruce text-white'
                  : 'border border-hairline bg-well text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              White
            </button>

            <button
              type="button"
              onClick={() => onToggleSource('sine')}
              aria-pressed={mode === 'sine'}
              className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium ${
                mode === 'sine'
                  ? 'bg-spruce text-white'
                  : 'border border-hairline bg-well text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <Waves className="h-3.5 w-3.5" />
              Sine
            </button>

            <button
              type="button"
              onClick={() => onToggleSource('sweep')}
              aria-pressed={mode === 'sweep'}
              className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium ${
                mode === 'sweep'
                  ? 'bg-spruce text-white'
                  : 'border border-hairline bg-well text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Sweep
            </button>

            <button
              type="button"
              onClick={() => onToggleSource('chord')}
              aria-pressed={mode === 'chord'}
              className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium ${
                mode === 'chord'
                  ? 'bg-spruce text-white'
                  : 'border border-hairline bg-well text-ink-secondary hover:text-ink-primary'
              }`}
            >
              Chord
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onPlayFile(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium ${
                mode === 'file'
                  ? 'bg-spruce text-white'
                  : 'border border-hairline bg-well text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <FileAudio className="h-3.5 w-3.5" />
              {mode === 'file' && fileState.fileName ? 'Change File' : 'Audio File'}
            </button>

            {mode !== 'off' && (
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop signal generator"
                className="inline-flex h-7 items-center gap-1 rounded border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-2 text-xs font-semibold text-[var(--status-danger)]"
              >
                <Square className="h-3 w-3" />
                Stop
              </button>
            )}
          </div>

          {/* Right: Sine Freq / File Transport + Volume + VU Meter */}
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'sine' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="range"
                  aria-label="Sine tone frequency"
                  aria-valuetext={`${formatFreq(sineFreq)} Hz`}
                  min={20}
                  max={16000}
                  step={1}
                  value={sineFreq}
                  onChange={(e) => onChangeSineFreq(parseFloat(e.target.value))}
                  className="eq-range w-24"
                />
                <span className="w-14 font-mono-num text-[11px] text-ink-primary">
                  {formatFreq(sineFreq)} Hz
                </span>
              </div>
            )}

            {mode === 'file' && fileState.fileName && (
              <div className="flex items-center gap-1.5 rounded border border-hairline bg-well px-2 py-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={onToggleFilePause}
                  aria-label={fileState.paused ? 'Play audio file' : 'Pause audio file'}
                  className="text-ink-primary hover:text-spruce"
                >
                  {fileState.paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                </button>
                <span className="max-w-[110px] truncate font-medium text-ink-primary">
                  {fileState.fileName}
                </span>
                <input
                  type="range"
                  aria-label="Audio file position"
                  min={0}
                  max={Math.max(1, fileState.duration)}
                  step={0.5}
                  value={fileState.currentTime}
                  onChange={(e) => onSeekFile(parseFloat(e.target.value))}
                  className="eq-range w-16"
                />
                <span className="font-mono-num text-ink-muted">
                  {formatTime(fileState.currentTime)}/{formatTime(fileState.duration)}
                </span>
              </div>
            )}

            {/* Live VU Meter */}
            <div
              className="flex items-center gap-1"
              title={
                bypassWebAudioEq
                  ? 'Direct signal into Windows Equalizer APO (zero double-EQ)'
                  : 'Web Audio preview signal meter'
              }
            >
              <div className="h-2 w-14 overflow-hidden rounded-full bg-well border border-hairline">
                <div
                  ref={vuFillRef}
                  className="h-full transition-[width] duration-75"
                  style={{ width: '0%', backgroundColor: 'var(--accent-spruce)' }}
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <Volume2 className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              <input
                type="range"
                aria-label="Signal generator volume"
                aria-valuetext={`${Math.round(volume * 100)} percent`}
                min={0}
                max={1}
                step={0.02}
                value={volume}
                onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
                className="eq-range w-20"
              />
            </div>
          </div>
        </div>
      </div>
    );
  }
);

SignalGeneratorBar.displayName = 'SignalGeneratorBar';
