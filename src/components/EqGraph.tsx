import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Plus } from 'lucide-react';
import {
  EqBand,
  FILTER_TYPE_META,
  GraphScaleDb,
  MAX_BANDS,
  MAX_FREQ,
  MIN_FREQ,
  MIN_Q,
  MAX_Q,
} from '../types/eq';
import {
  clamp,
  computeBandCurvePoints,
  computeCurvePoints,
  detectClippingRisk,
  formatDb,
  formatFreq,
  freqToX,
  gainToY,
  hasStereoSplitBands,
  xToFreq,
  yToGain,
} from '../audio/dsp';
import { AuditionEngine } from '../audio/auditionEngine';

interface EqGraphProps {
  bands: EqBand[];
  masterEnabled: boolean;
  effectivePreampDb: number;
  scaleDb: GraphScaleDb;
  sampleRate: number;
  selectedBandId: string | null;
  soloBandId: string | null;
  auditionEngineRef: React.RefObject<AuditionEngine | null>;
  isAuditionPlaying: boolean;
  onSelectBand: (bandId: string) => void;
  onChangeScale: (scale: GraphScaleDb) => void;
  onBeginDrag: () => void;
  onUpdateBand: (
    bandId: string,
    patch: Partial<Pick<EqBand, 'freq' | 'gain' | 'q'>>,
    recordHistory?: boolean
  ) => void;
  onAddBand: (freq: number, gain: number) => void;
  onRemoveBand: (bandId: string) => void;
}

const GRID_FREQS = [20, 31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000, 20000];
const SCALE_OPTIONS: GraphScaleDb[] = [6, 12, 18, 24];
const PAD = { top: 16, right: 18, bottom: 26, left: 46 };

function getGridDbs(scale: GraphScaleDb): number[] {
  if (scale === 6) return [-6, -3, 0, 3, 6];
  if (scale === 12) return [-12, -6, 0, 6, 12];
  if (scale === 18) return [-18, -12, -6, 0, 6, 12, 18];
  return [-24, -12, 0, 12, 24];
}

