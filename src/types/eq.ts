export type FilterType = 'PK' | 'LS' | 'HS' | 'HP' | 'LP' | 'NO' | 'BP' | 'AP';

export type ChannelTarget = 'all' | 'L' | 'R';

export type ThemePreference = 'system' | 'light' | 'dark';

export type GraphScaleDb = 6 | 12 | 18 | 24;

export type SampleRateHz = 44100 | 48000 | 96000 | 192000;

export const DEFAULT_SAMPLE_RATE: SampleRateHz = 48000;
export const MIN_FREQ = 20;
export const MAX_FREQ = 20000;
export const MIN_GAIN = -24;
export const MAX_GAIN = 24;
export const MIN_Q = 0.1;
export const MAX_Q = 18;
export const PREAMP_MIN_DB = -30;
export const PREAMP_MAX_DB = 12;
export const MAX_BANDS = 31;
export const DEFAULT_SAFETY_MARGIN_DB = 1.0;
export const WINDOWS_CAUDIO_LIMITER_DB = -0.14;
export const MAX_IMPORT_BYTES = 256 * 1024;
export const MAX_AUDIO_FILE_BYTES = 250 * 1024 * 1024;

export const FILTER_TYPE_META: Record<
  FilterType,
  { short: string; label: string; usesGain: boolean; apoCode: string }
> = {
  PK: { short: 'PK', label: 'Peaking Bell', usesGain: true, apoCode: 'PK' },
  LS: { short: 'LS', label: 'Low Shelf', usesGain: true, apoCode: 'LSC' },
  HS: { short: 'HS', label: 'High Shelf', usesGain: true, apoCode: 'HSC' },
  HP: { short: 'HP', label: 'High-Pass (12 dB/oct)', usesGain: false, apoCode: 'HPQ' },
  LP: { short: 'LP', label: 'Low-Pass (12 dB/oct)', usesGain: false, apoCode: 'LPQ' },
  NO: { short: 'NO', label: 'Notch', usesGain: false, apoCode: 'NO' },
  BP: { short: 'BP', label: 'Band-Pass', usesGain: false, apoCode: 'BP' },
  AP: { short: 'AP', label: 'All-Pass', usesGain: false, apoCode: 'AP' },
};

export interface EqBand {
  id: string;
  freq: number; // Hz (MIN_FREQ .. MAX_FREQ)
  gain: number; // dB (MIN_GAIN .. MAX_GAIN)
  q: number; // Quality factor (MIN_Q .. MAX_Q)
  type: FilterType;
  enabled: boolean;
  channel?: ChannelTarget; // defaults to 'all'
}

export type PresetCategory =
  | 'headphones'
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

export interface EqSlotState {
  presetId: string;
  basePresetId: string | null;
  isDirty: boolean;
  bands: EqBand[];
  autoPreamp: boolean;
  manualPreamp: number;
  channelBalanceDb: number; // -6 .. +6 dB (negative attenuates right, positive attenuates left)
}

export interface DeviceEqProfile {
  deviceSelector: string;
  deviceName: string;
  enabled: boolean;
  presetId: string;
  bands: EqBand[];
  autoPreamp: boolean;
  manualPreamp: number;
  channelBalanceDb: number;
}

export interface AutoSwitchRule {
  id: string;
  processName: string; // e.g., "VALORANT-Win64-Shipping.exe", "cs2.exe"
  presetId: string;
  enabled: boolean;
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
  isDefault?: boolean;
  sampleRate?: number;
}

export type ApoPlatform = 'windows' | 'web-preview' | 'unsupported-os';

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
  platform: ApoPlatform;
  message: string;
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
      channel: 'all',
    };
  });
}

export const CATEGORY_META: Record<
  PresetCategory,
  { label: string; shortLabel: string; description: string }
> = {
  headphones: {
    label: 'Headphone Models',
    shortLabel: 'Headphones',
    description: 'Model-specific parametric corrections inspired by measured headphone responses.',
  },
  gaming: {
    label: 'Gaming',
    shortLabel: 'Gaming',
    description: 'Positional footsteps, immersive RPGs, and competitive clarity.',
  },
  music: {
    label: 'Music & Reference',
    shortLabel: 'Music',
    description: 'Balanced studio and genre-specific musical tonal profiles.',
  },
  hardware: {
    label: 'Speakers & Hardware',
    shortLabel: 'Hardware',
    description: 'Laptop speaker protection, nearfield monitors, and desktop speakers.',
  },
  utility: {
    label: 'Utility & Cinema',
    shortLabel: 'Utility',
    description: 'Late-night loudness, fatigue reduction, cinema, and voice clarity.',
  },
  custom: {
    label: 'My Presets',
    shortLabel: 'Custom',
    description: 'Your personal saved and imported EQ profiles.',
  },
};
