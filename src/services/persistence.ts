import {
  AutoSwitchRule,
  ChannelTarget,
  DEFAULT_SAFETY_MARGIN_DB,
  DEFAULT_SAMPLE_RATE,
  DeviceEqProfile,
  EqBand,
  EqPreset,
  EqSlotState,
  FILTER_TYPE_META,
  FilterType,
  GraphScaleDb,
  MAX_BANDS,
  MAX_FREQ,
  MAX_GAIN,
  MAX_Q,
  MIN_FREQ,
  MIN_GAIN,
  MIN_Q,
  PREAMP_MAX_DB,
  PREAMP_MIN_DB,
  PresetCategory,
  SampleRateHz,
  ThemePreference,
} from '../types/eq';
import { BUILT_IN_PRESETS, DEFAULT_FAVORITE_IDS, DEFAULT_PRESET_ID } from '../data/presets';
import { clamp } from '../audio/dsp';

export const LEGACY_STORAGE_KEY_V1 = 'eqzer.v1.state';
export const SESSION_STORAGE_KEY = 'eqzer.v2.session';
export const PRESETS_STORAGE_KEY = 'eqzer.v2.presets';
export const CURRENT_SCHEMA_VERSION = 2;

export interface PersistedSession {
  masterEnabled: boolean;
  activeSlot: 'A' | 'B';
  selectedDeviceSelector: string;
  slotA: EqSlotState;
  slotB: EqSlotState;
  favorites: string[];
  deviceProfiles: DeviceEqProfile[];
  autoSwitchEnabled: boolean;
  autoSwitchRules: AutoSwitchRule[];
  theme: ThemePreference;
  graphScaleDb: GraphScaleDb;
  sampleRate: SampleRateHz;
  safetyMarginDb: number;
  loudnessMatch: boolean;
  closeToTray: boolean;
  autostart: boolean;
}

export interface PersistedState extends PersistedSession {
  customPresets: EqPreset[];
}

interface VersionedEnvelope<T> {
  version: number;
  data: T;
}

const VALID_FILTER_TYPES = new Set<string>(Object.keys(FILTER_TYPE_META));
const VALID_CHANNELS = new Set<string>(['all', 'L', 'R']);
const VALID_CATEGORIES = new Set<PresetCategory>([
  'headphones',
  'gaming',
  'music',
  'hardware',
  'utility',
  'custom',
]);
const VALID_SCALES = new Set<GraphScaleDb>([6, 12, 18, 24]);
const VALID_SAMPLE_RATES = new Set<SampleRateHz>([44100, 48000, 96000, 192000]);

export function cloneBands(bands: EqBand[]): EqBand[] {
  return bands.map((b) => ({ ...b, channel: b.channel ?? 'all' }));
}

export function sanitizeBand(raw: unknown, idx: number): EqBand | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  const freq = typeof b.freq === 'number' && Number.isFinite(b.freq) ? b.freq : null;
  const gain = typeof b.gain === 'number' && Number.isFinite(b.gain) ? b.gain : 0;
  const q = typeof b.q === 'number' && Number.isFinite(b.q) ? b.q : 1.41;
  if (freq === null) return null;

  const rawType = typeof b.type === 'string' ? b.type : 'PK';
  const type: FilterType = VALID_FILTER_TYPES.has(rawType) ? (rawType as FilterType) : 'PK';
  const rawChannel = typeof b.channel === 'string' ? b.channel : 'all';
  const channel: ChannelTarget = VALID_CHANNELS.has(rawChannel)
    ? (rawChannel as ChannelTarget)
    : 'all';

  return {
    id: typeof b.id === 'string' && b.id.trim() ? b.id : `band-${idx}`,
    freq: clamp(freq, MIN_FREQ, MAX_FREQ),
    gain: clamp(gain, MIN_GAIN, MAX_GAIN),
    q: clamp(q, MIN_Q, MAX_Q),
    type,
    enabled: typeof b.enabled === 'boolean' ? b.enabled : true,
    channel,
  };
}

export function sanitizeBands(raw: unknown): EqBand[] | null {
  if (!Array.isArray(raw)) return null;
  const bands = raw
    .slice(0, MAX_BANDS)
    .map((b, idx) => sanitizeBand(b, idx))
    .filter((b): b is EqBand => b !== null);
  return bands.length > 0 ? bands : null;
}

