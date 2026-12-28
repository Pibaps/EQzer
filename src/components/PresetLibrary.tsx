import React, { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileUp,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CATEGORY_META, EqBand, EqPreset, MAX_IMPORT_BYTES, PresetCategory } from '../types/eq';
import { BUILT_IN_PRESETS } from '../data/presets';
import { generateApoConfig, parseApoConfig } from '../audio/apoConfig';
import { computeAutoPreampDb, computeCurvePoints } from '../audio/dsp';
import { sanitizePreset } from '../services/persistence';
import { useEqStore } from '../store/useEqStore';
import { useToastStore } from '../hooks/useToast';

interface PresetLibraryProps {
  activePresetId: string;
  isDirty: boolean;
  detectedDevices: string[];
  onSelectPreset: (preset: EqPreset) => void;
  onOpenSaveModal: () => void;
}

type LibraryTab = 'all' | 'favorites' | PresetCategory;

const TABS: { id: LibraryTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'headphones', label: 'Headphones' },
  { id: 'gaming', label: 'Gaming' },
  { id: 'music', label: 'Music' },
  { id: 'hardware', label: 'Hardware' },
  { id: 'utility', label: 'Utility' },
  { id: 'custom', label: 'Custom' },
];

/**
 * Bipolar SVG sparkline centered around 0 dB.
 * Flat 0 dB renders as a clean center line; net-boost profiles emphasize spruce, net-cut profiles emphasize cut-amber.
 */