export const EqGraph: React.FC<EqGraphProps> = React.memo(
  ({
    bands,
    masterEnabled,
    effectivePreampDb,
    scaleDb,
    sampleRate,
    selectedBandId,
    soloBandId,
    auditionEngineRef,
    isAuditionPlaying,
    onSelectBand,
    onChangeScale,
    onBeginDrag,
    onUpdateBand,
    onAddBand,
    onRemoveBand,
  }) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const rtaPathRef = useRef<SVGPathElement | null>(null);
    const [size, setSize] = useState({ width: 760, height: 230 });
    const [hoveredId, setHoveredId] = useState<string | null>(null);
    const [draggingId, setDraggingId] = useState<string | null>(null);

    // Cached rect & RAF throttling for zero-reflow 60fps dragging
    const dragRectRef = useRef<DOMRect | null>(null);
    const rafRef = useRef<number | null>(null);
    const pendingDragRef = useRef<{ bandId: string; freq: number; gain: number } | null>(null);

    useEffect(() => {
      const el = containerRef.current;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const obs = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const w = Math.max(320, Math.round(entry.contentRect.width));
        const h = Math.max(110, Math.round(entry.contentRect.height));
        setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      });
      obs.observe(el);
      return () => obs.disconnect();
    }, []);

    const plotW = Math.max(100, size.width - PAD.left - PAD.right);
    const plotH = Math.max(80, size.height - PAD.top - PAD.bottom);
    const zeroY = PAD.top + gainToY(0, plotH, scaleDb);

    // Live RTA FFT spectrum animation when AuditionEngine is playing (paused when window hidden in tray)
    useEffect(() => {
      if (!isAuditionPlaying) {
        if (rtaPathRef.current) rtaPathRef.current.setAttribute('d', '');
        return;
      }
      let frameId = 0;
      const tick = () => {
        if (!document.hidden) {
          const engine = auditionEngineRef.current;
          const pathEl = rtaPathRef.current;
          if (engine && pathEl) {
            const data = engine.getFrequencyData();
            if (data) {
              const { bins, sampleRate: sr } = data;
              const binHz = sr / (bins.length * 2);
              const parts: string[] = [];
              const numPts = 72;
              for (let i = 0; i < numPts; i++) {
                const t = i / (numPts - 1);
                const f = Math.pow(
                  10,
                  Math.log10(MIN_FREQ) + t * (Math.log10(MAX_FREQ) - Math.log10(MIN_FREQ))
                );
                const binIdx = clamp(Math.round(f / binHz), 0, bins.length - 1);
                const db = clamp(bins[binIdx] ?? -100, -100, 0);
                const norm = (db + 100) / 100; // 0..1
                const x = PAD.left + freqToX(f, plotW);
                const y = PAD.top + plotH - norm * plotH;
                parts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
              }
              const bottomY = (PAD.top + plotH).toFixed(1);
              const leftX = PAD.left.toFixed(1);
              const rightX = (PAD.left + plotW).toFixed(1);
              pathEl.setAttribute(
                'd',
                `${parts.join(' ')} L${rightX},${bottomY} L${leftX},${bottomY} Z`
              );
            }
          }
        }
        frameId = requestAnimationFrame(tick);
      };
      frameId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(frameId);
    }, [isAuditionPlaying, auditionEngineRef, plotW, plotH]);

    const stereoSplit = useMemo(() => hasStereoSplitBands(bands), [bands]);

    const curvePoints = useMemo(
      () => computeCurvePoints(bands, 200, sampleRate, stereoSplit ? 'L' : undefined),
      [bands, sampleRate, stereoSplit]
    );

    const rightCurvePoints = useMemo(
      () => (stereoSplit ? computeCurvePoints(bands, 200, sampleRate, 'R') : null),
      [bands, sampleRate, stereoSplit]
    );

    const { compositePath, areaPath, postPreampPath, rightCompositePath } = useMemo(() => {
      if (curvePoints.length === 0) {
        return { compositePath: '', areaPath: '', postPreampPath: '', rightCompositePath: '' };
      }
      const pts = curvePoints.map((pt) => {
        const x = PAD.left + freqToX(pt.freq, plotW);
        const y = PAD.top + gainToY(masterEnabled ? pt.db : 0, plotH, scaleDb);
        return { x, y };
      });
      const line = pts
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ');
      const area = `${line} L${pts[pts.length - 1].x.toFixed(1)},${zeroY.toFixed(1)} L${pts[0].x.toFixed(1)},${zeroY.toFixed(1)} Z`;

      const postPts = curvePoints.map((pt) => {
        const x = PAD.left + freqToX(pt.freq, plotW);
        const y = PAD.top + gainToY(masterEnabled ? pt.db + effectivePreampDb : 0, plotH, scaleDb);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      });
      const postLine = postPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p}`).join(' ');

      let rightLine = '';
      if (rightCurvePoints && rightCurvePoints.length > 0) {
        rightLine = rightCurvePoints
          .map((pt, idx) => {
            const x = PAD.left + freqToX(pt.freq, plotW);
            const y = PAD.top + gainToY(masterEnabled ? pt.db : 0, plotH, scaleDb);
            return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ');
      }

      return {
        compositePath: line,
        areaPath: area,
        postPreampPath: postLine,
        rightCompositePath: rightLine,
      };
    }, [
      curvePoints,
      rightCurvePoints,
      masterEnabled,
      effectivePreampDb,
      plotW,
      plotH,
      scaleDb,
      zeroY,
    ]);

    // Individual translucent curve for hovered or selected band
    const focusBand = useMemo(() => {
      const targetId = draggingId ?? hoveredId ?? selectedBandId;
      return bands.find((b) => b.id === targetId) ?? null;
    }, [bands, draggingId, hoveredId, selectedBandId]);

    const focusBandPath = useMemo(() => {
      if (!focusBand || !masterEnabled) return '';
      const pts = computeBandCurvePoints(focusBand, 140, sampleRate);
      const line = pts
        .map((pt, idx) => {
          const x = PAD.left + freqToX(pt.freq, plotW);
          const y = PAD.top + gainToY(pt.db, plotH, scaleDb);
          return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
      return `${line} L${(PAD.left + plotW).toFixed(1)},${zeroY.toFixed(1)} L${PAD.left.toFixed(1)},${zeroY.toFixed(1)} Z`;
    }, [focusBand, masterEnabled, sampleRate, plotW, plotH, scaleDb, zeroY]);

    const clipping = useMemo(
      () =>
        masterEnabled
          ? detectClippingRisk(bands, effectivePreampDb, sampleRate)
          : { isClipping: false, peakAfterPreampDb: 0 },
      [bands, effectivePreampDb, masterEnabled, sampleRate]
    );

    const gridDbs = useMemo(() => getGridDbs(scaleDb), [scaleDb]);

    const flushPendingDrag = useCallback(() => {
      const pending = pendingDragRef.current;
      pendingDragRef.current = null;
      if (!pending) return;
      const band = bands.find((b) => b.id === pending.bandId);
      const usesGain = band ? FILTER_TYPE_META[band.type].usesGain : true;
      onUpdateBand(
        pending.bandId,
        usesGain ? { freq: pending.freq, gain: pending.gain } : { freq: pending.freq },
        false
      );
    }, [bands, onUpdateBand]);

    const handlePointerMove = useCallback(
      (e: React.PointerEvent<SVGSVGElement>) => {
        if (!draggingId || !dragRectRef.current) return;
        const rect = dragRectRef.current;
        const relX = e.clientX - rect.left - PAD.left;
        const relY = e.clientY - rect.top - PAD.top;

        const rawFreq = xToFreq(relX, plotW);
        const rawGain = yToGain(relY, plotH, scaleDb);

        const step = e.shiftKey ? 0.1 : 0.5;
        const snappedGain = Math.round(rawGain / step) * step;
        const snappedFreq =
          rawFreq >= 1000
            ? Math.round(rawFreq / (e.shiftKey ? 10 : 50)) * (e.shiftKey ? 10 : 50)
            : rawFreq >= 100
              ? Math.round(rawFreq / (e.shiftKey ? 1 : 5)) * (e.shiftKey ? 1 : 5)
              : Math.round(rawFreq * 2) / 2;

        pendingDragRef.current = {
          bandId: draggingId,
          freq: clamp(snappedFreq, MIN_FREQ, MAX_FREQ),
          gain: clamp(snappedGain, -scaleDb, scaleDb),
        };

        if (rafRef.current === null) {
          rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            flushPendingDrag();
          });
        }
      },
      [draggingId, plotW, plotH, scaleDb, flushPendingDrag]
    );

    const endDrag = useCallback(() => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      flushPendingDrag();
      setDraggingId(null);
      dragRectRef.current = null;
    }, [flushPendingDrag]);

    const handleCanvasDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
      if ((e.target as Element).closest('[data-band-node="true"]')) return;
      if (!svgRef.current || bands.length >= MAX_BANDS) return;
      const rect = svgRef.current.getBoundingClientRect();
      const relX = e.clientX - rect.left - PAD.left;
      const relY = e.clientY - rect.top - PAD.top;
      if (relX < 0 || relX > plotW || relY < 0 || relY > plotH) return;
      const freq = Math.round(xToFreq(relX, plotW));
      const gain = Math.round(yToGain(relY, plotH, scaleDb) * 2) / 2;
      onAddBand(freq, gain);
    };

    const handleNodeWheel = (e: React.WheelEvent<SVGGElement>, band: EqBand) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 1.12 : 0.89;
      const nextQ = clamp(Math.round(band.q * delta * 100) / 100, MIN_Q, MAX_Q);
      onUpdateBand(band.id, { q: nextQ }, false);
    };

    const handleNodeKeyDown = (e: React.KeyboardEvent<SVGGElement>, band: EqBand) => {
      const gainStep = e.shiftKey ? 0.1 : 0.5;
      const freqFactor = e.shiftKey ? 1.01 : 1.05;
      const usesGain = FILTER_TYPE_META[band.type].usesGain;
      if (e.key === 'ArrowUp' && usesGain) {
        e.preventDefault();
        onUpdateBand(band.id, { gain: band.gain + gainStep }, true);
      } else if (e.key === 'ArrowDown' && usesGain) {
        e.preventDefault();
        onUpdateBand(band.id, { gain: band.gain - gainStep }, true);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onUpdateBand(band.id, { freq: band.freq * freqFactor }, true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onUpdateBand(band.id, { freq: band.freq / freqFactor }, true);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        onUpdateBand(band.id, { q: band.q * 1.1 }, true);
      } else if (e.key === '-') {
        e.preventDefault();
        onUpdateBand(band.id, { q: band.q / 1.1 }, true);
      } else if (e.key === '0' && usesGain) {
        e.preventDefault();
        onUpdateBand(band.id, { gain: 0 }, true);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (bands.length > 1) onRemoveBand(band.id);
      }
    };

    return (
      <section
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden"
        aria-label="Parametric frequency response graph"
      >
        {/* Compact Graph Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2 text-xs">
            <span className="engraved-label">Frequency Response</span>
            <span className="font-mono-num text-[11px] text-ink-muted">
              {(sampleRate / 1000).toFixed(sampleRate % 1000 === 0 ? 0 : 1)} kHz · {bands.length}{' '}
              bands
              {stereoSplit ? ' · L/R Split' : ''}
            </span>
            {clipping.isClipping && (
              <span
                role="alert"
                className="inline-flex items-center gap-1 rounded bg-[var(--status-danger-bg)] px-2 py-0.5 font-mono-num text-[11px] font-semibold text-[var(--status-danger)]"
              >
                <AlertTriangle className="h-3 w-3" />
                Clip risk ({formatDb(clipping.peakAfterPreampDb)})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden text-[11px] text-ink-muted xl:inline">
              Drag X/Y · Wheel Q · Shift fine · Double-click canvas to add
            </span>
            <div className="flex items-center rounded border border-hairline bg-well p-0.5">
              {SCALE_OPTIONS.map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => onChangeScale(sc)}
                  aria-pressed={scaleDb === sc}
                  className={`rounded px-1.5 py-0.5 font-mono-num text-[11px] font-medium ${
                    scaleDb === sc
                      ? 'bg-spruce text-white'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  ±{sc}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onAddBand(1000, 0)}
              disabled={bands.length >= MAX_BANDS}
              title="Add parametric band"
              className="inline-flex h-6 items-center gap-1 rounded border border-hairline bg-panel px-2 text-[11px] font-semibold text-ink-primary hover:bg-well disabled:opacity-40"
            >
              <Plus className="h-3 w-3" />
              Band
            </button>
          </div>
        </div>

        {/* Dynamic ResizeObserver SVG Acoustic Screen */}
        <div
          ref={containerRef}
          className="screen-well relative min-h-[110px] flex-1 overflow-hidden rounded-lg"
        >
          <svg
            ref={svgRef}
            width={size.width}
            height={size.height}
            role="img"
            aria-label="Interactive parametric equalizer curve"
            className="block h-full w-full touch-none select-none"
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDoubleClick={handleCanvasDoubleClick}
          >
            <defs>
              <linearGradient id="eqCurveFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#6be5a6" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#6be5a6" stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id="eqBandFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f0a854" stopOpacity="0.25" />
                <stop offset="100%" stopColor="#f0a854" stopOpacity="0.03" />
              </linearGradient>
            </defs>

            {/* Clipping headroom warning band above 0 dB */}
            {clipping.isClipping && (
              <rect
                x={PAD.left}
                y={PAD.top}
                width={plotW}
                height={Math.max(0, zeroY - PAD.top)}
                fill="#ff6b4a"
                fillOpacity="0.06"
              />
            )}

            {/* Vertical frequency grid */}
            {GRID_FREQS.map((freq) => {
              const x = PAD.left + freqToX(freq, plotW);
              const showLabel = !(freq === 20000 && plotW < 680);
              return (
                <g key={freq}>
                  <line
                    x1={x}
                    y1={PAD.top}
                    x2={x}
                    y2={PAD.top + plotH}
                    stroke="#95ab9e"
                    strokeOpacity={freq === 1000 ? 0.25 : 0.12}
                    strokeWidth={1}
                  />
                  {showLabel && (
                    <text
                      x={x}
                      y={size.height - 8}
                      textAnchor="middle"
                      fill="#95ab9e"
                      fontSize={11}
                      className="font-mono-num"
                    >
                      {formatFreq(freq)}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Horizontal dB grid */}
            {gridDbs.map((db) => {
              const y = PAD.top + gainToY(db, plotH, scaleDb);
              const isZero = db === 0;
              return (
                <g key={db}>
                  <line
                    x1={PAD.left}
                    y1={y}
                    x2={PAD.left + plotW}
                    y2={y}
                    stroke={isZero ? '#ff7a59' : '#95ab9e'}
                    strokeOpacity={isZero ? 0.55 : 0.14}
                    strokeWidth={isZero ? 1.25 : 1}
                    strokeDasharray={isZero ? '4 4' : undefined}
                  />
                  <text
                    x={PAD.left - 7}
                    y={y + 4}
                    textAnchor="end"
                    fill={isZero ? '#ff7a59' : '#95ab9e'}
                    fontSize={11}
                    className="font-mono-num"
                  >
                    {db > 0 ? `+${db}` : `${db}`}
                  </text>
                </g>
              );
            })}

            {/* Live RTA FFT spectrum overlay */}
            <path ref={rtaPathRef} d="" fill="#6be5a6" fillOpacity="0.12" />

            {/* Individual selected/hovered band response */}
            {focusBandPath && (
              <path
                d={focusBandPath}
                fill="url(#eqBandFill)"
                stroke="#f0a854"
                strokeOpacity="0.7"
                strokeWidth={1.25}
              />
            )}

            {/* Post-preamp composite curve preview (shows true headroom vs 0 dB) */}
            {masterEnabled && Math.abs(effectivePreampDb) >= 0.1 && postPreampPath && (
              <path
                d={postPreampPath}
                fill="none"
                stroke="#95ab9e"
                strokeOpacity="0.55"
                strokeWidth={1.25}
                strokeDasharray="3 3"
              />
            )}

            {/* Composite EQ curve fill & stroke (Left channel when L/R split active) */}
            {areaPath && (
              <path d={areaPath} fill="url(#eqCurveFill)" opacity={masterEnabled ? 1 : 0.25} />
            )}
            {compositePath && (
              <path
                d={compositePath}
                fill="none"
                stroke={masterEnabled ? '#6be5a6' : '#6c7c73'}
                strokeWidth={2.2}
                strokeLinejoin="round"
              />
            )}

            {/* Right channel curve when L/R split bands are active */}
            {rightCompositePath && (
              <path
                d={rightCompositePath}
                fill="none"
                stroke={masterEnabled ? '#f0a854' : '#6c7c73'}
                strokeOpacity={0.85}
                strokeWidth={1.8}
                strokeDasharray="5 3"
                strokeLinejoin="round"
              />
            )}

            {/* Interactive Parametric Control Nodes */}
            {bands.map((band, idx) => {
              const x = PAD.left + freqToX(band.freq, plotW);
              const usesGain = FILTER_TYPE_META[band.type].usesGain;
              const y = PAD.top + gainToY(usesGain ? band.gain : 0, plotH, scaleDb);
              const isSelected = band.id === selectedBandId;
              const isHovered = band.id === hoveredId;
              const isSolo = band.id === soloBandId;
              const active = isSelected || isHovered || draggingId === band.id;
              const radius = active ? 7.5 : 5.5;

              const nodeFill = !band.enabled
                ? '#3d4741'
                : isSolo
                  ? '#f0a854'
                  : isSelected
                    ? '#6be5a6'
                    : '#f4f1ea';

              return (
                <g
                  key={band.id}
                  data-band-node="true"
                  role="slider"
                  tabIndex={0}
                  aria-label={`Band ${idx + 1} ${FILTER_TYPE_META[band.type].label} at ${formatFreq(band.freq)} Hz`}
                  aria-valuemin={usesGain ? Number(-scaleDb) : MIN_FREQ}
                  aria-valuemax={usesGain ? Number(scaleDb) : MAX_FREQ}
                  aria-valuenow={usesGain ? band.gain : band.freq}
                  aria-valuetext={`${formatFreq(band.freq)} Hz, ${usesGain ? formatDb(band.gain) : FILTER_TYPE_META[band.type].label}, Q ${band.q.toFixed(2)}`}
                  style={{ cursor: 'move' }}
                  onPointerEnter={() => setHoveredId(band.id)}
                  onPointerLeave={() => setHoveredId((prev) => (prev === band.id ? null : prev))}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelectBand(band.id);
                    onBeginDrag();
                    setDraggingId(band.id);
                    dragRectRef.current = svgRef.current?.getBoundingClientRect() ?? null;
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (usesGain) onUpdateBand(band.id, { gain: 0 }, true);
                  }}
                  onWheel={(e) => handleNodeWheel(e, band)}
                  onKeyDown={(e) => handleNodeKeyDown(e, band)}
                >
                  {/* Larger invisible hit area */}
                  <circle cx={x} cy={y} r={14} fill="transparent" />
                  {active && (
                    <circle
                      cx={x}
                      cy={y}
                      r={12}
                      fill={isSolo ? '#f0a854' : '#6be5a6'}
                      fillOpacity={0.22}
                    />
                  )}
                  <circle
                    cx={x}
                    cy={y}
                    r={radius}
                    fill={nodeFill}
                    stroke="#121714"
                    strokeWidth={2}
                  />
                  {active && (
                    <g
                      transform={`translate(${clamp(x, PAD.left + 68, size.width - 78)}, ${Math.max(PAD.top + 16, y - 16)})`}
                    >
                      <rect
                        x={-66}
                        y={-14}
                        width={132}
                        height={20}
                        rx={4}
                        fill="#121714"
                        fillOpacity="0.92"
                        stroke="#6be5a6"
                        strokeOpacity="0.45"
                        strokeWidth={1}
                      />
                      <text
                        x={0}
                        y={0}
                        textAnchor="middle"
                        fill="#eef2ee"
                        fontSize={11}
                        className="font-mono-num"
                      >
                        {formatFreq(band.freq)}Hz {usesGain ? formatDb(band.gain) : band.type} Q
                        {band.q.toFixed(1)}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </section>
    );
  }
);

EqGraph.displayName = 'EqGraph';