export function sanitizePreset(raw: unknown, idx: number): EqPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const bands = sanitizeBands(p.bands);
  if (!bands) return null;

  const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : `Custom ${idx + 1}`;
  const rawCat = typeof p.category === 'string' ? p.category : 'custom';
  const category: PresetCategory = VALID_CATEGORIES.has(rawCat as PresetCategory)
    ? (rawCat as PresetCategory)
    : 'custom';

  return {
    id: typeof p.id === 'string' && p.id.trim() ? p.id : `custom-${idx}`,
    name,
    subtitle: typeof p.subtitle === 'string' ? p.subtitle : 'Custom Preset',
    category,
    description: typeof p.description === 'string' ? p.description : 'User custom EQ profile.',
    tags: Array.isArray(p.tags)
      ? p.tags.filter((t): t is string => typeof t === 'string')
      : ['Custom'],
    preamp:
      typeof p.preamp === 'number' && Number.isFinite(p.preamp)
        ? clamp(p.preamp, PREAMP_MIN_DB, PREAMP_MAX_DB)
        : 0,
    autoPreamp: typeof p.autoPreamp === 'boolean' ? p.autoPreamp : true,
    recommendedDevice: typeof p.recommendedDevice === 'string' ? p.recommendedDevice : undefined,
    bands,
    isCustom: true,
    createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
  };
}

export function makeDefaultSlot(presetId = DEFAULT_PRESET_ID): EqSlotState {
  const preset = BUILT_IN_PRESETS.find((p) => p.id === presetId) ?? BUILT_IN_PRESETS[0];
  return {
    presetId: preset.id,
    basePresetId: preset.id,
    isDirty: false,
    bands: cloneBands(preset.bands),
    autoPreamp: preset.autoPreamp ?? true,
    manualPreamp: preset.preamp,
    channelBalanceDb: 0,
  };
}

export function createDefaultState(): PersistedState {
  const slotA = makeDefaultSlot(DEFAULT_PRESET_ID);
  const slotB = makeDefaultSlot('music-harman-tilt');
  return {
    masterEnabled: true,
    activeSlot: 'A',
    selectedDeviceSelector: 'all',
    slotA,
    slotB,
    customPresets: [],
    favorites: [...DEFAULT_FAVORITE_IDS],
    deviceProfiles: [],
    autoSwitchEnabled: false,
    autoSwitchRules: [],
    theme: 'system',
    graphScaleDb: 12,
    sampleRate: DEFAULT_SAMPLE_RATE,
    safetyMarginDb: DEFAULT_SAFETY_MARGIN_DB,
    loudnessMatch: false,
    closeToTray: true,
    autostart: false,
  };
}

function sanitizeSlot(raw: unknown, fallbackPresetId: string): EqSlotState {
  const fallback = makeDefaultSlot(fallbackPresetId);
  if (!raw || typeof raw !== 'object') return fallback;
  const s = raw as Record<string, unknown>;
  const bands = sanitizeBands(s.bands) ?? fallback.bands;
  return {
    presetId: typeof s.presetId === 'string' && s.presetId.trim() ? s.presetId : fallback.presetId,
    basePresetId:
      typeof s.basePresetId === 'string' && s.basePresetId.trim() ? s.basePresetId : null,
    isDirty: typeof s.isDirty === 'boolean' ? s.isDirty : false,
    bands,
    autoPreamp: typeof s.autoPreamp === 'boolean' ? s.autoPreamp : true,
    manualPreamp:
      typeof s.manualPreamp === 'number' && Number.isFinite(s.manualPreamp)
        ? clamp(s.manualPreamp, PREAMP_MIN_DB, PREAMP_MAX_DB)
        : 0,
    channelBalanceDb:
      typeof s.channelBalanceDb === 'number' && Number.isFinite(s.channelBalanceDb)
        ? clamp(s.channelBalanceDb, -6, 6)
        : 0,
  };
}

function sanitizeDeviceProfile(raw: unknown): DeviceEqProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const deviceSelector = typeof p.deviceSelector === 'string' ? p.deviceSelector.trim() : '';
  const bands = sanitizeBands(p.bands);
  if (!deviceSelector || !bands) return null;
  return {
    deviceSelector,
    deviceName:
      typeof p.deviceName === 'string' && p.deviceName.trim() ? p.deviceName : deviceSelector,
    enabled: typeof p.enabled === 'boolean' ? p.enabled : true,
    presetId: typeof p.presetId === 'string' ? p.presetId : DEFAULT_PRESET_ID,
    bands,
    autoPreamp: typeof p.autoPreamp === 'boolean' ? p.autoPreamp : true,
    manualPreamp:
      typeof p.manualPreamp === 'number' && Number.isFinite(p.manualPreamp)
        ? clamp(p.manualPreamp, PREAMP_MIN_DB, PREAMP_MAX_DB)
        : 0,
    channelBalanceDb:
      typeof p.channelBalanceDb === 'number' && Number.isFinite(p.channelBalanceDb)
        ? clamp(p.channelBalanceDb, -6, 6)
        : 0,
  };
}

