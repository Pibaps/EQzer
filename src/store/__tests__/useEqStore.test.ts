import { beforeEach, describe, expect, it } from 'vitest';
import { useEqStore } from '../useEqStore';
import { BUILT_IN_PRESETS } from '../../data/presets';

describe('useEqStore — parametric, slots, Undo/Redo, CRUD, multi-device & auto-switch', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('isolates Slot A and Slot B preamps and copies slot cleanly', () => {
    const store = useEqStore.getState();
    store.setActiveSlot('A');
    store.setManualPreamp(-5.0);
    store.setChannelBalanceDb(-1.5);

    store.setActiveSlot('B');
    store.setManualPreamp(-1.0);
    expect(useEqStore.getState().slotA.manualPreamp).toBe(-5.0);
    expect(useEqStore.getState().slotB.manualPreamp).toBe(-1.0);

    store.setActiveSlot('A');
    store.copyActiveSlotToOther();
    expect(useEqStore.getState().slotB.manualPreamp).toBe(-5.0);
    expect(useEqStore.getState().slotB.channelBalanceDb).toBe(-1.5);
  });

  it('supports parametric band CRUD, solo, flatten, revert, and Undo/Redo', () => {
    const store = useEqStore.getState();
    store.selectPreset(BUILT_IN_PRESETS[1]);
    const initialCount = useEqStore.getState().getActiveSlotState().bands.length;

    const added = store.addBand(3500, -3.0, 'PK', 3.5);
    expect(added).not.toBeNull();
    expect(useEqStore.getState().getActiveSlotState().bands.length).toBe(initialCount + 1);
    expect(useEqStore.getState().getActiveSlotState().isDirty).toBe(true);

    if (added) {
      store.updateBand(added.id, { freq: 4000, gain: -4.0, q: 4.0, channel: 'L' }, true);
      store.setSoloBandId(added.id);
      expect(useEqStore.getState().soloBandId).toBe(added.id);
      store.setSoloBandId(added.id);
      expect(useEqStore.getState().soloBandId).toBeNull();

      store.removeBand(added.id);
      expect(useEqStore.getState().getActiveSlotState().bands.length).toBe(initialCount);
    }

    expect(store.undo()).toBe(true);
    expect(store.redo()).toBe(true);

    store.flattenActiveSlot();
    expect(
      useEqStore
        .getState()
        .getActiveSlotState()
        .bands.every((b) => b.gain === 0)
    ).toBe(true);

    store.revertActiveSlot();
    expect(useEqStore.getState().getActiveSlotState().isDirty).toBe(false);
  });

  it('supports full Custom Preset CRUD, restore, favorites, multi-device profiles, and auto-switch rules', () => {
    const store = useEqStore.getState();
    const created = store.saveCustomPreset('Test Custom', 'Notes', 'Headphones');
    expect(useEqStore.getState().customPresets.some((p) => p.id === created.id)).toBe(true);

    store.renameCustomPreset(created.id, 'Renamed Custom');
    expect(useEqStore.getState().customPresets.find((p) => p.id === created.id)?.name).toBe(
      'Renamed Custom'
    );

    expect(store.updateCustomPreset(created.id)).toBe(true);

    const dup = store.duplicatePreset(created);
    expect(dup.name).toContain('(Copy)');

    store.toggleFavorite(created.id);
    expect(useEqStore.getState().favorites).toContain(created.id);

    const removed = store.deleteCustomPreset(created.id);
    expect(removed?.id).toBe(created.id);
    if (removed) store.restoreCustomPreset(removed);
    expect(useEqStore.getState().customPresets.some((p) => p.id === created.id)).toBe(true);

    // Multi-device profile
    store.upsertDeviceProfile({
      deviceSelector: 'Speakers',
      deviceName: 'Speakers',
      enabled: true,
      presetId: created.id,
      bands: created.bands,
      autoPreamp: true,
      manualPreamp: 0,
      channelBalanceDb: 0,
    });
    store.toggleDeviceProfile('Speakers');
    expect(
      useEqStore.getState().deviceProfiles.find((d) => d.deviceSelector === 'Speakers')?.enabled
    ).toBe(false);
    store.removeDeviceProfile('Speakers');
    expect(useEqStore.getState().deviceProfiles).toHaveLength(0);

    // Auto-Switch rules & settings
    store.setAutoSwitchEnabled(true);
    store.addAutoSwitchRule('cs2.exe', BUILT_IN_PRESETS[0].id);
    const ruleId = useEqStore.getState().autoSwitchRules[0].id;
    store.toggleAutoSwitchRule(ruleId);
    expect(useEqStore.getState().autoSwitchRules[0].enabled).toBe(false);
    store.removeAutoSwitchRule(ruleId);

    store.setTheme('dark');
    store.setGraphScaleDb(18);
    store.setSampleRate(96000);
    store.setSafetyMarginDb(1.5);
    store.setLoudnessMatch(true);
    store.setCloseToTray(false);
    store.setAutostart(true);
    store.setMasterEnabled(false);
    store.toggleMasterEnabled();
    expect(useEqStore.getState().masterEnabled).toBe(true);
  });

  it('detaches dangling basePresetId on delete, deduplicates batch imports, and normalizes Auto-Switch rules', () => {
    const store = useEqStore.getState();
    const saved = store.saveCustomPreset('Temp Curve', 'Notes');
    expect(useEqStore.getState().getActiveSlotState().basePresetId).toBe(saved.id);

    store.deleteCustomPreset(saved.id);
    expect(useEqStore.getState().getActiveSlotState().basePresetId).toBeNull();

    // Importing two presets with the same ID in one batch must produce two unique IDs
    const importedCount = store.importCustomPresets([
      { ...saved, id: 'dup-batch-id', name: 'Batch 1' },
      { ...saved, id: 'dup-batch-id', name: 'Batch 2' },
    ]);
    expect(importedCount).toBe(2);
    const ids = useEqStore.getState().customPresets.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);

    // Full Windows paths normalize to basename and upsert case-insensitively
    store.addAutoSwitchRule('C:\\Program Files\\Game\\Valorant.exe', BUILT_IN_PRESETS[0].id);
    store.addAutoSwitchRule('valorant.exe', BUILT_IN_PRESETS[1].id);
    const rules = useEqStore
      .getState()
      .autoSwitchRules.filter((r) => r.processName.toLowerCase() === 'valorant.exe');
    expect(rules).toHaveLength(1);
    expect(rules[0].presetId).toBe(BUILT_IN_PRESETS[1].id);
  });
});
