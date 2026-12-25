export type FilterType = 'PK' | 'LS' | 'HS';

export interface EqBand {
  id: string;
  freq: number; // Hz (20 .. 20000)
  gain: number; // dB (-15 .. +15)
  q: number;    // Quality factor (0.2 .. 10)
  type: FilterType;
  enabled: boolean;
}

export type PresetCategory =
  | 'inzone-h9-ii'
  | 'gaming'
  | 'music'
  | 'hardware'
  | 'utility'
  | 'custom';

export interface EqPreset {
  id: string;
  name: string;
  subtitle: string;
  category: PresetCategory;
  description: string;
  tags: string[];
  preamp: number; // dB
  autoPreamp?: boolean;
  recommendedDevice?: string;
  bands: EqBand[];
  isCustom?: boolean;
  createdAt?: number;
}

export interface AudioDevice {
  id: string;
  name: string;
  apoSelector: string; // e.g. "INZONE H9 II" or "all"
  type: 'headset' | 'headphones' | 'speakers' | 'earbuds' | 'all';
  enabled: boolean;
  presetId: string;
  isDefault?: boolean;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  connectionName: string;
  apoSelector: string;
  apoInstalled: boolean;
  apoMode: string;
  enhancementsDisabled: boolean;
  isActive: boolean;
}

export interface ApoStatus {
  installed: boolean;
  installPath: string;
  configPath: string;
  mainConfigPath: string;
  configWritable: boolean;
  eqzerIncludeActive: boolean;
  hooked: boolean;
  hasDeviceSelector: boolean;
  apoActiveDeviceCount: number;
  devices: AudioDeviceInfo[];
  detectedDevices: string[];
  warnings: string[];
  platform: 'windows' | 'web-preview';
  message: string;
}

export const PREAMP_MIN_DB = -18;
export const PREAMP_MAX_DB = 6;

export interface EqState {
  masterEnabled: boolean;
  autoPreamp: boolean;
  manualPreamp: number;
  activeSlot: 'A' | 'B';
  activePresetId: string;
  selectedDeviceSelector: string; // 'all' or device substring for Equalizer APO Device: selector
  bandsA: EqBand[];
  bandsB: EqBand[];
  customPresets: EqPreset[];
  favorites: string[];
}

export const STANDARD_10_FREQS = [
  31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000,
] as const;

export function makeBandsFromGains(gains: readonly number[], defaultQ = 1.41): EqBand[] {
  return STANDARD_10_FREQS.map((freq, idx) => {
    const type: FilterType =
      idx === 0 ? 'LS' : idx === STANDARD_10_FREQS.length - 1 ? 'HS' : 'PK';
    const q = type === 'PK' ? defaultQ : 0.71;
    return {
      id: `band-${idx}`,
      freq,
      gain: gains[idx] ?? 0,
      q,
      type,
      enabled: true,
    };
  });
}

export const CATEGORY_META: Record<
  PresetCategory,
  { label: string; shortLabel: string; description: string }
> = {
  'inzone-h9-ii': {
    label: 'Sony INZONE H9 II',
    shortLabel: 'INZONE H9 II',
    description: 'Curated tunings tailored for the Sony INZONE H9 II 30mm warm drivers.',
  },
  gaming: {
    label: 'Gaming',
    shortLabel: 'Gaming',
    description: 'Positional footsteps, immersive RPGs, and competitive clarity.',
  },
  music: {
    label: 'Music',
    shortLabel: 'Music',
    description: 'Balanced studio and genre-specific musical profiles.',
  },
  hardware: {
    label: 'Speakers & Hardware',
    shortLabel: 'Hardware',
    description: 'Rescue laptop speakers, nearfield monitors, and open/closed-back cans.',
  },
  utility: {
    label: 'Utility & Movies',
    shortLabel: 'Utility',
    description: 'Late-night loudness, fatigue reduction, cinema, and voice clarity.',
  },
  custom: {
    label: 'My Presets',
    shortLabel: 'Custom',
    description: 'Your personal saved EQ profiles.',
  },
};
