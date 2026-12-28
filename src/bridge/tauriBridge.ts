import { ApoPlatform, ApoStatus, AudioDeviceInfo } from '../types/eq';
import {
  createPreviewApoStatus,
  DEFAULT_APO_CONFIG_PATH,
  DEFAULT_APO_INSTALL_PATH,
  DEFAULT_APO_MAIN_CONFIG_PATH,
} from './mockBridge';

export interface BridgeActionResult {
  ok: boolean;
  message: string;
  code?: string;
}

const DESKTOP_ONLY_MESSAGE = 'Available inside the Windows 11 EQzer desktop app.';
const DEFAULT_IPC_TIMEOUT_MS = 12_000;
const INTERACTIVE_IPC_TIMEOUT_MS = 60_000;

export function isTauriEnv(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`IPC timeout (${Math.round(timeoutMs / 1000)}s) while calling ${label}`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function invokeTauri<T>(
  cmd: string,
  args?: Record<string, unknown>,
  timeoutMs = DEFAULT_IPC_TIMEOUT_MS
): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return withTimeout(invoke<T>(cmd, args), timeoutMs, cmd);
}

function formatBackendError(err: unknown): { message: string; code?: string } {
  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (typeof obj.code === 'string' && typeof obj.details === 'string') {
      return { code: obj.code, message: obj.details };
    }
    if (typeof obj.message === 'string') {
      return {
        code: typeof obj.code === 'string' ? obj.code : undefined,
        message: obj.message,
      };
    }
  }
  return { message: err instanceof Error ? err.message : String(err) };
}

function validateDeviceInfo(raw: unknown): AudioDeviceInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (typeof d.id !== 'string' || typeof d.name !== 'string') return null;
  return {
    id: d.id,
    name: d.name,
    connectionName: typeof d.connectionName === 'string' ? d.connectionName : d.name,
    apoSelector: typeof d.apoSelector === 'string' ? d.apoSelector : d.name,
    apoInstalled: Boolean(d.apoInstalled),
    apoMode: typeof d.apoMode === 'string' ? d.apoMode : 'Unknown',
    enhancementsDisabled: Boolean(d.enhancementsDisabled),
    isActive: d.isActive !== false,
    isDefault: Boolean(d.isDefault),
    sampleRate: typeof d.sampleRate === 'number' && d.sampleRate > 0 ? d.sampleRate : undefined,
  };
}

export function validateApoStatus(raw: unknown): ApoStatus {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid APO status payload from backend.');
  }
  const s = raw as Record<string, unknown>;
  const platform: ApoPlatform =
    s.platform === 'windows' || s.platform === 'web-preview' || s.platform === 'unsupported-os'
      ? s.platform
      : 'windows';
  const devices = Array.isArray(s.devices)
    ? s.devices.map(validateDeviceInfo).filter((d): d is AudioDeviceInfo => d !== null)
    : [];
  return {
    installed: Boolean(s.installed),
    installPath: typeof s.installPath === 'string' ? s.installPath : DEFAULT_APO_INSTALL_PATH,
    configPath: typeof s.configPath === 'string' ? s.configPath : DEFAULT_APO_CONFIG_PATH,
    mainConfigPath:
      typeof s.mainConfigPath === 'string' ? s.mainConfigPath : DEFAULT_APO_MAIN_CONFIG_PATH,
    configWritable: Boolean(s.configWritable),
    eqzerIncludeActive: Boolean(s.eqzerIncludeActive),
    hooked: Boolean(s.hooked),
    hasDeviceSelector: Boolean(s.hasDeviceSelector),
    apoActiveDeviceCount: typeof s.apoActiveDeviceCount === 'number' ? s.apoActiveDeviceCount : 0,
    devices,
    detectedDevices: Array.isArray(s.detectedDevices)
      ? s.detectedDevices.filter((x): x is string => typeof x === 'string')
      : [],
    warnings: Array.isArray(s.warnings)
      ? s.warnings.filter((x): x is string => typeof x === 'string')
      : [],
    platform,
    message: typeof s.message === 'string' ? s.message : '',
  };
}

export function validateActionResult(raw: unknown): BridgeActionResult {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, message: 'Invalid response from backend.' };
  }
  const r = raw as Record<string, unknown>;
  return {
    ok: Boolean(r.ok),
    message: typeof r.message === 'string' ? r.message : '',
    code: typeof r.code === 'string' ? r.code : undefined,
  };
}

