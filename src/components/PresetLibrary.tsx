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
  switch (cat) {
    case 'inzone-h9-ii':
      return <Headphones className="h-3.5 w-3.5 text-cyan-300" />;
    case 'favorites':
      return <Star className="h-3.5 w-3.5 text-amber-300" />;
    case 'gaming':
      return <Gamepad2 className="h-3.5 w-3.5 text-indigo-300" />;
    case 'music':
      return <Music2 className="h-3.5 w-3.5 text-pink-300" />;
    case 'hardware':
      return <Speaker className="h-3.5 w-3.5 text-emerald-300" />;
    case 'utility':
      return <Sparkles className="h-3.5 w-3.5 text-violet-300" />;
    case 'custom':
      return <Bookmark className="h-3.5 w-3.5 text-sky-300" />;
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return presets.filter((p) => {
      if (selectedCat === 'favorites' && !favorites.includes(p.id)) return false;
      if (selectedCat !== 'all' && selectedCat !== 'favorites' && p.category !== selectedCat) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [presets, selectedCat, favorites, query]);

  return (
    <aside className="flex h-full flex-col rounded-2xl border border-white/[0.07] bg-[#111520]/85 backdrop-blur-md">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3.5">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Preset Library</h2>
          <p className="text-[11px] text-slate-400">
            {presets.length} acoustic profiles • {categoryCounts['inzone-h9-ii'] ?? 0} Sony INZONE H9 II
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSaveModal}
          className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/20 px-2.5 py-1.5 text-xs font-medium text-indigo-200 ring-1 ring-indigo-400/30 transition hover:bg-indigo-500/30"
        >
          <Plus className="h-3.5 w-3.5" />
          Save
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pt-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 76+ presets (H9 II, Valorant, CS2, XM6, rap...)"
            className="w-full rounded-xl border border-white/[0.08] bg-black/25 py-2 pr-3 pl-9 text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-indigo-400/60 focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      </div>

      {/* Category Pills */}
      <div className="flex flex-wrap gap-1.5 px-3 py-3">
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
              onClick={() => setSelectedCat(cat)}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                isActive
                  ? cat === 'inzone-h9-ii'
                    ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/50'
                    : 'bg-indigo-500/25 text-indigo-100 ring-1 ring-indigo-400/50'
                  : 'bg-white/[0.04] text-slate-400 hover:bg-white/[0.08] hover:text-slate-200'
              }`}
            >
              <CategoryIcon cat={cat} />
              <span>{label}</span>
              <span className="font-mono-num text-[10px] opacity-65">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Preset List */}
      <div className="flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-slate-500">
            No presets match your filter.
          </div>
        ) : (
          filtered.map((preset) => {
            const isActive = preset.id === activePresetId;
            const isFav = favorites.includes(preset.id);
            const isH9 = preset.category === 'inzone-h9-ii';

            return (
              <div
                key={preset.id}
                onClick={() => onSelectPreset(preset)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPreset(preset);
                  }
                }}
                className={`group cursor-pointer rounded-xl border p-3 transition-all ${
                  isActive
                    ? isH9
                      ? 'border-cyan-400/50 bg-gradient-to-r from-cyan-500/15 to-indigo-500/10 shadow-sm shadow-cyan-500/10'
                      : 'border-indigo-400/50 bg-indigo-500/15 shadow-sm shadow-indigo-500/10'
                    : 'border-white/[0.05] bg-white/[0.02] hover:border-white/[0.12] hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-slate-100">
                        {preset.name}
                      </span>
                      {isH9 && (
                        <span className="shrink-0 rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-cyan-200 uppercase">
                          H9 II
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">
                      {preset.subtitle}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(preset.id);
                      }}
                      aria-label="Toggle favorite"
                      className="rounded-md p-1 text-slate-500 transition hover:bg-white/10 hover:text-amber-300"
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          isFav ? 'fill-amber-300 text-amber-300' : ''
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
                        className="rounded-md p-1 text-slate-500 transition hover:bg-rose-500/20 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Mini curve sparkline */}
                <div className="mt-2 flex h-5 items-end gap-[3px]">
                  {preset.bands.map((b) => {
                    const norm = Math.max(0.12, Math.min(1, (b.gain + 8) / 16));
                    return (
                      <div
                        key={b.id}
                        className={`flex-1 rounded-sm transition-all ${
                          isActive
                            ? isH9
                              ? 'bg-cyan-400/80'
                              : 'bg-indigo-400/80'
                            : 'bg-slate-600/50 group-hover:bg-slate-500/70'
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
