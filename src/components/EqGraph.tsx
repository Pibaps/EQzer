import React, { useMemo, useRef, useState } from 'react';
import { EqBand } from '../types/eq';
import {
  MAX_GAIN,
  MIN_GAIN,
  clamp,
  computeCurvePoints,
  formatDb,
  formatFreq,
  freqToX,
  gainToY,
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
  const lastTapRef = useRef<{ id: string; time: number } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);

  const width = 920;
  const height = 230;
  const padLeft = 40;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const zeroY = padTop + gainToY(0, plotH, MAX_GAIN);

  const { curvePath, fillPath } = useMemo(() => {
    if (!enabled) {
      const startX = padLeft;
      const endX = padLeft + plotW;
      const flat = `M ${startX.toFixed(2)} ${zeroY.toFixed(2)} L ${endX.toFixed(2)} ${zeroY.toFixed(2)}`;
      return { curvePath: flat, fillPath: '' };
    }

    const samples = computeCurvePoints(bands, 200);
    const pts = samples.map(({ freq, db }) => ({
      x: padLeft + freqToX(freq, plotW),
      y: padTop + gainToY(db, plotH, MAX_GAIN),
    }));

    const line = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(' ');
    const fill = `${line} L ${pts[pts.length - 1].x.toFixed(2)} ${zeroY.toFixed(2)} L ${pts[0].x.toFixed(2)} ${zeroY.toFixed(2)} Z`;
    return { curvePath: line, fillPath: fill };
  }, [bands, enabled, plotW, plotH, zeroY]);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingId || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.height <= 0) return;
    const scaleY = height / rect.height;
    const svgY = (e.clientY - rect.top) * scaleY;
    const rawGain = yToGain(svgY - padTop, plotH, MAX_GAIN);
    const precision = e.shiftKey ? 10 : 2;
    const snapped = Math.round(clamp(rawGain, MIN_GAIN, MAX_GAIN) * precision) / precision;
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

  return (
    <div className="panel-plate rounded-lg p-3">
      {/* Instrument faceplate header */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="engraved-label text-[#181c19]">Frequency Response</span>
          <span className="engraved-label border-l border-[#181c19]/15 pl-2">
            20 Hz — 20 kHz
          </span>
          {!enabled && (
            <span className="rounded-sm border border-[#c94624]/40 bg-[#c94624]/10 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold tracking-wider text-[#c94624] uppercase">
              Bypassed
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 font-mono-num text-[11px]">
          {activeBand ? (
            <span className="rounded-sm border border-[#181c19]/15 bg-[#e1dcd0] px-2 py-0.5 text-[#181c19]">
              {formatFreq(activeBand.freq)} Hz · {formatDb(activeBand.gain)} · Q{' '}
              {activeBand.q.toFixed(2)}
            </span>
          ) : (
            <span className="hidden text-[#727a74] sm:inline">
              Drag nodes to sculpt · Double-click to reset
            </span>
          )}
          <span className="flex items-center gap-1.5 sm:border-l sm:border-[#181c19]/15 sm:pl-2.5">
            <span className="engraved-label">Preamp</span>
            <strong
              className={
                enabled && preampDb < -0.1
                  ? 'font-semibold text-[#1f5c47]'
                  : 'font-semibold text-[#181c19]'
              }
            >
              {enabled ? formatDb(preampDb) : '0.0 dB'}
            </strong>
          </span>
        </div>
      </div>

      {/* Recessed phosphor-slate optical measurement screen */}
      <div className="screen-well overflow-hidden rounded-md">
        <div>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${height}`}
            className="block h-auto w-full select-none touch-none"
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onLostPointerCapture={handlePointerUp}
          >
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
                    stroke={isZero ? '#c94624' : '#2a362f'}
                    strokeOpacity={isZero ? (enabled ? 0.9 : 0.45) : 1}
                    strokeWidth={isZero ? 1.1 : 1}
                    strokeDasharray={isZero ? undefined : '3 3'}
                  />
                  <text
                    x={padLeft - 7}
                    y={y + 3.5}
                    textAnchor="end"
                    fill={isZero ? '#c94624' : '#596b60'}
                    className="font-mono-num text-[10px]"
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
                    stroke="#2a362f"
                    strokeWidth={1}
                  />
                  <text
                    x={x}
                    y={height - 8}
                    textAnchor="middle"
                    fill="#596b60"
                    className="font-mono-num text-[10px]"
                  >
                    {formatFreq(freq)}
                  </text>
                </g>
              );
            })}

            {/* Plot frame border */}
            <rect
              x={padLeft}
              y={padTop}
              width={plotW}
              height={plotH}
              fill="none"
              stroke="#2a362f"
              strokeWidth={1}
            />

            {/* Subtle phosphor fill down to 0 dB line */}
            {enabled && fillPath && (
              <path
                d={fillPath}
                fill="rgba(107, 229, 166, 0.14)"
              />
            )}

            {/* Composite response trace */}
            <path
              d={curvePath}
              fill="none"
              stroke={enabled ? '#6be5a6' : '#637068'}
              strokeWidth={enabled ? 2.2 : 1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Interactive control nodes */}
            {bands.map((band) => {
              const isInteractive = enabled && band.enabled;
              const x = padLeft + freqToX(band.freq, plotW);
              const y = padTop + gainToY(isInteractive ? band.gain : 0, plotH, MAX_GAIN);
              const isSelected =
                band.id === selectedBandId || band.id === draggingId || band.id === hoverId;
              const isShelf = band.type === 'LS' || band.type === 'HS';

              const nodeFill = !isInteractive
                ? '#424e47'
                : isShelf
                  ? '#e2a93b'
                  : '#f4f1ea';
              const nodeStroke = !isInteractive
                ? '#2a362f'
                : isShelf
                  ? '#141916'
                  : '#1f5c47';

              return (
                <g
                  key={band.id}
                  style={{ cursor: isInteractive ? 'ns-resize' : 'pointer' }}
                  onPointerDown={(e) => {
                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                    e.stopPropagation();
                    onSelectBand(band.id);
                    if (!enabled || !band.enabled) return;

                    const now = performance.now();
                    if (
                      lastTapRef.current &&
                      lastTapRef.current.id === band.id &&
                      now - lastTapRef.current.time < 400
                    ) {
                      lastTapRef.current = null;
                      setDraggingId(null);
                      onChangeBandGain(band.id, 0);
                      return;
                    }

                    lastTapRef.current = { id: band.id, time: now };
                    svgRef.current?.setPointerCapture(e.pointerId);
                    setDraggingId(band.id);
                  }}
                  onPointerEnter={() => setHoverId(band.id)}
                  onPointerLeave={() => setHoverId(null)}
                  onDoubleClick={() => {
                    if (!enabled || !band.enabled) return;
                    onChangeBandGain(band.id, 0);
                  }}
                >
                  {/* Vertical hairline stem on active selection */}
                  {isSelected && isInteractive && (
                    <line
                      x1={x}
                      y1={zeroY}
                      x2={x}
                      y2={y}
                      stroke={isShelf ? 'rgba(226, 169, 59, 0.55)' : 'rgba(107, 229, 166, 0.55)'}
                      strokeWidth={1.2}
                      strokeDasharray="2 2"
                      pointerEvents="none"
                    />
                  )}

                  {/* Reticle ring when selected/hovered */}
                  {isSelected && (
                    <circle
                      cx={x}
                      cy={y}
                      r={9.5}
                      fill="none"
                      stroke={isInteractive ? '#6be5a6' : '#637068'}
                      strokeOpacity={0.55}
                      strokeWidth={1}
                      pointerEvents="none"
                    />
                  )}

                  {/* Control node dot */}
                  <circle
                    cx={x}
                    cy={y}
                    r={isSelected ? 5.2 : 4.2}
                    fill={nodeFill}
                    stroke={nodeStroke}
                    strokeWidth={2}
                    pointerEvents="none"
                  />

                  {/* Generous invisible hit target (last in paint order so never occluded) */}
                  <circle cx={x} cy={y} r={14} fill="transparent" />
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
};
