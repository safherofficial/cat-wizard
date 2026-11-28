import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createFireballVisual,
  updateFireballVisual,
  FIREBALL_VISUAL_SPEC
} from '../src/fireball-visual.js';

test('Fireball is built from flame geometry, a molten shell and a hot core', () => {
  const glow = new THREE.Texture();
  const fireball = createFireballVisual(THREE, glow);

  assert.equal(fireball.name, 'IncandescentFireball');
  assert.equal(FIREBALL_VISUAL_SPEC.flameTongues, 12);
  assert.equal(FIREBALL_VISUAL_SPEC.hasHotCore, true);
  assert.equal(FIREBALL_VISUAL_SPEC.hasIncandescentShell, true);
  assert.equal(FIREBALL_VISUAL_SPEC.hasTrailingFlames, true);

  const flames = fireball.getObjectByName('FireballFlameTongues');
  const shell = fireball.getObjectByName('MoltenFireShell');
  const core = fireball.getObjectByName('MoltenCore');
  const hotCore = fireball.getObjectByName('WhiteHotCenter');

  assert.ok(flames?.isInstancedMesh);
  assert.equal(flames.count, 12);
  assert.ok(flames.geometry.getAttribute('color'));
  assert.ok(shell?.isMesh);
  assert.ok(core?.isMesh);
  assert.ok(hotCore?.isMesh);
  assert.ok(fireball.children.some(child => child.isSprite));

  fireball.traverse(node => {
    node.geometry?.dispose();
    if (node.material) {
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        material.dispose();
      }
    }
  });
  glow.dispose();
});

test('Fireball flames animate with finite instance transforms', () => {
  const glow = new THREE.Texture();
  const fireball = createFireballVisual(THREE, glow);
  const flames = fireball.getObjectByName('FireballFlameTongues');
  const before = flames.instanceMatrix.array.slice();

  updateFireballVisual(THREE, fireball, .17);
  const after = flames.instanceMatrix.array;

  assert.equal(after.length, before.length);
  assert.ok(after.every(Number.isFinite));
  assert.ok(after.some((value, index) => Math.abs(value - before[index]) > 1e-6));

  fireball.traverse(node => {
    node.geometry?.dispose();
    if (node.material) {
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        material.dispose();
      }
    }
  });
  glow.dispose();
});

test('updating an unrelated group safely does nothing', () => {
  assert.doesNotThrow(() => updateFireballVisual(THREE, new THREE.Group(), 1));
  assert.doesNotThrow(() => updateFireballVisual(THREE, null, 1));
});
