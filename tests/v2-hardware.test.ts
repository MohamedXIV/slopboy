import test from 'node:test';
import assert from 'node:assert/strict';
import {
  V2_DEVICE_1000,
  V2_DEVICE_POCKET,
  V2_DEVICE_WIDE,
  V2_DEVICE_FOLD,
  V2_LCD_PALETTES,
  V2_PALETTES_16,
  V2_PALETTES_32,
  V2_SHELLS,
  V2_DEVICE_FAMILIES,
  V2_DEVICE_SHOWCASE,
  listV2HardwareProfiles,
  getV2HardwareProfile,
  getV2DeviceShowcase,
  getV2DefaultPalette,
  validateHardwareProfile,
  matchesCartridgeRequirements,
} from '../packages/hardware/src/v2.ts';

test('V2 emulates resolution and indexed colors only across all generations',()=>{
  const profiles = listV2HardwareProfiles();
  assert.deepEqual(
    profiles.map(p => p.id),
    ['slopboy-1000', 'slopboy-pocket', 'slopboy-wide', 'slopboy-fold'],
  );
  for (const profile of profiles) {
    assert.doesNotThrow(()=>validateHardwareProfile(profile));
    assert.equal('limits' in profile, false);
    assert.equal('audio' in profile, false);
    assert.equal('targetFramesPerSecond' in profile.display, false);
  }
  assert.deepEqual(V2_DEVICE_1000.display,{width:160,height:144,indexedColors:4});
  assert.deepEqual(V2_DEVICE_POCKET.display,{width:128,height:128,indexedColors:16});
  assert.deepEqual(V2_DEVICE_WIDE.display,{width:240,height:160,indexedColors:16});
  assert.deepEqual(V2_DEVICE_FOLD.display,{width:256,height:192,indexedColors:32});
  assert.deepEqual(
    V2_DEVICE_FAMILIES.filter(x=>x.status==='active').map(x=>x.id),
    ['vertical-slab','compact-slab','wide-slab','folding-slab'],
  );
});

test('cosmetics and multi-generation palettes match each device color depth',()=>{
  for(const palette of Object.values(V2_LCD_PALETTES)){
    assert.equal(palette.colors.length,V2_DEVICE_1000.display.indexedColors);
    for(const color of palette.colors)assert.match(color,/^#[a-fA-F0-9]{6}$/);
  }
  for(const palette of Object.values(V2_PALETTES_16)){
    assert.equal(palette.colors.length, 16);
    for(const color of palette.colors)assert.match(color,/^#[a-fA-F0-9]{6}$/);
  }
  for(const palette of Object.values(V2_PALETTES_32)){
    assert.equal(palette.colors.length, 32);
    for(const color of palette.colors)assert.match(color,/^#[a-fA-F0-9]{6}$/);
  }
  assert.equal(Object.values(V2_SHELLS).length,4);
  assert.deepEqual(V2_DEVICE_1000.display,{width:160,height:144,indexedColors:4});

  for (const profile of listV2HardwareProfiles()) {
    assert.equal(getV2HardwareProfile(profile.id)?.id, profile.id);
    const showcase = getV2DeviceShowcase(profile.id);
    assert.ok(showcase, `Missing showcase metadata for ${profile.id}`);
    assert.equal(showcase.family, profile.family);
    assert.ok(showcase.shells.length >= 4);
    assert.ok(showcase.palettes.length >= 2);
    for (const palette of showcase.palettes) {
      assert.equal(palette.colors.length, profile.display.indexedColors);
      for (const color of palette.colors) assert.match(color, /^#[a-fA-F0-9]{6}$/);
    }
    assert.equal(getV2DefaultPalette(profile.id).length, profile.display.indexedColors);
  }
  assert.equal(V2_DEVICE_SHOWCASE.length, listV2HardwareProfiles().length);
});

test('compatibility is display-only; controls are input-mapping metadata',()=>{
  const requirements={display:{width:160,height:144,indexedColors:4}};
  assert.equal(matchesCartridgeRequirements(V2_DEVICE_1000,requirements),true);
  assert.equal(matchesCartridgeRequirements(V2_DEVICE_1000,{display:{...requirements.display,indexedColors:2}}),true);
  assert.equal(matchesCartridgeRequirements(V2_DEVICE_1000,{display:{...requirements.display,indexedColors:16}}),false);
  assert.equal(matchesCartridgeRequirements(V2_DEVICE_1000,{display:{...requirements.display,width:320}}),false);

  assert.equal(matchesCartridgeRequirements(V2_DEVICE_POCKET,{display:{width:128,height:128,indexedColors:16}}),true);
  assert.equal(matchesCartridgeRequirements(V2_DEVICE_WIDE,{display:{width:240,height:160,indexedColors:16}}),true);
  assert.equal(matchesCartridgeRequirements(V2_DEVICE_FOLD,{display:{width:256,height:192,indexedColors:32}}),true);
  assert.equal(matchesCartridgeRequirements(V2_DEVICE_FOLD,{display:{width:256,height:192,indexedColors:16}}),true);
  assert.equal(matchesCartridgeRequirements(V2_DEVICE_WIDE,{display:{width:240,height:160,indexedColors:32}}),false);
});

test('invalid display capabilities and duplicate control mapping are rejected',()=>{
  assert.throws(()=>validateHardwareProfile({...V2_DEVICE_1000,display:{...V2_DEVICE_1000.display,indexedColors:0}}),/display/);
  assert.throws(()=>validateHardwareProfile({...V2_DEVICE_1000,display:{...V2_DEVICE_1000.display,height:-1}}),/display/);
  assert.throws(()=>validateHardwareProfile({...V2_DEVICE_1000,inputs:['A','A']}),/input/);
});
