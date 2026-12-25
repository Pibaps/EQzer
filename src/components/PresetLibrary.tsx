import React, { useMemo, useState } from 'react';
import {
  Headphones,
  Search,
  Star,
  Plus,
  Trash2,
  Gamepad2,
  Music2,
  Speaker,
  Sparkles,
  Bookmark,
  X,
} from 'lucide-react';
import { CATEGORY_META, EqPreset, PresetCategory } from '../types/eq';

interface PresetLibraryProps {
  presets: EqPreset[];
  activePresetId: string;
  favorites: string[];
  onSelectPreset: (preset: EqPreset) => void;
  onToggleFavorite: (id: string) => void;
  onDeleteCustom: (id: string) => void;
  onOpenSaveModal: () => void;
}

const CATEGORY_ORDER: (PresetCategory | 'all' | 'favorites')[] = [
  'inzone-h9-ii',
  'all',
  'favorites',
  'gaming',
  'music',
  'hardware',
  'utility',
  'custom',
];

function CategoryIcon({ cat }: { cat: PresetCategory | 'all' | 'favorites' }) {
  const cls = 'h-3 w-3 shrink-0 opacity-85';
  switch (cat) {
    case 'inzone-h9-ii':
      return <Headphones className={cls} />;
    case 'favorites':
      return <Star className={cls} />;
    case 'gaming':
      return <Gamepad2 className={cls} />;
    case 'music':
      return <Music2 className={cls} />;
    case 'hardware':
      return <Speaker className={cls} />;
    case 'utility':
      return <Sparkles className={cls} />;
    case 'custom':
      return <Bookmark className={cls} />;
    default:
      return null;
  }
}

