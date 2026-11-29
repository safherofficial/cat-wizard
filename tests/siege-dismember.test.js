import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getSoldierDismembermentLayout,
  soldierFragmentPartForBone
} from '../src/siege-dismember.js';

test('fragment count scales up with Fireball damage severity', () => {
  const light = getSoldierDismembermentLayout(0.3);
  const medium = getSoldierDismembermentLayout(0.62);
  const heavy = getSoldierDismembermentLayout(1);

  assert.equal(light.tier, 'light');
  assert.equal(light.chunks.length, 3);
  assert.equal(medium.tier, 'medium');
  assert.equal(medium.chunks.length, 6);
  assert.equal(heavy.tier, 'heavy');
  assert.equal(heavy.chunks.length, 10);
});

test('the fragment layout covers the whole body without losing left/right identity', () => {
  const heavy = getSoldierDismembermentLayout(0.9);
  const parts = heavy.chunks.flatMap(chunk => chunk.parts);

  assert.equal(new Set(parts).size, parts.length);
  assert.ok(parts.includes('head'));
  assert.ok(parts.includes('torso'));
  assert.ok(parts.includes('upper-arm.L'));
  assert.ok(parts.includes('upper-arm.R'));
  assert.ok(parts.includes('lower-leg.L'));
  assert.ok(parts.includes('lower-leg.R'));
});

test('rig bone naming variants map to the correct anatomical fragment', () => {
  assert.equal(soldierFragmentPartForBone('head'), 'head');
  assert.equal(soldierFragmentPartForBone('neck'), 'head');
  assert.equal(soldierFragmentPartForBone('chest'), 'torso');
  assert.equal(soldierFragmentPartForBone('upper_armL'), 'upper-arm.L');
  assert.equal(soldierFragmentPartForBone('forearm.R'), 'forearm.R');
  assert.equal(soldierFragmentPartForBone('handL'), 'forearm.L');
  assert.equal(soldierFragmentPartForBone('thighR'), 'thigh.R');
  assert.equal(soldierFragmentPartForBone('foot.L'), 'lower-leg.L');
});
