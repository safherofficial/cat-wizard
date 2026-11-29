import test from 'node:test';
import assert from 'node:assert/strict';
import { SPELL_VFX_PRESETS, FIREBALL_TRAIL_PRESET } from '../src/spell-vfx-config.js';

test('Fireball is the only active spell VFX preset', () => {
  assert.deepEqual(Object.keys(SPELL_VFX_PRESETS), ['Fireball']);
  const preset = SPELL_VFX_PRESETS.Fireball;
  assert.equal(preset.mode, 'burst');
  assert.ok(preset.count >= 40 && preset.count <= 100);
  assert.ok(preset.life[0] > 0 && preset.life[1] > preset.life[0]);
  assert.ok(preset.speed[0] >= 0 && preset.speed[1] >= preset.speed[0]);
  assert.ok(preset.size[0] > 0 && preset.size[1] >= preset.size[0]);
  assert.ok(preset.colors.length >= 3);
  assert.ok(preset.colors.every(color => /^#[0-9a-f]{6}$/i.test(color)));
});

test('Fireball trail emission remains bounded and distance-aware', () => {
  assert.ok(FIREBALL_TRAIL_PRESET.duration > 0 && FIREBALL_TRAIL_PRESET.duration <= 6);
  assert.ok(FIREBALL_TRAIL_PRESET.emissionRate > 0 && FIREBALL_TRAIL_PRESET.emissionRate <= 40);
  assert.ok(FIREBALL_TRAIL_PRESET.emissionDistance > 0);
  assert.ok(FIREBALL_TRAIL_PRESET.life[0] > 0);
  assert.ok(FIREBALL_TRAIL_PRESET.life[1] > FIREBALL_TRAIL_PRESET.life[0]);
  assert.ok(FIREBALL_TRAIL_PRESET.colors.length >= 3);
});