function sanitizeAutoSwitchRule(raw: unknown, idx: number): AutoSwitchRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const processName = typeof r.processName === 'string' ? r.processName.trim() : '';
  const presetId = typeof r.presetId === 'string' ? r.presetId.trim() : '';
  if (!processName || !presetId) return null;
  return {
    id: typeof r.id === 'string' && r.id.trim() ? r.id : `rule-${idx}`,
    processName,
    presetId,
    enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
  };
}

function migrateFromV1(rawV1: Record<string, unknown>): PersistedState {
  const defaults = createDefaultState();
  const autoPreamp = typeof rawV1.autoPreamp === 'boolean' ? rawV1.autoPreamp : true;
  const manualPreamp =
    typeof rawV1.manualPreamp === 'number' && Number.isFinite(rawV1.manualPreamp)
      ? clamp(rawV1.manualPreamp, PREAMP_MIN_DB, PREAMP_MAX_DB)
      : 0;

  const bandsA = sanitizeBands(rawV1.bandsA) ?? defaults.slotA.bands;
  const bandsB = sanitizeBands(rawV1.bandsB) ?? defaults.slotB.bands;
  const presetIdA =
    typeof rawV1.presetIdA === 'string'
      ? rawV1.presetIdA
      : typeof rawV1.activePresetId === 'string'
        ? rawV1.activePresetId
        : defaults.slotA.presetId;
  const presetIdB = typeof rawV1.presetIdB === 'string' ? rawV1.presetIdB : defaults.slotB.presetId;

  const customPresets = Array.isArray(rawV1.customPresets)
    ? rawV1.customPresets
        .map((p, idx) => sanitizePreset(p, idx))
        .filter((p): p is EqPreset => p !== null)
    : [];

  return {
    ...defaults,
    masterEnabled: typeof rawV1.masterEnabled === 'boolean' ? rawV1.masterEnabled : true,
    activeSlot: rawV1.activeSlot === 'B' ? 'B' : 'A',
    selectedDeviceSelector:
      typeof rawV1.selectedDeviceSelector === 'string' && rawV1.selectedDeviceSelector.trim()
        ? rawV1.selectedDeviceSelector
        : 'all',
    slotA: {
      presetId: presetIdA,
      basePresetId: presetIdA === 'custom-live' ? null : presetIdA,
      isDirty: presetIdA === 'custom-live',
      bands: bandsA,
      autoPreamp,
      manualPreamp,
      channelBalanceDb: 0,
    },
    slotB: {
      presetId: presetIdB,
      basePresetId: presetIdB === 'custom-live' ? null : presetIdB,
      isDirty: presetIdB === 'custom-live',
      bands: bandsB,
      autoPreamp,
      manualPreamp,
      channelBalanceDb: 0,
    },
    customPresets,
    favorites: Array.isArray(rawV1.favorites)
      ? rawV1.favorites.filter((f): f is string => typeof f === 'string')
      : defaults.favorites,
  };
}

function backupCorruptPayload(key: string, raw: string): void {
  try {
    localStorage.setItem(`${key}.corrupt.${Date.now()}`, raw.slice(0, 16384));
  } catch {
    // Ignore backup failure if storage is full
  }
}

