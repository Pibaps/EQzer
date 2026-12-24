import { ApoStatus } from '../types/eq';

function isTauriEnv(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function getApoStatus(): Promise<ApoStatus> {
  if (!isTauriEnv()) {
    return {
      installed: false,
      configPath: 'C:\\Program Files\\EqualizerAPO\\config\\eqzer.txt',
      eqzerIncludeActive: false,
      hooked: false,
      detectedDevices: ['INZONE H9 II - Game', 'Speakers (Realtek Audio)'],
      platform: 'web-preview',
      message: 'Preview mode — export or copy eqzer.txt, or run the Windows 11 desktop build for live zero-hijack APO sync.',
    };
  }
  return invokeTauri<ApoStatus>('get_apo_status');
}

export async function applyApoConfig(
  configContent: string,
  enabled: boolean,
  presetName: string
): Promise<{ ok: boolean; message: string }> {
  if (!isTauriEnv()) {
    return {
      ok: true,
      message: enabled
        ? `Preview synced (${presetName})`
        : 'Preview bypassed (OFF)',
    };
  }
  return invokeTauri<{ ok: boolean; message: string }>('apply_apo_config', {
    configContent,
    enabled,
    presetName,
  });
}

export async function installApoInclude(): Promise<{ ok: boolean; message: string }> {
  if (!isTauriEnv()) {
    return {
      ok: false,
      message: 'Available inside the Windows 11 EQzer desktop app.',
    };
  }
  return invokeTauri<{ ok: boolean; message: string }>('install_apo_include');
}

export async function removeApoInclude(): Promise<{ ok: boolean; message: string }> {
  if (!isTauriEnv()) {
    return {
      ok: false,
      message: 'Available inside the Windows 11 EQzer desktop app.',
    };
  }
  return invokeTauri<{ ok: boolean; message: string }>('remove_apo_include');
}

export async function installApoEngine(): Promise<{ ok: boolean; message: string }> {
  if (!isTauriEnv()) {
    return {
      ok: false,
      message: 'Disponible dans l’installeur Windows 11 EQzer (.exe).',
    };
  }
  return invokeTauri<{ ok: boolean; message: string }>('install_apo_engine');
}

export async function openApoConfigurator(): Promise<{ ok: boolean; message: string }> {
  if (!isTauriEnv()) {
    return {
      ok: false,
      message: 'Disponible dans l’installeur Windows 11 EQzer (.exe).',
    };
  }
  return invokeTauri<{ ok: boolean; message: string }>('open_apo_configurator');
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
