import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_PRESETS,
  LEGACY_PRESETS_STORAGE_KEY,
  createCustomPreset,
  deletePresetById,
  loadPresets,
  renamePresetById,
  savePresets,
} from './presetsStorage';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('loadPresets seeds all 6 Ready-Made Reciter Style Presets with exact acoustic calibration', () => {
  const store = createMemoryStorage();
  const presets = loadPresets(store);
  assert.equal(presets.length, 6);
  assert.equal(BUILT_IN_PRESETS.length, 6);

  const islam = presets.find((p) => p.id === 'preset-islam-sobhi');
  const mossad = presets.find((p) => p.id === 'preset-abdulrahman-mossad');
  const haram = presets.find((p) => p.id === 'preset-haram-makki');
  const broadcast = presets.find((p) => p.id === 'preset-broadcast-studio');
  const fajr = presets.find((p) => p.id === 'preset-fajr-deep');
  const nasheed = presets.find((p) => p.id === 'preset-nasheed-poetry');

  assert.ok(islam && islam.fineTune.reverbAmount === 26 && islam.profile.reverbDecaySec === 1.5 && islam.profile.reverbLowpassHz === 4200);
  assert.ok(mossad && mossad.fineTune.reverbAmount === 22 && mossad.profile.reverbDecaySec === 1.3 && mossad.profile.preDelayMs === 25);
  assert.ok(haram && haram.fineTune.reverbAmount === 34 && haram.profile.reverbDecaySec === 2.2);
  assert.ok(broadcast && broadcast.fineTune.reverbAmount === 14 && broadcast.profile.reverbDecaySec === 0.9);
  assert.ok(fajr && fajr.fineTune.reverbAmount === 28 && fajr.profile.reverbDecaySec === 1.7);
  assert.ok(nasheed && nasheed.fineTune.reverbAmount === 25 && nasheed.profile.reverbDecaySec === 1.4);
});

test('loadPresets migrates legacy custom presets while upgrading built-in presets to v2', () => {
  const store = createMemoryStorage();
  const custom = createCustomPreset({
    name: 'تلاوتي المحفوظة قديماً',
    sourceName: 'old_ref.mp3',
    profile: BUILT_IN_PRESETS[0].profile,
  });
  store.setItem(LEGACY_PRESETS_STORAGE_KEY, JSON.stringify([custom]));

  const loaded = loadPresets(store);
  assert.equal(loaded.length, 7);
  assert.equal(loaded[0].name, 'تلاوتي المحفوظة قديماً');
});

test('createCustomPreset validates non-empty name and persists across reload', () => {
  const store = createMemoryStorage();
  const initial = loadPresets(store);

  assert.throws(() =>
    createCustomPreset({
      name: '   ',
      sourceName: 'test.wav',
      profile: BUILT_IN_PRESETS[0].profile,
    })
  );

  const custom = createCustomPreset({
    name: 'هندسة تلاوة الفجر',
    sourceName: 'fajr_ref.mp3',
    profile: BUILT_IN_PRESETS[0].profile,
  });

  const next = [custom, ...initial];
  savePresets(next, store);

  const reloaded = loadPresets(store);
  assert.equal(reloaded.length, initial.length + 1);
  assert.equal(reloaded[0].name, 'هندسة تلاوة الفجر');

  const renamed = renamePresetById(reloaded, custom.id, 'تلاوة مكة المكرمة');
  assert.equal(renamed[0].name, 'تلاوة مكة المكرمة');

  const afterDelete = deletePresetById(renamed, custom.id);
  assert.equal(afterDelete.length, initial.length);
});
