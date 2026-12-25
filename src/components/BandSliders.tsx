import React, { useEffect, useRef } from 'react';
import { EqBand } from '../types/eq';
import { MAX_GAIN, MIN_GAIN, clamp, formatFreq } from '../audio/dsp';

interface BandSlidersProps {
  bands: EqBand[];
  enabled: boolean;
  selectedBandId: string | null;
  onSelectBand: (id: string) => void;
  onChangeGain: (id: string, gain: number) => void;
  onToggleBand: (id: string) => void;
}

const CALIBRATION_TICKS = [12, 6, 0, -6, -12] as const;

interface BandColumnProps {
  band: EqBand;
  enabled: boolean;
  isSelected: boolean;
  isFlexibleRow: boolean;
  onSelectBand: (id: string) => void;
  onChangeGain: (id: string, gain: number) => void;
  onToggleBand: (id: string) => void;
}

const BandColumn: React.FC<BandColumnProps> = ({
  band,
  enabled,
  isSelected,
  isFlexibleRow,
  onSelectBand,
  onChangeGain,
  onToggleBand,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const latestRef = useRef({ band, onChangeGain });
  latestRef.current = { band, onChangeGain };

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const { band: currentBand, onChangeGain: changeGain } = latestRef.current;
      const step = e.shiftKey ? 0.1 : 0.5;
      const delta = e.deltaY < 0 ? step : -step;
      const next = Math.round(clamp(currentBand.gain + delta, MIN_GAIN, MAX_GAIN) * 10) / 10;
      changeGain(currentBand.id, next);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const isActive = enabled && band.enabled;
  const pct = ((clamp(band.gain, MIN_GAIN, MAX_GAIN) - MIN_GAIN) / (MAX_GAIN - MIN_GAIN)) * 100;
  const isBoost = band.gain > 0.05;
  const isCut = band.gain < -0.05;
  const rounded = Math.round(band.gain * 10) / 10;
  const norm = Object.is(rounded, -0) ? 0 : rounded;

  return (
    <div
      onClick={() => onSelectBand(band.id)}
      className={`group flex flex-col items-center rounded-md border px-1 py-2 transition-colors focus-within:border-[#1f5c47] focus-within:ring-2 focus-within:ring-[#1f5c47]/35 ${
        isFlexibleRow ? 'min-w-[54px] flex-1' : ''
      } ${
        isSelected
          ? 'border-[#181c19]/30 bg-[#e8e3d7]'
          : 'border-transparent hover:border-[#181c19]/15 hover:bg-[#ece7dc]/60'
      } ${!isActive ? 'opacity-55' : ''}`}
    >
      {/* Tabular dB readout */}
      <div
        className={`mb-1.5 font-mono-num text-[11px] font-semibold ${
          !isActive
            ? 'text-[#727a74]'
            : isBoost
              ? 'text-[#1f5c47]'
              : isCut
                ? 'text-[#b86e28]'
                : 'text-[#4e5650]'
        }`}
      >
        {norm > 0 ? `+${norm.toFixed(1)}` : norm.toFixed(1)}
      </div>

      {/* Vertical calibrated fader well */}
      <div
        ref={trackRef}
        className="relative flex h-28 w-10 cursor-ns-resize items-center justify-center sm:h-32"
        onDoubleClick={() => onChangeGain(band.id, 0)}
        title="Drag to adjust · Double-click to reset to 0 dB · Scroll wheel (±0.5 dB, Shift ±0.1 dB)"
      >
        {/* Calibrated hairline tick marks (+12, +6, 0, -6, -12) */}
        <div className="pointer-events-none absolute inset-y-0 inset-x-0">
          {CALIBRATION_TICKS.map((tick) => {
            const tickPct = ((tick - MIN_GAIN) / (MAX_GAIN - MIN_GAIN)) * 100;
            const isZero = tick === 0;
            return (
              <div
                key={tick}
                className="absolute right-0.5 left-0.5 flex items-center justify-between"
                style={{ bottom: `${tickPct}%` }}
              >
                <span
                  className={`block h-[1px] ${
                    isZero ? 'w-2.5 bg-[#181c19]/45' : 'w-1.5 bg-[#181c19]/20'
                  }`}
                />
                <span
                  className={`block h-[1px] ${
                    isZero ? 'w-2.5 bg-[#181c19]/45' : 'w-1.5 bg-[#181c19]/20'
                  }`}
                />
              </div>
            );
          })}
        </div>

        {/* Recessed fader slot rail */}
        <div className="relative h-full w-1.5 overflow-hidden rounded-[2px] border border-[#181c19]/15 bg-[#d6d0c2] shadow-[inset_0_1px_2px_rgba(24,28,25,0.18)]">
          {/* Zero-line hairline tick inside rail */}
          <div className="absolute top-1/2 left-0 h-[1px] w-full bg-[#181c19]/45" />

          {/* Active boost/cut fill from 0 dB */}
          {isActive && (
            <div
              className="absolute left-0 w-full"
              style={{
                backgroundColor: isBoost ? '#1f5c47' : '#b86e28',
                bottom: isBoost ? '50%' : `${pct}%`,
                height: `${Math.abs(pct - 50)}%`,
              }}
            />
          )}
        </div>

        {/* Machined alabaster fader cap with center notch */}
        <div
          className={`pointer-events-none absolute left-1/2 flex h-3.5 w-6 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-[2px] border shadow-[0_1px_2px_rgba(24,28,25,0.28)] ${
            isActive
              ? 'border-[#181c19] bg-[#f8f6f0]'
              : 'border-[#181c19]/45 bg-[#e6e2d8]'
          }`}
          style={{ bottom: `${pct}%` }}
        >
          <span
            className="block h-[1px] w-3.5"
            style={{
              backgroundColor: isSelected ? '#c94624' : '#181c19',
            }}
          />
        </div>

        {/* Native accessible vertical range overlay */}
        <input
          type="range"
          aria-label={`${formatFreq(band.freq)} Hz gain`}
          min={MIN_GAIN}
          max={MAX_GAIN}
          step={0.1}
          value={band.gain}
          onFocus={() => onSelectBand(band.id)}
          onChange={(e) => onChangeGain(band.id, parseFloat(e.target.value))}
          className="eq-vertical-range absolute inset-0 h-full w-full opacity-0"
        />
      </div>

      {/* Frequency toggle button */}
      <button
        type="button"
        aria-pressed={band.enabled}
        aria-label={`Toggle ${formatFreq(band.freq)} Hz band`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleBand(band.id);
        }}
        className={`mt-2 rounded-sm px-1.5 py-0.5 font-mono-num text-[11px] font-semibold transition-colors ${
          band.enabled
            ? 'text-[#181c19] hover:bg-[#181c19]/10'
            : 'text-[#727a74] line-through hover:bg-[#181c19]/5'
        }`}
        title="Click to toggle this band on/off"
      >
        {formatFreq(band.freq)}
      </button>

      {/* Filter type micro-tag */}
      <span className="mt-0.5 font-mono-num text-[9px] font-semibold tracking-wider text-[#727a74] uppercase">
        {band.type}
      </span>
    </div>
  );
};

export const BandSliders: React.FC<BandSlidersProps> = ({
  bands,
  enabled,
  selectedBandId,
  onSelectBand,
  onChangeGain,
  onToggleBand,
}) => {
  const isStandardTenBand = bands.length === 10;

  return (
    <div
      className={`panel-plate rounded-lg p-2.5 ${
        isStandardTenBand
          ? 'grid grid-cols-5 gap-1.5 sm:grid-cols-10'
          : 'flex gap-1.5 overflow-x-auto'
      }`}
    >
      {bands.map((band) => (
        <BandColumn
          key={band.id}
          band={band}
          enabled={enabled}
          isSelected={band.id === selectedBandId}
          isFlexibleRow={!isStandardTenBand}
          onSelectBand={onSelectBand}
          onChangeGain={onChangeGain}
          onToggleBand={onToggleBand}
        />
      ))}
    </div>
  );
};
