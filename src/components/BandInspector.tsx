import React, { useEffect, useRef, useState } from 'react';
import { Headphones, Power, Trash2 } from 'lucide-react';
import {
  ChannelTarget,
  EqBand,
  FILTER_TYPE_META,
  FilterType,
  MAX_FREQ,
  MAX_GAIN,
  MAX_Q,
  MIN_FREQ,
  MIN_GAIN,
  MIN_Q,
} from '../types/eq';

interface BandInspectorProps {
  band: EqBand | null;
  bandIndex: number;
  totalBands: number;
  isSolo: boolean;
  onUpdate: (
    bandId: string,
    patch: Partial<Pick<EqBand, 'freq' | 'gain' | 'q' | 'type' | 'enabled' | 'channel'>>,
    recordHistory?: boolean
  ) => void;
  onToggleSolo: (bandId: string) => void;
  onRemove: (bandId: string) => void;
}

const FILTER_TYPES: FilterType[] = ['PK', 'LS', 'HS', 'HP', 'LP', 'NO', 'BP', 'AP'];
const CHANNELS: ChannelTarget[] = ['all', 'L', 'R'];

function parseNumericDraft(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized || normalized === '-' || normalized === '+' || normalized === '.') return null;
  const val = Number(normalized);
  return Number.isFinite(val) ? val : null;
}

/**
 * Precision numeric parametric inspector for the currently selected band:
 * Freq (Hz), Gain (dB), Q factor, Filter Type, L/R Channel routing, Solo, Bypass, and Delete.
 * Uses local draft buffers so typing multi-digit values (e.g., "1000") never clamps mid-keystroke
 * and records a single pre-edit Undo snapshot per focus session.
 */
