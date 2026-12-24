import React from 'react';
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

export const BandSliders: React.FC<BandSlidersProps> = ({
  bands,
  enabled,
  selectedBandId,
  onSelectBand,
  onChangeGain,
  onToggleBand,
}) => {
  const handleWheel = (band: EqBand, e: React.WheelEvent) => {
    e.preventDefault();
    const step = e.shiftKey ? 0.1 : 0.5;
    const delta = e.deltaY < 0 ? step : -step;
    const next = Math.round(clamp(band.gain + delta, MIN_GAIN, MAX_GAIN) * 10) / 10;
    onChangeGain(band.id, next);
  };

  return (
    <div className="grid grid-cols-5 gap-2 rounded-2xl border border-white/[0.07] bg-[#111520]/80 p-3.5 backdrop-blur-md sm:grid-cols-10">
      {bands.map((band) => {
        const isSelected = band.id === selectedBandId;
        const pct = ((band.gain - MIN_GAIN) / (MAX_GAIN - MIN_GAIN)) * 100;
        const isBoost = band.gain > 0.05;
        const isCut = band.gain < -0.05;

        return (
          <div
            key={band.id}
            onClick={() => onSelectBand(band.id)}
            onWheel={(e) => handleWheel(band, e)}
            className={`group flex flex-col items-center rounded-xl border px-1.5 py-2.5 transition-all ${
              isSelected
                ? 'border-indigo-400/50 bg-indigo-500/[0.08]'
                : 'border-transparent hover:border-white/[0.08] hover:bg-white/[0.03]'
            } ${!enabled || !band.enabled ? 'opacity-55' : ''}`}
          >
            {/* dB Readout */}
            <div
              className={`mb-2 font-mono-num text-[11px] font-medium ${
                isBoost
                  ? 'text-cyan-300'
                  : isCut
                    ? 'text-indigo-300'
                    : 'text-slate-500'
              }`}
            >
              {band.gain > 0 ? `+${band.gain.toFixed(1)}` : band.gain.toFixed(1)}
            </div>

            {/* Vertical Track */}
            <div
              className="relative flex h-36 w-8 cursor-ns-resize items-center justify-center"
              onDoubleClick={() => onChangeGain(band.id, 0)}
              title="Drag to adjust • Double-click to reset to 0 dB • Scroll wheel for fine tuning"
            >
              {/* Rail */}
              <div className="relative h-full w-1.5 overflow-hidden rounded-full bg-slate-800/90">
                {/* Zero tick */}
                <div className="absolute top-1/2 left-0 h-[1px] w-full bg-slate-500/70" />
                {/* Active fill from 0 dB */}
                {enabled && band.enabled && (
                  <div
                    className={`absolute left-0 w-full rounded-full transition-all duration-75 ${
                      isBoost
                        ? 'bg-gradient-to-t from-indigo-500 to-cyan-400'
                        : 'bg-gradient-to-b from-indigo-500 to-violet-400'
                    }`}
                    style={{
                      bottom: isBoost ? '50%' : `${pct}%`,
                      height: `${Math.abs(pct - 50)}%`,
                    }}
                  />
                )}
              </div>

              {/* Visible thumb */}
              <div
                className={`pointer-events-none absolute left-1/2 h-3.5 w-5 -translate-x-1/2 translate-y-1/2 rounded-md border shadow-md transition-transform group-hover:scale-105 ${
                  enabled && band.enabled
                    ? 'border-indigo-300/80 bg-slate-100 shadow-indigo-500/30'
                    : 'border-slate-500 bg-slate-400'
                }`}
                style={{ bottom: `${pct}%` }}
              />

              {/* Accessible invisible rotated range input */}
              <input
                type="range"
                aria-label={`${formatFreq(band.freq)} Hz gain`}
                min={MIN_GAIN}
                max={MAX_GAIN}
                step={0.5}
                value={band.gain}
                onChange={(e) => onChangeGain(band.id, parseFloat(e.target.value))}
                className="absolute h-8 w-36 -rotate-90 cursor-ns-resize opacity-0"
              />
            </div>

            {/* Frequency label */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleBand(band.id);
              }}
              className={`mt-2.5 rounded-md px-1.5 py-0.5 font-mono-num text-[11px] font-semibold transition-colors ${
                band.enabled
                  ? 'text-slate-200 hover:bg-white/10'
                  : 'text-slate-500 line-through hover:bg-white/5'
              }`}
              title="Click to toggle this band on/off"
            >
              {formatFreq(band.freq)}
            </button>

            {/* Filter type micro-tag */}
            <span className="mt-0.5 text-[9px] font-medium tracking-wider text-slate-500 uppercase">
              {band.type}
            </span>
          </div>
        );
      })}
    </div>
  );
};