export const PresetLibrary: React.FC<PresetLibraryProps> = ({
  presets,
  activePresetId,
  favorites,
  onSelectPreset,
  onToggleFavorite,
  onDeleteCustom,
  onOpenSaveModal,
}) => {
  const [selectedCat, setSelectedCat] = useState<PresetCategory | 'all' | 'favorites'>(
    'inzone-h9-ii'
  );
  const [query, setQuery] = useState('');

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: presets.length,
      favorites: presets.filter((p) => favorites.includes(p.id)).length,
    };
    for (const p of presets) {
      counts[p.category] = (counts[p.category] ?? 0) + 1;
    }
    return counts;
  }, [presets, favorites]);

  const trimmedQuery = query.trim();
  const isSearchingAll = trimmedQuery.length > 0 && selectedCat !== 'all';

  const filtered = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    return presets.filter((p) => {
      if (!q) {
        if (selectedCat === 'favorites' && !favorites.includes(p.id)) return false;
        if (selectedCat !== 'all' && selectedCat !== 'favorites' && p.category !== selectedCat) {
          return false;
        }
        return true;
      }
      return (
        (p.name ?? '').toLowerCase().includes(q) ||
        (p.subtitle ?? '').toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q) ||
        (Array.isArray(p.tags) && p.tags.some((t) => (t ?? '').toLowerCase().includes(q)))
      );
    });
  }, [presets, selectedCat, favorites, trimmedQuery]);

  return (
    <aside className="panel-plate flex h-full flex-col overflow-hidden rounded-xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#181c19]/12 bg-[#eae6dc]/65 px-4 py-3">
        <div>
          <h2 className="engraved-label">PRESET BANK</h2>
          <p className="font-mono-num mt-0.5 text-[11px] text-[#4e5650]">
            {presets.length} profiles · {categoryCounts['inzone-h9-ii'] ?? 0} H9 II
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSaveModal}
          className="inline-flex items-center gap-1 rounded-md border border-[#181c19]/20 bg-[#eae6dc] px-2.5 py-1.5 text-xs font-medium text-[#181c19] transition hover:border-[#1f5c47] hover:bg-[#1f5c47] hover:text-[#f4f1ea] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f5c47]/40"
        >
          <Plus className="h-3.5 w-3.5" />
          Save
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pt-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#727a74]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search presets"
            placeholder="Filter bank (H9 II, Valorant, CS2, XM6...)"
            className="panel-well w-full rounded-lg py-1.5 pr-8 pl-8 text-xs text-[#181c19] placeholder-[#727a74] outline-none transition focus:border-[#1f5c47]"
          />
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-[#727a74] transition hover:bg-[#181c19]/10 hover:text-[#181c19] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f5c47]/40"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        {isSearchingAll && (
          <div className="mt-1.5 px-0.5">
            <span className="font-mono-num inline-flex items-center rounded bg-[#1f5c47]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#1f5c47]">
              Searching all {presets.length} presets
            </span>
          </div>
        )}
      </div>

      {/* Category Index Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#181c19]/10 px-3 py-2.5">
        {CATEGORY_ORDER.map((cat) => {
          const isActive = selectedCat === cat;
          const count = categoryCounts[cat] ?? 0;
          const label =
            cat === 'all'
              ? 'All'
              : cat === 'favorites'
                ? 'Favorites'
                : CATEGORY_META[cat].shortLabel;
          return (
            <button
              key={cat}
              type="button"
              aria-pressed={isActive}
              onClick={() => setSelectedCat(cat)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f5c47]/40 ${
                isActive
                  ? cat === 'inzone-h9-ii'
                    ? 'border-[#1f5c47] bg-[#1f5c47] text-[#f4f1ea]'
                    : 'border-[#181c19] bg-[#181c19] text-[#f4f1ea]'
                  : 'border-[#181c19]/12 bg-[#eae6dc] text-[#4e5650] hover:border-[#181c19]/25 hover:bg-[#e1dcd0] hover:text-[#181c19]'
              }`}
            >
              <CategoryIcon cat={cat} />
              <span>{label}</span>
              <span className="font-mono-num text-[10px] opacity-75">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Preset List */}
      <div className="flex-1 space-y-1.5 overflow-y-auto px-3 py-2.5">
        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#181c19]/18 bg-[#eae6dc]/45 p-6 text-center text-xs text-[#727a74]">
            No presets match your filter.
          </div>
        ) : (
          filtered.map((preset) => {
            const isActive = preset.id === activePresetId;
            const isFav = favorites.includes(preset.id);
            const isH9 = preset.category === 'inzone-h9-ii';
            const bands = preset.bands ?? [];

            return (
              <div
                key={preset.id}
                onClick={() => onSelectPreset(preset)}
                role="button"
                tabIndex={0}
                aria-pressed={isActive}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPreset(preset);
                  }
                }}
                className={`group cursor-pointer rounded-lg border p-2.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f5c47]/45 ${
                  isActive
                    ? 'border-[#1f5c47] border-l-[3px] border-l-[#1f5c47] bg-[#e7efe9]'
                    : 'border-[#181c19]/12 bg-[#f8f6f0] hover:border-[#181c19]/28 hover:bg-[#fcfbf8]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-[#181c19]">
                        {preset.name}
                      </span>
                      {isH9 && (
                        <span className="font-mono-num shrink-0 rounded bg-[#1f5c47]/12 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-[#1f5c47] uppercase">
                          H9 II
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-[#4e5650]">
                      {preset.subtitle}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(preset.id);
                      }}
                      aria-label="Toggle favorite"
                      aria-pressed={isFav}
                      className="rounded p-1 text-[#727a74] transition hover:bg-[#181c19]/8 hover:text-[#b87e1e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f5c47]/40"
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          isFav ? 'fill-[#d49a3a] text-[#b87e1e]' : ''
                        }`}
                      />
                    </button>
                    {preset.isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCustom(preset.id);
                        }}
                        aria-label="Delete custom preset"
                        className="rounded p-1 text-[#727a74] transition hover:bg-[#c94624]/12 hover:text-[#c94624] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c94624]/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Mini curve sparkline (±15 dB normalized with 0 dB center reference) */}
                <div className="relative mt-2 flex h-5 items-end gap-[3px]">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#181c19]/15"
                  />
                  {bands.map((b) => {
                    const gain = b.enabled ? b.gain : 0;
                    const norm = Math.max(0.08, Math.min(1, (gain + 15) / 30));
                    return (
                      <div
                        key={b.id}
                        className={`relative z-10 flex-1 rounded-[2px] transition-colors ${
                          isActive
                            ? 'bg-[#1f5c47]'
                            : 'bg-[#727a74]/55 group-hover:bg-[#4e5650]/75'
                        }`}
                        style={{ height: `${Math.round(norm * 100)}%` }}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};