const BipolarSparkline: React.FC<{ bands: EqBand[] }> = React.memo(({ bands }) => {
  const { path, strokeColor } = useMemo(() => {
    const pts = computeCurvePoints(bands, 32, 48000);
    const w = 68;
    const h = 22;
    const mid = h / 2;
    let sumDb = 0;
    let maxAbs = 0;
    const d = pts
      .map((pt, i) => {
        sumDb += pt.db;
        maxAbs = Math.max(maxAbs, Math.abs(pt.db));
        const x = (i / (pts.length - 1)) * w;
        const clamped = Math.max(-10, Math.min(10, pt.db));
        const y = mid - (clamped / 10) * (mid - 2);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const color =
      maxAbs < 0.2 ? 'var(--ink-muted)' : sumDb < -1 ? 'var(--accent-cut)' : 'var(--accent-spruce)';
    return { path: d, strokeColor: color };
  }, [bands]);

  return (
    <svg
      width={68}
      height={22}
      viewBox="0 0 68 22"
      aria-hidden="true"
      className="shrink-0 overflow-visible"
    >
      <line
        x1={0}
        y1={11}
        x2={68}
        y2={11}
        stroke="currentColor"
        strokeOpacity={0.22}
        strokeWidth={1}
      />
      <path d={path} fill="none" stroke={strokeColor} strokeWidth={1.6} strokeLinejoin="round" />
    </svg>
  );
});
BipolarSparkline.displayName = 'BipolarSparkline';

interface PresetRowProps {
  preset: EqPreset;
  isActive: boolean;
  isDirty: boolean;
  isFavorite: boolean;
  isDeviceMatch: boolean;
  onSelect: (preset: EqPreset) => void;
  onToggleFavorite: (id: string) => void;
  onDuplicate: (preset: EqPreset) => void;
  onExportTxt: (preset: EqPreset) => void;
  onRename?: (id: string, name: string) => void;
  onDelete?: (id: string) => void;
}

const PresetRow: React.FC<PresetRowProps> = React.memo(
  ({
    preset,
    isActive,
    isDirty,
    isFavorite,
    isDeviceMatch,
    onSelect,
    onToggleFavorite,
    onDuplicate,
    onExportTxt,
    onRename,
    onDelete,
  }) => {
    const [renaming, setRenaming] = useState(false);
    const [draftName, setDraftName] = useState(preset.name);

    const commitRename = () => {
      if (onRename && draftName.trim()) {
        onRename(preset.id, draftName.trim());
      }
      setRenaming(false);
    };

    return (
      <li
        className={`group flex flex-col gap-1 rounded-lg border p-2 transition-colors ${
          isActive
            ? 'border-spruce bg-[var(--accent-spruce-soft)]'
            : 'border-hairline bg-panel hover:bg-well/60'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          {renaming ? (
            <input
              type="text"
              aria-label={`Rename ${preset.name}`}
              value={draftName}
              autoFocus
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') setRenaming(false);
              }}
              className="h-6 flex-1 rounded border border-spruce bg-panel px-1.5 text-xs font-semibold text-ink-primary"
            />
          ) : (
            <button
              type="button"
              onClick={() => onSelect(preset)}
              className="min-w-0 flex-1 text-left"
            >
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-semibold text-ink-primary">
                  {preset.name}
                </span>
                {isActive && isDirty && (
                  <span className="shrink-0 rounded bg-[var(--status-warning-bg)] px-1 py-0.5 text-[10px] font-semibold text-[var(--status-warning)]">
                    Modified
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-ink-secondary">{preset.subtitle}</p>
            </button>
          )}

          <BipolarSparkline bands={preset.bands} />
        </div>

        <div className="flex items-center justify-between gap-1 pt-0.5">
          <div className="flex flex-wrap items-center gap-1">
            <span className="rounded bg-well px-1.5 py-0.5 font-mono-num text-[11px] text-ink-secondary">
              {CATEGORY_META[preset.category].shortLabel}
            </span>
            <span className="font-mono-num text-[11px] text-ink-muted">{preset.bands.length}b</span>
            {isDeviceMatch && (
              <span className="inline-flex items-center gap-0.5 rounded bg-[var(--status-ok-bg)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--status-ok)]">
                <Sparkles className="h-2.5 w-2.5" />
                Matched
              </span>
            )}
          </div>

          {/* Sibling action buttons (strictly compliant ARIA — never nested inside a button) */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onToggleFavorite(preset.id)}
              aria-pressed={isFavorite}
              aria-label={
                isFavorite ? `Remove ${preset.name} from favorites` : `Favorite ${preset.name}`
              }
              title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className={`rounded p-1 hover:bg-well ${
                isFavorite
                  ? 'text-[var(--status-warning)]'
                  : 'text-ink-muted hover:text-ink-primary'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onExportTxt(preset)}
              aria-label={`Export ${preset.name} as Equalizer APO file`}
              title="Export .txt"
              className="rounded p-1 text-ink-muted hover:bg-well hover:text-ink-primary"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDuplicate(preset)}
              aria-label={`Duplicate ${preset.name}`}
              title="Duplicate to Custom"
              className="rounded p-1 text-ink-muted hover:bg-well hover:text-ink-primary"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            {preset.isCustom && onRename && (
              <button
                type="button"
                onClick={() => {
                  setDraftName(preset.name);
                  setRenaming(true);
                }}
                aria-label={`Rename ${preset.name}`}
                title="Rename preset"
                className="rounded p-1 text-ink-muted hover:bg-well hover:text-ink-primary"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {preset.isCustom && onDelete && (
              <button
                type="button"
                onClick={() => onDelete(preset.id)}
                aria-label={`Delete ${preset.name}`}
                title="Delete preset"
                className="rounded p-1 text-ink-muted hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </li>
    );
  }
);
PresetRow.displayName = 'PresetRow';

export const PresetLibrary: React.FC<PresetLibraryProps> = React.memo(
  ({ activePresetId, isDirty, detectedDevices, onSelectPreset, onOpenSaveModal }) => {
    const customPresets = useEqStore((s) => s.customPresets);
    const favorites = useEqStore((s) => s.favorites);
    const toggleFavorite = useEqStore((s) => s.toggleFavorite);
    const duplicatePreset = useEqStore((s) => s.duplicatePreset);
    const renameCustomPreset = useEqStore((s) => s.renameCustomPreset);
    const deleteCustomPreset = useEqStore((s) => s.deleteCustomPreset);
    const restoreCustomPreset = useEqStore((s) => s.restoreCustomPreset);
    const importCustomPresets = useEqStore((s) => s.importCustomPresets);
    const safetyMarginDb = useEqStore((s) => s.safetyMarginDb);

    const [activeTab, setActiveTab] = useState<LibraryTab>('all');
    const [search, setSearch] = useState('');
    const [showImport, setShowImport] = useState(false);
    const [importText, setImportText] = useState('');
    const [importName, setImportName] = useState('');
    const [importWarnings, setImportWarnings] = useState<string[]>([]);
    const [importError, setImportError] = useState<string | null>(null);
    const [isDraggingFile, setIsDraggingFile] = useState(false);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const allPresets = useMemo(() => [...customPresets, ...BUILT_IN_PRESETS], [customPresets]);

    const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

    const normalizedDevices = useMemo(
      () => detectedDevices.map((d) => d.toLowerCase()),
      [detectedDevices]
    );

    const matchesConnectedDevice = (preset: EqPreset): boolean => {
      if (!preset.recommendedDevice || normalizedDevices.length === 0) return false;
      const needle = preset.recommendedDevice.toLowerCase();
      return normalizedDevices.some((dev) => dev.includes(needle));
    };

    const isSearching = search.trim().length > 0;

    const filteredPresets = useMemo(() => {
      const q = search.trim().toLowerCase();
      const list = allPresets.filter((p) => {
        if (q) {
          const hay =
            `${p.name} ${p.subtitle} ${p.description} ${p.tags.join(' ')} ${p.recommendedDevice ?? ''}`.toLowerCase();
          return hay.includes(q);
        }
        if (activeTab === 'all') return true;
        if (activeTab === 'favorites') return favoriteSet.has(p.id);
        return p.category === activeTab;
      });
      // Float connected-device matches to the top in 'all' and 'headphones' tabs
      return [...list].sort((a, b) => {
        const ma = matchesConnectedDevice(a) ? 1 : 0;
        const mb = matchesConnectedDevice(b) ? 1 : 0;
        return mb - ma;
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [allPresets, search, activeTab, favoriteSet, normalizedDevices]);

    const handleExportTxt = (preset: EqPreset) => {
      const txt = generateApoConfig({
        enabled: true,
        preampDb: preset.preamp,
        autoPreamp: preset.autoPreamp ?? true,
        safetyMarginDb,
        deviceSelector: preset.recommendedDevice ?? 'all',
        presetName: preset.name,
        bands: preset.bands,
      });
      const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${preset.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      useToastStore.getState().pushToast(`Exported ${preset.name}.txt`, { tone: 'success' });
    };

    const handleExportLibraryJson = () => {
      const payload = JSON.stringify(
        { version: 2, exportedAt: new Date().toISOString(), presets: customPresets },
        null,
        2
      );
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'eqzer-custom-presets.json';
      a.click();
      URL.revokeObjectURL(url);
      useToastStore
        .getState()
        .pushToast(`Exported ${customPresets.length} custom preset(s)`, { tone: 'success' });
    };

    const handleDeleteWithUndo = (presetId: string) => {
      const removed = deleteCustomPreset(presetId);
      if (!removed) return;
      useToastStore.getState().pushToast(`Deleted "${removed.name}"`, {
        tone: 'info',
        actionLabel: 'Undo',
        onAction: () => {
          restoreCustomPreset(removed);
          useToastStore.getState().pushToast(`Restored "${removed.name}"`, { tone: 'success' });
        },
      });
    };

    const processImportedContent = (raw: string, fallbackName: string) => {
      setImportError(null);
      setImportWarnings([]);

      // Try JSON library backup first
      if (raw.trim().startsWith('{') || raw.trim().startsWith('[')) {
        try {
          const parsed = JSON.parse(raw) as unknown;
          const items = Array.isArray(parsed)
            ? parsed
            : parsed &&
                typeof parsed === 'object' &&
                Array.isArray((parsed as { presets?: unknown[] }).presets)
              ? (parsed as { presets: unknown[] }).presets
              : [];
          const valid = items
            .map((item, idx) => sanitizePreset(item, idx))
            .filter((p): p is EqPreset => p !== null);
          if (valid.length > 0) {
            const count = importCustomPresets(valid);
            useToastStore
              .getState()
              .pushToast(`Imported ${count} preset(s) from JSON backup`, { tone: 'success' });
            setShowImport(false);
            setImportText('');
            setActiveTab('custom');
            return;
          }
        } catch {
          // Fall through to APO/AutoEQ/Peace parser
        }
      }

      const parsed = parseApoConfig(raw);
      if (parsed.bands.length === 0) {
        setImportError(
          parsed.warnings[0] ?? 'No valid Equalizer APO, AutoEQ, GraphicEQ, or Peace filters found.'
        );
        return;
      }

      const name = importName.trim() || fallbackName || 'Imported EQ Profile';
      const preamp = parsed.hasPreamp
        ? parsed.preampDb
        : computeAutoPreampDb(parsed.bands, safetyMarginDb);
      const newPreset: EqPreset = {
        id: `import-${Date.now()}`,
        name,
        subtitle: `${parsed.bands.length}-Band Imported Parametric`,
        category: 'custom',
        description: 'Imported from Equalizer APO / AutoEQ / REW / Peace configuration.',
        tags: ['Imported', 'Parametric'],
        preamp,
        autoPreamp: !parsed.hasPreamp,
        recommendedDevice:
          parsed.deviceSelector && parsed.deviceSelector !== 'all'
            ? parsed.deviceSelector
            : undefined,
        bands: parsed.bands,
        isCustom: true,
        createdAt: Date.now(),
      };

      importCustomPresets([newPreset]);
      onSelectPreset(newPreset);
      setImportWarnings(parsed.warnings);
      setImportText('');
      setImportName('');
      if (parsed.warnings.length === 0) {
        setShowImport(false);
      }
      useToastStore
        .getState()
        .pushToast(`Imported "${name}" (${parsed.bands.length} bands)`, { tone: 'success' });
    };

    const handleFileLoad = async (file: File) => {
      if (file.size > MAX_IMPORT_BYTES) {
        const msg = `File "${file.name}" exceeds ${Math.round(MAX_IMPORT_BYTES / 1024)} KB import limit.`;
        setImportError(msg);
        setShowImport(true);
        useToastStore.getState().pushToast(msg, { tone: 'error' });
        return;
      }
      try {
        const text = await file.text();
        const baseName = file.name.replace(/\.(txt|peace|json)$/i, '');
        processImportedContent(text, baseName);
      } catch {
        const msg = `Unable to read file "${file.name}".`;
        setImportError(msg);
        useToastStore.getState().pushToast(msg, { tone: 'error' });
      }
    };

    return (
      <aside
        aria-label="Preset library"
        className={`panel-plate flex min-h-0 flex-col rounded-lg p-2.5 transition-colors ${
          isDraggingFile ? 'ring-2 ring-spruce' : ''
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingFile(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsDraggingFile(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingFile(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void handleFileLoad(file);
        }}
      >
        {/* Library Header */}
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-bold tracking-tight text-ink-primary">Preset Library</h2>
            <p className="font-mono-num text-[11px] text-ink-muted">
              {allPresets.length} profiles · {customPresets.length} custom
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowImport((v) => !v)}
              aria-expanded={showImport}
              title="Import AutoEQ, REW, Equalizer APO (.txt), Peace (.peace), or JSON"
              className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-xs font-medium ${
                showImport
                  ? 'border-spruce bg-spruce text-white'
                  : 'border-hairline bg-well text-ink-primary hover:bg-panel'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              Import
            </button>
            {customPresets.length > 0 && (
              <button
                type="button"
                onClick={handleExportLibraryJson}
                title="Backup all custom presets to JSON"
                aria-label="Backup all custom presets to JSON"
                className="inline-flex h-7 w-7 items-center justify-center rounded border border-hairline bg-well text-ink-secondary hover:text-ink-primary"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Inline Import Panel (File picker, Drag & Drop, or Paste) */}
        {showImport && (
          <div className="panel-well mb-2 space-y-2 rounded-lg p-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-ink-primary">
                Import AutoEQ / APO / Peace / JSON
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowImport(false);
                  setImportError(null);
                  setImportWarnings([]);
                }}
                aria-label="Close import panel"
                className="rounded p-0.5 text-ink-muted hover:text-ink-primary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.peace,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFileLoad(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-hairline bg-panel py-2 text-xs font-medium text-ink-secondary hover:border-spruce hover:text-ink-primary"
            >
              <FileUp className="h-3.5 w-3.5" />
              Choose .txt / .peace / .json or Drop File Here
            </button>
            <input
              type="text"
              placeholder="Preset name (optional)"
              value={importName}
              onChange={(e) => setImportName(e.target.value)}
              className="w-full rounded border border-hairline bg-panel px-2 py-1 text-xs text-ink-primary"
            />
            <textarea
              rows={3}
              placeholder="Or paste Equalizer APO / AutoEQ / GraphicEQ text here..."
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              className="w-full rounded border border-hairline bg-panel p-2 font-mono-num text-[11px] text-ink-primary"
            />
            {importError && (
              <p role="alert" className="text-[11px] font-medium text-[var(--status-danger)]">
                {importError}
              </p>
            )}
            {importWarnings.length > 0 && (
              <ul className="space-y-0.5 rounded bg-[var(--status-warning-bg)] p-2 text-[11px] text-[var(--status-warning)]">
                {importWarnings.slice(0, 4).map((w, i) => (
                  <li key={i}>• {w}</li>
                ))}
              </ul>
            )}
            <button
              type="button"
              disabled={!importText.trim()}
              onClick={() => processImportedContent(importText, 'Imported Profile')}
              className="w-full rounded bg-spruce py-1.5 text-xs font-semibold text-white hover:bg-spruce-hover disabled:opacity-40"
            >
              Parse & Load Profile
            </button>
          </div>
        )}

        {/* Search Input */}
        <div className="relative mb-2">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search presets"
            placeholder="Search presets, games, gear…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-full rounded-md border border-hairline bg-well pr-7 pl-8 text-xs text-ink-primary placeholder:text-ink-muted"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-ink-muted hover:text-ink-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Category Tabs (visually neutral when global search is active) */}
        <div
          className={`mb-2 flex flex-wrap gap-1 ${isSearching ? 'opacity-50' : ''}`}
          role="tablist"
          aria-label="Preset categories"
        >
          {TABS.map((tab) => {
            const selected = !isSearching && activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setSearch('');
                  setActiveTab(tab.id);
                }}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                  selected
                    ? 'bg-spruce text-white'
                    : 'bg-well text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {isSearching && (
          <p className="mb-1.5 text-[11px] text-ink-muted">
            Searching across all {allPresets.length} presets ({filteredPresets.length} found)
          </p>
        )}

        {/* Preset List or Contextual Empty State */}
        {filteredPresets.length === 0 ? (
          <div className="panel-well flex flex-1 flex-col items-center justify-center gap-2.5 rounded-lg p-5 text-center">
            <p className="text-xs font-medium text-ink-secondary">
              {activeTab === 'custom' && !isSearching
                ? 'You have no custom presets yet.'
                : activeTab === 'favorites' && !isSearching
                  ? 'No favorite presets pinned yet.'
                  : 'No presets match your search.'}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {activeTab === 'custom' && !isSearching && (
                <>
                  <button
                    type="button"
                    onClick={onOpenSaveModal}
                    className="inline-flex items-center gap-1 rounded-md bg-spruce px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-spruce-hover"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Save Current Curve
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowImport(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-hairline bg-panel px-2.5 py-1.5 text-xs font-medium text-ink-primary"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import AutoEQ
                  </button>
                </>
              )}
              {isSearching && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="rounded-md border border-hairline bg-panel px-3 py-1.5 text-xs font-medium text-ink-primary"
                >
                  Clear Search
                </button>
              )}
            </div>
          </div>
        ) : (
          <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
            {filteredPresets.map((preset) => (
              <PresetRow
                key={preset.id}
                preset={preset}
                isActive={preset.id === activePresetId}
                isDirty={isDirty}
                isFavorite={favoriteSet.has(preset.id)}
                isDeviceMatch={matchesConnectedDevice(preset)}
                onSelect={onSelectPreset}
                onToggleFavorite={toggleFavorite}
                onDuplicate={(p) => {
                  const copy = duplicatePreset(p);
                  useToastStore
                    .getState()
                    .pushToast(`Duplicated "${copy.name}"`, { tone: 'success' });
                }}
                onExportTxt={handleExportTxt}
                onRename={preset.isCustom ? renameCustomPreset : undefined}
                onDelete={preset.isCustom ? handleDeleteWithUndo : undefined}
              />
            ))}
          </ul>
        )}
      </aside>
    );
  }
);

PresetLibrary.displayName = 'PresetLibrary';
