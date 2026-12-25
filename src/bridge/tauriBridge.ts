import { ApoStatus } from '../types/eq';

export interface BridgeActionResult {
  ok: boolean;
  message: string;
}

const DESKTOP_ONLY_MESSAGE = 'Available inside the Windows 11 EQzer desktop app.';

function isTauriEnv(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

async function invokeAction(
  cmd: string,
  args?: Record<string, unknown>
): Promise<BridgeActionResult> {
  if (!isTauriEnv()) {
    return {
      ok: false,
      message: DESKTOP_ONLY_MESSAGE,
    };
  }
  try {
    return await invokeTauri<BridgeActionResult>(cmd, args);
  } catch (err) {
    return {
      ok: false,
      message: String(err),
    };
  }
}

export async function getApoStatus(): Promise<ApoStatus> {
  if (!isTauriEnv()) {
    return {
      installed: false,
      installPath: 'C:\\Program Files\\EqualizerAPO',
      configPath: 'C:\\Program Files\\EqualizerAPO\\config\\eqzer.txt',
      mainConfigPath: 'C:\\Program Files\\EqualizerAPO\\config\\config.txt',
      configWritable: false,
      eqzerIncludeActive: false,
      hooked: false,
      hasDeviceSelector: false,
      apoActiveDeviceCount: 0,
      devices: [
        {
          id: 'preview-inzone-h9-ii',
          name: 'INZONE H9 II - Game',
          connectionName: 'INZONE H9 II - Game',
          apoSelector: 'INZONE H9 II - Game',
          apoInstalled: false,
          apoMode: 'SFX/EFX',
          enhancementsDisabled: false,
          isActive: true,
        },
        {
          id: 'preview-realtek-speakers',
          name: 'Speakers (Realtek Audio)',
          connectionName: 'Speakers',
          apoSelector: 'Speakers Realtek Audio',
          apoInstalled: false,
          apoMode: 'SFX/EFX',
          enhancementsDisabled: false,
          isActive: true,
        },
      ],
      detectedDevices: ['INZONE H9 II - Game', 'Speakers Realtek Audio'],
      warnings: [],
      platform: 'web-preview',
      message:
        'Preview mode — export or copy eqzer.txt, or run the Windows 11 desktop build for live zero-hijack APO sync.',
    };
  }
  try {
    return await invokeTauri<ApoStatus>('get_apo_status');
  } catch (err) {
    const errorMsg = String(err);
    return {
      installed: false,
      installPath: 'C:\\Program Files\\EqualizerAPO',
      configPath: 'C:\\Program Files\\EqualizerAPO\\config\\eqzer.txt',
      mainConfigPath: 'C:\\Program Files\\EqualizerAPO\\config\\config.txt',
      configWritable: false,
      eqzerIncludeActive: false,
      hooked: false,
      hasDeviceSelector: false,
      apoActiveDeviceCount: 0,
      devices: [],
      detectedDevices: [],
      warnings: [errorMsg],
      platform: 'windows',
      message: errorMsg,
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
      message: enabled
        ? `Preview synced (${presetName})`
        : 'Preview bypassed (OFF)',
    };
  }
  try {
    return await invokeTauri<BridgeActionResult>('apply_apo_config', {
      configContent,
      enabled,
      presetName,
    });
  } catch (err) {
    return {
      ok: false,
      message: String(err),
    };
  }
}

export async function installApoInclude(): Promise<BridgeActionResult> {
  return invokeAction('install_apo_include');
}

export async function removeApoInclude(): Promise<BridgeActionResult> {
  return invokeAction('remove_apo_include');
}

export async function installApoEngine(): Promise<BridgeActionResult> {
  return invokeAction('install_apo_engine');
}

export async function openApoConfigurator(): Promise<BridgeActionResult> {
  return invokeAction('open_apo_configurator');
}

export async function fixApoPermissions(): Promise<BridgeActionResult> {
  return invokeAction('fix_apo_permissions');
}

export async function restartAudioService(): Promise<BridgeActionResult> {
  return invokeAction('restart_audio_service');
}

export async function openSoundSettings(): Promise<BridgeActionResult> {
  return invokeAction('open_sound_settings');
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriEnv()) {
    try {
      await invokeTauri('open_url', { url });
      return;
    } catch {
      // Fallback below
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
