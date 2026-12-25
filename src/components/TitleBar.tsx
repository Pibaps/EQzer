import React from 'react';
import { Minus, Moon, Monitor, Square, Sun, X } from 'lucide-react';
import { EqzerLogo } from './EqzerLogo';
import {
  closeMainWindow,
  isTauriEnv,
  minimizeMainWindow,
  toggleMaximizeMainWindow,
} from '../bridge/tauriBridge';
import { useEqStore } from '../store/useEqStore';
import { ThemePreference } from '../types/eq';

interface TitleBarProps {
  onOpenSettings: () => void;
}

const THEME_CYCLE: ThemePreference[] = ['system', 'light', 'dark'];

/**
 * Integrated Windows 11 Fluent-style titlebar with drag region, unified branding,
 * theme toggle, and native window controls when running inside Tauri.
 */
export const TitleBar: React.FC<TitleBarProps> = React.memo(({ onOpenSettings }) => {
  const theme = useEqStore((s) => s.theme);
  const setTheme = useEqStore((s) => s.setTheme);
  const desktop = isTauriEnv();

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(theme);
    setTheme(THEME_CYCLE[(idx + 1) % THEME_CYCLE.length]);
  };

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  return (
    <div
      data-tauri-drag-region
      className="flex h-9 shrink-0 items-center justify-between border-b border-hairline bg-panel px-3"
    >
      <div data-tauri-drag-region className="flex items-center gap-2">
        <EqzerLogo size={20} />
        <span data-tauri-drag-region className="text-xs font-bold tracking-tight text-ink-primary">
          EQzer
        </span>
        <span
          data-tauri-drag-region
          className="hidden font-mono-num text-[11px] text-ink-muted sm:inline"
        >
          Parametric Equalizer
        </span>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={cycleTheme}
          title={`Theme: ${theme} (click to switch)`}
          aria-label={`Switch theme, current: ${theme}`}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-ink-secondary hover:bg-well hover:text-ink-primary"
        >
          <ThemeIcon className="h-3.5 w-3.5" />
          <span className="hidden capitalize sm:inline">{theme}</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex h-7 items-center rounded-md px-2 text-xs font-medium text-ink-secondary hover:bg-well hover:text-ink-primary"
        >
          Settings
        </button>

        {desktop && (
          <div className="ml-1 flex items-center border-l border-hairline pl-1">
            <button
              type="button"
              onClick={() => void minimizeMainWindow()}
              aria-label="Minimize window"
              className="flex h-7 w-8 items-center justify-center rounded-md text-ink-secondary hover:bg-well hover:text-ink-primary"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void toggleMaximizeMainWindow()}
              aria-label="Maximize or restore window"
              className="flex h-7 w-8 items-center justify-center rounded-md text-ink-secondary hover:bg-well hover:text-ink-primary"
            >
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => void closeMainWindow()}
              aria-label="Close window"
              className="flex h-7 w-8 items-center justify-center rounded-md text-ink-secondary hover:bg-[var(--status-danger)] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

TitleBar.displayName = 'TitleBar';