export function loadState(): PersistedState {
  const defaults = createDefaultState();
  try {
    const sessionRaw = localStorage.getItem(SESSION_STORAGE_KEY);
    const presetsRaw = localStorage.getItem(PRESETS_STORAGE_KEY);

    if (sessionRaw) {
      const parsedEnv = JSON.parse(sessionRaw) as Partial<
        VersionedEnvelope<Partial<PersistedSession>>
      >;
      if (parsedEnv && parsedEnv.version === CURRENT_SCHEMA_VERSION && parsedEnv.data) {
        const d = parsedEnv.data;
        let customPresets: EqPreset[] = [];
        if (presetsRaw) {
          try {
            const pEnv = JSON.parse(presetsRaw) as Partial<VersionedEnvelope<unknown[]>>;
            if (Array.isArray(pEnv?.data)) {
              customPresets = pEnv.data
                .map((p, idx) => sanitizePreset(p, idx))
                .filter((p): p is EqPreset => p !== null);
            }
          } catch {
            backupCorruptPayload(PRESETS_STORAGE_KEY, presetsRaw);
          }
        }

        const theme: ThemePreference =
          d.theme === 'light' || d.theme === 'dark' || d.theme === 'system' ? d.theme : 'system';
        const graphScaleDb: GraphScaleDb = VALID_SCALES.has(d.graphScaleDb as GraphScaleDb)
          ? (d.graphScaleDb as GraphScaleDb)
          : 12;
        const sampleRate: SampleRateHz = VALID_SAMPLE_RATES.has(d.sampleRate as SampleRateHz)
          ? (d.sampleRate as SampleRateHz)
          : DEFAULT_SAMPLE_RATE;

        return {
          masterEnabled: typeof d.masterEnabled === 'boolean' ? d.masterEnabled : true,
          activeSlot: d.activeSlot === 'B' ? 'B' : 'A',
          selectedDeviceSelector:
            typeof d.selectedDeviceSelector === 'string' && d.selectedDeviceSelector.trim()
              ? d.selectedDeviceSelector
              : 'all',
          slotA: sanitizeSlot(d.slotA, DEFAULT_PRESET_ID),
          slotB: sanitizeSlot(d.slotB, 'music-harman-tilt'),
          customPresets,
          favorites: Array.isArray(d.favorites)
            ? d.favorites.filter((f): f is string => typeof f === 'string')
            : defaults.favorites,
          deviceProfiles: Array.isArray(d.deviceProfiles)
            ? d.deviceProfiles
                .map((p) => sanitizeDeviceProfile(p))
                .filter((p): p is DeviceEqProfile => p !== null)
            : [],
          autoSwitchEnabled: typeof d.autoSwitchEnabled === 'boolean' ? d.autoSwitchEnabled : false,
          autoSwitchRules: Array.isArray(d.autoSwitchRules)
            ? d.autoSwitchRules
                .map((r, idx) => sanitizeAutoSwitchRule(r, idx))
                .filter((r): r is AutoSwitchRule => r !== null)
            : [],
          theme,
          graphScaleDb,
          sampleRate,
          safetyMarginDb:
            typeof d.safetyMarginDb === 'number' && Number.isFinite(d.safetyMarginDb)
              ? clamp(d.safetyMarginDb, 0.2, 3.0)
              : DEFAULT_SAFETY_MARGIN_DB,
          loudnessMatch: typeof d.loudnessMatch === 'boolean' ? d.loudnessMatch : false,
          closeToTray: typeof d.closeToTray === 'boolean' ? d.closeToTray : true,
          autostart: typeof d.autostart === 'boolean' ? d.autostart : false,
        };
      }
    }

    // Attempt automatic v1 -> v2 migration
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY_V1);
    if (legacyRaw) {
      try {
        const parsedV1 = JSON.parse(legacyRaw) as Record<string, unknown>;
        if (parsedV1 && typeof parsedV1 === 'object') {
          const migrated = migrateFromV1(parsedV1);
          saveStateNow(migrated);
          return migrated;
        }
      } catch {
        backupCorruptPayload(LEGACY_STORAGE_KEY_V1, legacyRaw);
      }
    }
  } catch {
    const sessionRaw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (sessionRaw) backupCorruptPayload(SESSION_STORAGE_KEY, sessionRaw);
  }
  return defaults;
}

export interface SaveResult {
  ok: boolean;
  error?: string;
}

export function saveStateNow(state: PersistedState): SaveResult {
  const { customPresets, ...session } = state;
  try {
    const sessionEnvelope: VersionedEnvelope<PersistedSession> = {
      version: CURRENT_SCHEMA_VERSION,
      data: session,
    };
    const presetsEnvelope: VersionedEnvelope<EqPreset[]> = {
      version: CURRENT_SCHEMA_VERSION,
      data: customPresets,
    };
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sessionEnvelope));
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presetsEnvelope));
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to save settings to local storage.';
    return { ok: false, error: message };
  }
}

export function clearAllPersistedState(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    localStorage.removeItem(PRESETS_STORAGE_KEY);
    localStorage.removeItem(LEGACY_STORAGE_KEY_V1);
  } catch {
    // Ignore
  }
}
