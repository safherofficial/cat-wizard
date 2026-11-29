import test from 'node:test';
import assert from 'node:assert/strict';
import { SPELL_VFX_PRESETS, FIREBALL_TRAIL_PRESET, FIREBALL_SMOKE_TRAIL_PRESET } from '../src/spell-vfx-config.js';

test('Fireball has a bounded flame burst and a separate impact smoke preset', () => {
  assert.deepEqual(Object.keys(SPELL_VFX_PRESETS), ['Fireball', 'FireballSmoke']);
  const preset = SPELL_VFX_PRESETS.Fireball;
  assert.equal(preset.mode, 'burst');
  assert.ok(preset.count >= 40 && preset.count <= 120);
  assert.ok(preset.life[0] > 0 && preset.life[1] > preset.life[0]);
  assert.ok(preset.speed[0] >= 0 && preset.speed[1] >= preset.speed[0]);
  assert.ok(preset.size[0] > 0 && preset.size[1] >= preset.size[0]);
  assert.ok(preset.colors.length >= 3);
  assert.ok(preset.colors.every(color => /^#[0-9a-f]{6}$/i.test(color)));

  const smoke = SPELL_VFX_PRESETS.FireballSmoke;
  assert.equal(smoke.mode, 'burst');
  assert.ok(smoke.count >= 16 && smoke.count <= 48);
  assert.ok(smoke.life[0] >= 1 && smoke.life[1] > smoke.life[0]);
  assert.ok(smoke.speed[0] >= 0 && smoke.speed[1] >= smoke.speed[0]);
  assert.ok(smoke.size[0] > preset.size[0]);
  assert.ok(smoke.colors.every(color => /^#[0-9a-f]{6}$/i.test(color)));
  assert.equal(smoke.blending, 'normal');
});

test('Fireball smoke trail stays low-count and uses normal alpha blending', () => {
  const smoke = FIREBALL_SMOKE_TRAIL_PRESET;
  assert.ok(smoke.duration > 0 && smoke.duration <= 6);
  assert.ok(smoke.emissionRate >= 4 && smoke.emissionRate <= 18);
  assert.ok(smoke.emissionDistance > 0);
  assert.ok(smoke.life[0] >= 0.5 && smoke.life[1] > smoke.life[0]);
  assert.ok(smoke.size[0] > 0 && smoke.size[1] > smoke.size[0]);
  assert.equal(smoke.blending, 'normal');
  assert.ok(smoke.colors.every(color => /^#[0-9a-f]{6}$/i.test(color)));
});

test('Fireball trail emission remains bounded and distance-aware', () => {
  assert.ok(FIREBALL_TRAIL_PRESET.duration > 0 && FIREBALL_TRAIL_PRESET.duration <= 6);
  assert.ok(FIREBALL_TRAIL_PRESET.emissionRate > 0 && FIREBALL_TRAIL_PRESET.emissionRate <= 40);
  assert.ok(FIREBALL_TRAIL_PRESET.emissionDistance > 0);
  assert.ok(FIREBALL_TRAIL_PRESET.life[0] > 0);
  assert.ok(FIREBALL_TRAIL_PRESET.life[1] > FIREBALL_TRAIL_PRESET.life[0]);
  assert.ok(FIREBALL_TRAIL_PRESET.colors.length >= 3);
});
