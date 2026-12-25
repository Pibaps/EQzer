import { describe, expect, it } from 'vitest';
import {
  applyApoConfig,
  getApoStatus,
  validateActionResult,
  validateApoStatus,
} from '../tauriBridge';

describe('tauriBridge — validation & preview mode', () => {
  it('returns preview ApoStatus outside Tauri without throwing', async () => {
    const status = await getApoStatus();
    expect(status.platform).toBe('web-preview');
    expect(status.devices.length).toBeGreaterThan(0);
  });

  it('returns preview sync result for applyApoConfig outside Tauri', async () => {
    const res = await applyApoConfig('# test', true, 'Studio Reference');
    expect(res.ok).toBe(true);
    expect(res.code).toBe('PREVIEW_SYNC');
  });

  it('validates ApoStatus payloads at runtime and rejects malformed inputs', () => {
    expect(() => validateApoStatus(null)).toThrow();
    const valid = validateApoStatus({
      installed: true,
      platform: 'windows',
      apoActiveDeviceCount: 2,
      devices: [{ id: 'd1', name: 'Headphones', apoInstalled: true }],
    });
    expect(valid.installed).toBe(true);
    expect(valid.devices).toHaveLength(1);
    expect(valid.devices[0].name).toBe('Headphones');
  });

  it('validates ActionResult safely', () => {
    expect(validateActionResult(null).ok).toBe(false);
    expect(validateActionResult({ ok: true, message: 'Done' })).toEqual({
      ok: true,
      message: 'Done',
      code: undefined,
    });
  });
});
