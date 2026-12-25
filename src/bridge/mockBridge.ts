import { ApoStatus } from '../types/eq';

export const DEFAULT_APO_INSTALL_PATH = 'C:\\Program Files\\EqualizerAPO';
export const DEFAULT_APO_CONFIG_PATH = `${DEFAULT_APO_INSTALL_PATH}\\config\\eqzer.txt`;
export const DEFAULT_APO_MAIN_CONFIG_PATH = `${DEFAULT_APO_INSTALL_PATH}\\config\\config.txt`;

export function createPreviewApoStatus(): ApoStatus {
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
    devices: [
      {
        id: 'preview-headphones',
        name: 'Studio Headphones (USB DAC)',
        connectionName: 'Headphones',
        apoSelector: 'Studio Headphones',
        apoInstalled: false,
        apoMode: 'SFX/EFX',
        enhancementsDisabled: false,
        isActive: true,
        isDefault: true,
        sampleRate: 48000,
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
        isDefault: false,
        sampleRate: 48000,
      },
    ],
    detectedDevices: ['Studio Headphones', 'Speakers Realtek Audio'],
    warnings: [],
    platform: 'web-preview',
    message:
      'Browser preview mode — export eqzer.txt or run the Windows 11 desktop app for live zero-hijack APO sync.',
  };
}