async function invokeAction(
  cmd: string,
  args?: Record<string, unknown>,
  timeoutMs = DEFAULT_IPC_TIMEOUT_MS
): Promise<BridgeActionResult> {
  if (!isTauriEnv()) {
    return { ok: false, message: DESKTOP_ONLY_MESSAGE, code: 'PREVIEW_MODE' };
  }
  try {
    const raw = await invokeTauri<unknown>(cmd, args, timeoutMs);
    return validateActionResult(raw);
  } catch (err) {
    const formatted = formatBackendError(err);
    return { ok: false, message: formatted.message, code: formatted.code };
  }
}

export async function getApoStatus(): Promise<ApoStatus> {
  if (!isTauriEnv()) {
    return createPreviewApoStatus();
  }
  try {
    const raw = await invokeTauri<unknown>('get_apo_status');
    return validateApoStatus(raw);
  } catch (err) {
    const formatted = formatBackendError(err);
    return {
      installed: false,
      installPath: DEFAULT_APO_INSTALL_PATH,
      configPath: DEFAULT_APO_CONFIG_PATH,
      mainConfigPath: DEFAULT_APO_MAIN_CONFIG_PATH,
      configWritable: false,
      eqzerIncludeActive: false,
      hooked: false,
      hasDeviceSelector: false,
      apoActiveDeviceCount: 0,
      devices: [],
      detectedDevices: [],
      warnings: [formatted.message],
      platform: 'windows',
      message: formatted.message,
    };
  }
}

export async function applyApoConfig(
  configContent: string,
  enabled: boolean,
  presetName: string
): Promise<BridgeActionResult> {
  if (!isTauriEnv()) {
    return {
      ok: true,
      code: 'PREVIEW_SYNC',
      message: enabled ? `Preview updated (${presetName})` : 'Preview bypassed (OFF)',
    };
  }
  return invokeAction('apply_apo_config', { configContent, enabled, presetName });
}

export async function installApoInclude(): Promise<BridgeActionResult> {
  return invokeAction('install_apo_include');
}

export async function removeApoInclude(): Promise<BridgeActionResult> {
  return invokeAction('remove_apo_include');
}

export async function installApoEngine(): Promise<BridgeActionResult> {
  return invokeAction('install_apo_engine', undefined, INTERACTIVE_IPC_TIMEOUT_MS);
}

export async function openApoConfigurator(): Promise<BridgeActionResult> {
  return invokeAction('open_apo_configurator');
}

export async function fixApoPermissions(): Promise<BridgeActionResult> {
  return invokeAction('fix_apo_permissions', undefined, INTERACTIVE_IPC_TIMEOUT_MS);
}

export async function restartAudioService(): Promise<BridgeActionResult> {
  return invokeAction('restart_audio_service', undefined, INTERACTIVE_IPC_TIMEOUT_MS);
}

export async function openSoundSettings(): Promise<BridgeActionResult> {
  return invokeAction('open_sound_settings');
}

export async function setCloseToTrayPreference(enabled: boolean): Promise<BridgeActionResult> {
  if (!isTauriEnv()) return { ok: true, message: 'Preview mode' };
  return invokeAction('set_close_to_tray', { enabled });
}

export async function getAutostartPreference(): Promise<boolean | null> {
  if (!isTauriEnv()) return null;
  try {
    const res = await invokeTauri<boolean>('get_autostart', undefined, 4000);
    return typeof res === 'boolean' ? res : null;
  } catch {
    return null;
  }
}

export async function setAutostartPreference(enabled: boolean): Promise<BridgeActionResult> {
  if (!isTauriEnv()) return { ok: false, message: DESKTOP_ONLY_MESSAGE };
  return invokeAction('set_autostart', { enabled });
}

export async function getForegroundProcessName(): Promise<string | null> {
  if (!isTauriEnv()) return null;
  try {
    const res = await invokeTauri<string | null>('get_foreground_process', undefined, 3000);
    return typeof res === 'string' && res.trim() ? res.trim() : null;
  } catch {
    return null;
  }
}

export async function exportDiagnosticLogs(): Promise<BridgeActionResult> {
  return invokeAction('export_diagnostic_logs');
}

export async function minimizeMainWindow(): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().minimize();
  } catch {
    // Ignore
  }
}

export async function toggleMaximizeMainWindow(): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().toggleMaximize();
  } catch {
    // Ignore
  }
}

export async function closeMainWindow(): Promise<void> {
  if (!isTauriEnv()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().close();
  } catch {
    // Ignore
  }
}
