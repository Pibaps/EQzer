import React, { useCallback, useRef, useState } from 'react';
import { EqBand, FILTER_TYPE_META, GraphScaleDb } from '../types/eq';
import { clamp, formatFreq } from '../audio/dsp';

interface BandSlidersProps {
  bands: EqBand[];
  masterEnabled: boolean;
  scaleDb: GraphScaleDb;
  selectedBandId: string | null;
  soloBandId: string | null;
  onSelectBand: (bandId: string) => void;
  onBeginDrag: () => void;
  onUpdateBand: (
    bandId: string,
    patch: Partial<Pick<EqBand, 'gain' | 'enabled'>>,
    recordHistory?: boolean
  ) => void;
}

interface FaderColumnProps {
  band: EqBand;
  masterEnabled: boolean;
  scaleDb: GraphScaleDb;
  isSelected: boolean;
  isSolo: boolean;
  onSelectBand: (bandId: string) => void;
  onBeginDrag: () => void;
  onUpdateBand: (
    bandId: string,
    patch: Partial<Pick<EqBand, 'gain' | 'enabled'>>,
    recordHistory?: boolean
  ) => void;
}

const FaderColumn: React.FC<FaderColumnProps> = React.memo(
  ({
    band,
    masterEnabled,
    scaleDb,
    isSelected,
    isSolo,
    onSelectBand,
    onBeginDrag,
    onUpdateBand,
  }) => {
    const trackRef = useRef<HTMLDivElement | null>(null);
    const dragRectRef = useRef<DOMRect | null>(null);
    const [editing, setEditing] = useState(false);
    const [draftVal, setDraftVal] = useState('');

    const usesGain = FILTER_TYPE_META[band.type].usesGain;
    const interactive = masterEnabled && band.enabled && usesGain;

    const applyClientY = useCallback(
      (clientY: number, shiftKey: boolean) => {
        const rect = dragRectRef.current;
        if (!rect || rect.height <= 0) return;
        const ratio = clamp((clientY - rect.top) / rect.height, 0, 1);
        const raw = scaleDb - ratio * 2 * scaleDb;
        const step = shiftKey ? 0.1 : 0.5;
        const snapped = Math.round(raw / step) * step;
        onUpdateBand(band.id, { gain: clamp(snapped, -scaleDb, scaleDb) });
      },
      [band.id, scaleDb, onUpdateBand]
    );

    const pctFromTop = usesGain ? clamp(((scaleDb - band.gain) / (2 * scaleDb)) * 100, 0, 100) : 50;

    const valueColor =
      !band.enabled || !masterEnabled
        ? 'text-ink-muted'
        : band.gain > 0.05
          ? 'text-spruce'
          : band.gain < -0.05
            ? 'text-cut'
            : 'text-ink-secondary';

    const commitDraft = () => {
      const parsed = parseFloat(draftVal.replace(',', '.'));
      if (Number.isFinite(parsed)) {
        onUpdateBand(band.id, { gain: clamp(parsed, -scaleDb, scaleDb) }, true);
      }
      setEditing(false);
    };

    return (
      <div
        className={`flex min-w-[54px] flex-1 flex-col items-center gap-1 rounded-md border px-1 py-1.5 transition-colors ${
          isSelected
            ? 'border-spruce bg-[var(--accent-spruce-soft)]'
            : 'border-hairline bg-panel hover:bg-well/50'
        }`}
      >
        {/* Editable Numeric Readout */}
        {editing ? (
          <input
            type="text"
            inputMode="decimal"
            aria-label={`Edit gain for ${formatFreq(band.freq)} Hz`}
            value={draftVal}
            autoFocus
            onChange={(e) => setDraftVal(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitDraft();
              if (e.key === 'Escape') setEditing(false);
            }}
            className="h-5 w-12 rounded border border-spruce bg-panel px-1 text-center font-mono-num text-[11px] text-ink-primary"
          />
        ) : (
          <button
            type="button"
            disabled={!usesGain}
            onClick={() => {
              onSelectBand(band.id);
              if (usesGain) {
                setDraftVal(band.gain.toFixed(1));
                setEditing(true);
              }
            }}
            title={usesGain ? 'Click to enter exact dB value' : FILTER_TYPE_META[band.type].label}
            className={`h-5 font-mono-num text-[11px] font-semibold ${valueColor}`}
          >
            {usesGain
              ? `${band.gain > 0 ? '+' : ''}${band.gain.toFixed(1)}`
              : FILTER_TYPE_META[band.type].short}
          </button>
        )}

        {/* Precision Pointer-Capture Vertical Fader Track */}
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label={`${formatFreq(band.freq)} Hz fader`}
          aria-valuemin={Number(-scaleDb)}
          aria-valuemax={Number(scaleDb)}
          aria-valuenow={usesGain ? band.gain : 0}
          aria-valuetext={
            usesGain
              ? `${band.gain > 0 ? '+' : ''}${band.gain.toFixed(1)} dB`
              : `${FILTER_TYPE_META[band.type].label}`
          }
          aria-disabled={!interactive}
          className={`relative flex h-16 w-7 touch-none items-center justify-center rounded xl:h-24 ${
            interactive ? 'cursor-ns-resize' : 'cursor-not-allowed opacity-45'
          }`}
          onPointerDown={(e) => {
            onSelectBand(band.id);
            if (!interactive) return;
            onBeginDrag();
            dragRectRef.current = trackRef.current?.getBoundingClientRect() ?? null;
            e.currentTarget.setPointerCapture(e.pointerId);
            applyClientY(e.clientY, e.shiftKey);
          }}
          onPointerMove={(e) => {
            if (!dragRectRef.current || !interactive) return;
            applyClientY(e.clientY, e.shiftKey);
          }}
          onPointerUp={() => {
            dragRectRef.current = null;
          }}
          onPointerCancel={() => {
            dragRectRef.current = null;
          }}
          onDoubleClick={() => {
            if (interactive) onUpdateBand(band.id, { gain: 0 }, true);
          }}
          onWheel={(e) => {
            if (!interactive) return;
            e.preventDefault();
            const step = e.shiftKey ? 0.1 : 0.5;
            const dir = e.deltaY < 0 ? 1 : -1;
            onUpdateBand(band.id, { gain: clamp(band.gain + dir * step, -scaleDb, scaleDb) });
          }}
          onKeyDown={(e) => {
            if (!interactive) return;
            const step = e.shiftKey ? 0.1 : 0.5;
            if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
              e.preventDefault();
              onUpdateBand(band.id, { gain: clamp(band.gain + step, -scaleDb, scaleDb) });
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
              e.preventDefault();
              onUpdateBand(band.id, { gain: clamp(band.gain - step, -scaleDb, scaleDb) });
            } else if (e.key === '0' || e.key === 'Home') {
              e.preventDefault();
              onUpdateBand(band.id, { gain: 0 }, true);
            }
          }}
        >
          {/* Recessed rail */}
          <div className="relative h-full w-1.5 rounded-full bg-well border border-hairline">
            {/* 0 dB center notch */}
            <div className="absolute top-1/2 left-[-3px] right-[-3px] h-[1px] bg-ink-muted/60" />
            {/* Active fill from center */}
            {usesGain && (
              <div
                className={`absolute left-0 right-0 rounded-full ${
                  band.gain >= 0 ? 'bg-spruce' : 'bg-cut'
                }`}
                style={{
                  top: band.gain >= 0 ? `${pctFromTop}%` : '50%',
                  height: `${Math.abs(50 - pctFromTop)}%`,
                }}
              />
            )}
          </div>
          {/* Machined fader cap */}
          <div
            className={`pointer-events-none absolute left-1/2 h-3 w-5 -translate-x-1/2 -translate-y-1/2 rounded-[3px] border shadow-sm ${
              isSolo
                ? 'border-[var(--status-warning)] bg-[var(--status-warning)]'
                : isSelected
                  ? 'border-spruce bg-[var(--bg-elevated)]'
                  : 'border-ink-primary bg-[var(--bg-elevated)]'
            }`}
            style={{ top: `${pctFromTop}%` }}
          />
        </div>

        {/* Band Frequency + Quick Bypass */}
        <button
          type="button"
          onClick={() => {
            onSelectBand(band.id);
          }}
          onDoubleClick={() => onUpdateBand(band.id, { enabled: !band.enabled }, true)}
          title={`${formatFreq(band.freq)} Hz (${FILTER_TYPE_META[band.type].short}${band.channel && band.channel !== 'all' ? ` · ${band.channel}` : ''}) — Double-click to bypass`}
          className={`font-mono-num text-[11px] font-medium ${
            band.enabled ? 'text-ink-primary' : 'text-ink-muted line-through'
          }`}
        >
          {formatFreq(band.freq)}
        </button>
      </div>
    );
  }
);

FaderColumn.displayName = 'FaderColumn';

export const BandSliders: React.FC<BandSlidersProps> = React.memo(
  ({
    bands,
    masterEnabled,
    scaleDb,
    selectedBandId,
    soloBandId,
    onSelectBand,
    onBeginDrag,
    onUpdateBand,
  }) => {
    return (
      <div
        className="flex shrink-0 items-stretch gap-1 overflow-x-auto pb-0.5"
        aria-label="Equalizer band faders"
      >
        {bands.map((band) => (
          <FaderColumn
            key={band.id}
            band={band}
            masterEnabled={masterEnabled}
            scaleDb={scaleDb}
            isSelected={band.id === selectedBandId}
            isSolo={band.id === soloBandId}
            onSelectBand={onSelectBand}
            onBeginDrag={onBeginDrag}
            onUpdateBand={onUpdateBand}
          />
        ))}
      </div>
    );
  }
);

BandSliders.displayName = 'BandSliders';
