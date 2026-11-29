import test from 'node:test';
import assert from 'node:assert/strict';
import { SPELL_VFX_PRESETS, FIREBALL_TRAIL_PRESET } from '../src/spell-vfx-config.js';

const EXPECTED_SPELLS = ['Fireball', 'Thunderbolt', 'Frost', 'Gravity', 'Chaos'];

test('every playable spell has a dedicated procedural VFX preset', () => {
  assert.deepEqual(Object.keys(SPELL_VFX_PRESETS), EXPECTED_SPELLS);
  for (const spell of EXPECTED_SPELLS) {
    const preset = SPELL_VFX_PRESETS[spell];
    assert.ok(['burst', 'orbit'].includes(preset.mode), spell + ' has a supported emitter mode');
    assert.equal(preset.life.length, 2);
    assert.ok(preset.life[0] > 0 && preset.life[1] > preset.life[0], spell + ' has a valid particle lifetime');
    assert.ok(preset.speed[0] >= 0 && preset.speed[1] >= preset.speed[0], spell + ' has a valid speed range');
    assert.ok(preset.size[0] > 0 && preset.size[1] >= preset.size[0], spell + ' has a valid size range');
    assert.ok(preset.colors.length >= 3, spell + ' has a multi-stage color gradient');
    assert.ok(preset.colors.every(color => /^#[0-9a-f]{6}$/i.test(color)), spell + ' colors are valid hex colors');
  }
});

test('burst spells have bounded particle counts and Gravity uses a finite orbit emitter', () => {
  for (const [spell, preset] of Object.entries(SPELL_VFX_PRESETS)) {
    if (spell === 'Gravity') {
      assert.equal(preset.mode, 'orbit');
      assert.ok(preset.rate > 0 && preset.rate <= 80);
      assert.ok(preset.duration > 0 && preset.duration <= 1.5);
      assert.ok(preset.orbit[1] > preset.orbit[0]);
      assert.deepEqual(preset.orbitAxis, [0, 0, 1]);
    } else {
      assert.equal(preset.mode, 'burst');
      assert.ok(preset.count >= 40 && preset.count <= 100);
    }
  }
});

test('Fireball flight trail is a short-lived, distance-aware emission', () => {
  assert.ok(FIREBALL_TRAIL_PRESET.duration > 0 && FIREBALL_TRAIL_PRESET.duration <= 6);
  assert.ok(FIREBALL_TRAIL_PRESET.emissionRate > 0 && FIREBALL_TRAIL_PRESET.emissionRate <= 40);
  assert.ok(FIREBALL_TRAIL_PRESET.emissionDistance > 0);
  assert.ok(FIREBALL_TRAIL_PRESET.life[0] > 0);
  assert.ok(FIREBALL_TRAIL_PRESET.life[1] > FIREBALL_TRAIL_PRESET.life[0]);
  assert.ok(FIREBALL_TRAIL_PRESET.colors.length >= 3);
});