export const BandInspector: React.FC<BandInspectorProps> = React.memo(
  ({ band, bandIndex, totalBands, isSolo, onUpdate, onToggleSolo, onRemove }) => {
    const [focusedField, setFocusedField] = useState<'freq' | 'gain' | 'q' | null>(null);
    const [freqDraft, setFreqDraft] = useState('');
    const [gainDraft, setGainDraft] = useState('');
    const [qDraft, setQDraft] = useState('');
    const historyRecordedRef = useRef(false);

    const bandId = band?.id ?? '';
    const bandFreq = band?.freq ?? 1000;
    const bandGain = band?.gain ?? 0;
    const bandQ = band?.q ?? 1.41;

    useEffect(() => {
      if (focusedField !== 'freq') setFreqDraft(String(bandFreq));
    }, [bandId, bandFreq, focusedField]);

    useEffect(() => {
      if (focusedField !== 'gain') setGainDraft(String(bandGain));
    }, [bandId, bandGain, focusedField]);

    useEffect(() => {
      if (focusedField !== 'q') setQDraft(String(bandQ));
    }, [bandId, bandQ, focusedField]);

    if (!band) return null;
    const usesGain = FILTER_TYPE_META[band.type].usesGain;

    const applyNumericPatch = (patch: Partial<Pick<EqBand, 'freq' | 'gain' | 'q'>>) => {
      const shouldRecord = !historyRecordedRef.current;
      if (shouldRecord) historyRecordedRef.current = true;
      onUpdate(band.id, patch, shouldRecord);
    };

    const commitFreq = () => {
      const v = parseNumericDraft(freqDraft);
      if (v !== null && v !== band.freq) {
        applyNumericPatch({ freq: v });
      } else {
        setFreqDraft(String(band.freq));
      }
    };

    const commitGain = () => {
      const v = parseNumericDraft(gainDraft);
      if (v !== null && v !== band.gain) {
        applyNumericPatch({ gain: v });
      } else {
        setGainDraft(String(band.gain));
      }
    };

    const commitQ = () => {
      const v = parseNumericDraft(qDraft);
      if (v !== null && v !== band.q) {
        applyNumericPatch({ q: v });
      } else {
        setQDraft(String(band.q));
      }
    };

    return (
      <div
        className="panel-well flex shrink-0 flex-wrap items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-xs"
        aria-label="Selected band parametric controls"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono-num text-[11px] font-semibold text-ink-secondary">
            B{bandIndex + 1}
          </span>

          {/* Filter Type */}
          <label className="flex items-center gap-1">
            <span className="sr-only">Type</span>
            <select
              aria-label="Filter type"
              value={band.type}
              onChange={(e) => onUpdate(band.id, { type: e.target.value as FilterType }, true)}
              className="h-7 rounded border border-hairline bg-panel px-1.5 font-mono-num text-xs text-ink-primary"
            >
              {FILTER_TYPES.map((ft) => (
                <option key={ft} value={ft}>
                  {FILTER_TYPE_META[ft].short}
                </option>
              ))}
            </select>
          </label>

          {/* Frequency Hz */}
          <label className="flex items-center gap-1">
            <span className="text-[11px] text-ink-muted">Hz</span>
            <input
              type="number"
              aria-label="Band frequency in Hz"
              min={MIN_FREQ}
              max={MAX_FREQ}
              step={band.freq >= 1000 ? 10 : 1}
              value={focusedField === 'freq' ? freqDraft : band.freq}
              onFocus={() => {
                historyRecordedRef.current = false;
                setFocusedField('freq');
                setFreqDraft(String(band.freq));
              }}
              onChange={(e) => {
                const raw = e.target.value;
                setFreqDraft(raw);
                const v = parseNumericDraft(raw);
                // Live preview only when value is already inside valid audible range (avoids mid-keystroke clamping)
                if (v !== null && v >= MIN_FREQ && v <= MAX_FREQ) {
                  applyNumericPatch({ freq: v });
                }
              }}
              onBlur={() => {
                commitFreq();
                setFocusedField(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitFreq();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setFreqDraft(String(band.freq));
                  e.currentTarget.blur();
                }
              }}
              className="h-7 w-[74px] rounded border border-hairline bg-panel px-1.5 font-mono-num text-xs text-ink-primary"
            />
          </label>

          {/* Gain dB */}
          <label className="flex items-center gap-1">
            <span className="text-[11px] text-ink-muted">dB</span>
            <input
              type="number"
              aria-label="Band gain in dB"
              disabled={!usesGain}
              min={MIN_GAIN}
              max={MAX_GAIN}
              step={0.1}
              value={usesGain ? (focusedField === 'gain' ? gainDraft : band.gain) : 0}
              onFocus={() => {
                historyRecordedRef.current = false;
                setFocusedField('gain');
                setGainDraft(String(band.gain));
              }}
              onChange={(e) => {
                const raw = e.target.value;
                setGainDraft(raw);
                const v = parseNumericDraft(raw);
                if (v !== null && v >= MIN_GAIN && v <= MAX_GAIN) {
                  applyNumericPatch({ gain: v });
                }
              }}
              onBlur={() => {
                commitGain();
                setFocusedField(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitGain();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setGainDraft(String(band.gain));
                  e.currentTarget.blur();
                }
              }}
              className="h-7 w-[64px] rounded border border-hairline bg-panel px-1.5 font-mono-num text-xs text-ink-primary disabled:opacity-45"
            />
          </label>

          {/* Q Factor */}
          <label className="flex items-center gap-1">
            <span className="text-[11px] text-ink-muted">Q</span>
            <input
              type="number"
              aria-label="Band Q factor"
              min={MIN_Q}
              max={MAX_Q}
              step={0.05}
              value={focusedField === 'q' ? qDraft : band.q}
              onFocus={() => {
                historyRecordedRef.current = false;
                setFocusedField('q');
                setQDraft(String(band.q));
              }}
              onChange={(e) => {
                const raw = e.target.value;
                setQDraft(raw);
                const v = parseNumericDraft(raw);
                if (v !== null && v >= MIN_Q && v <= MAX_Q) {
                  applyNumericPatch({ q: v });
                }
              }}
              onBlur={() => {
                commitQ();
                setFocusedField(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitQ();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setQDraft(String(band.q));
                  e.currentTarget.blur();
                }
              }}
              className="h-7 w-[66px] rounded border border-hairline bg-panel px-1.5 font-mono-num text-xs text-ink-primary"
            />
          </label>

          {/* Channel L / R / All */}
          <div className="flex items-center rounded border border-hairline bg-panel p-0.5">
            {CHANNELS.map((ch) => {
              const active = (band.channel ?? 'all') === ch;
              return (
                <button
                  key={ch}
                  type="button"
                  onClick={() => onUpdate(band.id, { channel: ch }, true)}
                  aria-pressed={active}
                  title={`Apply band to ${ch === 'all' ? 'Stereo (L+R)' : ch === 'L' ? 'Left channel only' : 'Right channel only'}`}
                  className={`h-6 rounded px-1.5 font-mono-num text-[11px] font-semibold ${
                    active ? 'bg-spruce text-white' : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {ch === 'all' ? 'L+R' : ch}
                </button>
              );
            })}
          </div>
        </div>

        {/* Band Actions: Solo, Bypass, Delete */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onToggleSolo(band.id)}
            aria-pressed={isSolo}
            title="Solo this frequency band during audition"
            className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[11px] font-semibold ${
              isSolo
                ? 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                : 'border-hairline bg-panel text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Headphones className="h-3 w-3" />
            Solo
          </button>

          <button
            type="button"
            onClick={() => onUpdate(band.id, { enabled: !band.enabled }, true)}
            aria-pressed={band.enabled}
            title={band.enabled ? 'Bypass this band' : 'Enable this band'}
            className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[11px] font-semibold ${
              band.enabled
                ? 'border-hairline bg-panel text-ink-primary hover:bg-well'
                : 'border-hairline bg-well text-ink-muted'
            }`}
          >
            <Power className="h-3 w-3" />
            {band.enabled ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            onClick={() => onRemove(band.id)}
            disabled={totalBands <= 1}
            aria-label="Delete selected band"
            title="Delete selected band"
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-hairline bg-panel text-ink-secondary hover:border-[var(--status-danger-border)] hover:text-[var(--status-danger)] disabled:opacity-35"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }
);

BandInspector.displayName = 'BandInspector';
