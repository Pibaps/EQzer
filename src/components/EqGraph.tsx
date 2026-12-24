import React, { useMemo, useRef, useState } from 'react';
import { EqBand } from '../types/eq';
import {
  MAX_GAIN,
  MIN_GAIN,
  clamp,
  compositeResponseDb,
  formatDb,
  formatFreq,
  freqToX,
  gainToY,
  logspaceFreqs,
  yToGain,
} from '../audio/dsp';

interface EqGraphProps {
  bands: EqBand[];
  enabled: boolean;
  preampDb: number;
  selectedBandId: string | null;
  onSelectBand: (id: string) => void;
  onChangeBandGain: (id: string, gain: number) => void;
}

const GRID_FREQS = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const GRID_DBS = [-12, -6, 0, 6, 12];

export const EqGraph: React.FC<EqGraphProps> = ({
  bands,
  enabled,
  preampDb,
  selectedBandId,
  onSelectBand,
  onChangeBandGain,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);

  const width = 920;
  const height = 270;
  const padLeft = 42;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const { curvePath, fillPath } = useMemo(() => {
    const freqs = logspaceFreqs(200);
    const pts = freqs.map((f) => {
      const db = enabled ? compositeResponseDb(bands, f) : 0;
      const x = padLeft + freqToX(f, plotW);
      const y = padTop + gainToY(db, plotH, MAX_GAIN);
      return { x, y };
    });

    const line = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(' ');
    const zeroY = padTop + gainToY(0, plotH, MAX_GAIN);
    const fill = `${line} L ${pts[pts.length - 1].x.toFixed(2)} ${zeroY.toFixed(2)} L ${pts[0].x.toFixed(2)} ${zeroY.toFixed(2)} Z`;
    return { curvePath: line, fillPath: fill };
  }, [bands, enabled, plotW, plotH]);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingId || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleY = height / rect.height;
    const svgY = (e.clientY - rect.top) * scaleY;
    const rawGain = yToGain(svgY - padTop, plotH, MAX_GAIN);
    const snapped = Math.round(clamp(rawGain, MIN_GAIN, MAX_GAIN) * 2) / 2;
    onChangeBandGain(draggingId, snapped);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingId) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDraggingId(null);
    }
  };

  const activeBand = bands.find((b) => b.id === (draggingId ?? hoverId ?? selectedBandId));
  const zeroY = padTop + gainToY(0, plotH, MAX_GAIN);

  return (
    <div className="relative rounded-2xl border border-white/[0.07] bg-[#111520]/80 p-3 shadow-inner shadow-black/40 backdrop-blur-md">
      <div className="mb-1.5 flex items-center justify-between px-2">
        <div className="flex items-center gap-2.5 text-xs text-slate-400">
          <span className="font-medium tracking-wide text-slate-200 uppercase">
            Frequency Response
          </span>
          <span className="rounded-full bg-white/[0.05] px-2 py-0.5 font-mono-num text-[11px] text-slate-400">
            20 Hz — 20 kHz
          </span>
          {!enabled && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
              Bypassed (Flat)
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono-num">
          {activeBand ? (
            <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-indigo-200">
              {formatFreq(activeBand.freq)} Hz · {formatDb(activeBand.gain)} · Q {activeBand.q.toFixed(2)}
            </span>
          ) : (
            <span className="text-slate-500">Drag nodes to sculpt • Double-click to reset</span>
          )}
          <span className="text-slate-400">
            Preamp:{' '}
            <strong className={preampDb < -0.1 ? 'text-cyan-300' : 'text-slate-200'}>
              {enabled ? formatDb(preampDb) : '0.0 dB'}
            </strong>
          </span>
        </div>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full select-none touch-none"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <defs>
          <linearGradient id="eqCurveStroke" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={enabled ? '#818cf8' : '#64748b'} />
            <stop offset="50%" stopColor={enabled ? '#60a5fa' : '#64748b'} />
            <stop offset="100%" stopColor={enabled ? '#22d3ee' : '#64748b'} />
          </linearGradient>
          <linearGradient id="eqCurveFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={enabled ? '#6366f1' : '#475569'} stopOpacity={enabled ? 0.34 : 0.12} />
            <stop offset="100%" stopColor={enabled ? '#22d3ee' : '#475569'} stopOpacity="0.02" />
          </linearGradient>
          <filter id="glow" x="-20%" y="-40%" width="140%" height="180%">
            <feGaussianBlur stdDeviation="3.5" result="coloredBlur" />
            <feMerge>
              <feMergeNode in="coloredBlur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Horizontal dB grid */}
        {GRID_DBS.map((db) => {
          const y = padTop + gainToY(db, plotH, MAX_GAIN);
          const isZero = db === 0;
          return (
            <g key={db}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke={isZero ? 'rgba(148,163,184,0.34)' : 'rgba(148,163,184,0.09)'}
                strokeWidth={isZero ? 1.2 : 1}
                strokeDasharray={isZero ? undefined : '4 4'}
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-500 text-[10px] font-mono-num"
              >
                {db > 0 ? `+${db}` : db}
              </text>
            </g>
          );
        })}

        {/* Vertical frequency grid */}
        {GRID_FREQS.map((freq) => {
          const x = padLeft + freqToX(freq, plotW);
          return (
            <g key={freq}>
              <line
                x1={x}
                y1={padTop}
                x2={x}
                y2={height - padBottom}
                stroke="rgba(148,163,184,0.07)"
                strokeWidth={1}
              />
              <text
                x={x}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono-num"
              >
                {formatFreq(freq)}
              </text>
            </g>
          );
        })}

        {/* Shaded response fill & glowing curve */}
        <path d={fillPath} fill="url(#eqCurveFill)" className="transition-all duration-150" />
        <path
          d={curvePath}
          fill="none"
          stroke="url(#eqCurveStroke)"
          strokeWidth={enabled ? 2.8 : 1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          filter={enabled ? 'url(#glow)' : undefined}
          className="transition-all duration-150"
        />

        {/* Interactive nodes */}
        {bands.map((band) => {
          const x = padLeft + freqToX(band.freq, plotW);
          const y = padTop + gainToY(enabled && band.enabled ? band.gain : 0, plotH, MAX_GAIN);
          const isSelected = band.id === selectedBandId || band.id === draggingId || band.id === hoverId;

          return (
            <g
              key={band.id}
              style={{ cursor: 'ns-resize' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                svgRef.current?.setPointerCapture(e.pointerId);
                onSelectBand(band.id);
                setDraggingId(band.id);
              }}
              onPointerEnter={() => setHoverId(band.id)}
              onPointerLeave={() => setHoverId(null)}
              onDoubleClick={() => onChangeBandGain(band.id, 0)}
            >
              {/* Vertical guide stem */}
              {isSelected && enabled && (
                <line
                  x1={x}
                  y1={zeroY}
                  x2={x}
                  y2={y}
                  stroke="rgba(129,140,248,0.45)"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                />
              )}
              <circle cx={x} cy={y} r={14} fill="transparent" />
              {isSelected && (
                <circle
                  cx={x}
                  cy={y}
                  r={10}
                  fill="rgba(99,102,241,0.22)"
                  stroke="rgba(129,140,248,0.5)"
                  strokeWidth={1}
                />
              )}
              <circle
                cx={x}
                cy={y}
                r={isSelected ? 5.8 : 4.5}
                fill={enabled ? '#f8fafc' : '#94a3b8'}
                stroke={enabled ? (band.type === 'PK' ? '#6366f1' : '#22d3ee') : '#475569'}
                strokeWidth={2.2}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};
