import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createFireballVisual,
  updateFireballVisual,
  FIREBALL_VISUAL_SPEC
} from '../src/fireball-visual.js';

function disposeFireball(fireball, glow) {
  fireball.traverse(node => {
    node.geometry?.dispose();
    if (node.material) {
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        material.dispose();
      }
    }
  });
  glow.dispose();
}

test('Fireball has layered flame geometry, a hot core and instanced embers', () => {
  const glow = new THREE.Texture();
  const fireball = createFireballVisual(THREE, glow);

  assert.equal(fireball.name, 'IncandescentFireball');
  assert.equal(FIREBALL_VISUAL_SPEC.flameTongues, 28);
  assert.equal(FIREBALL_VISUAL_SPEC.trailingFlames, 6);
  assert.equal(FIREBALL_VISUAL_SPEC.innerFlames, 8);
  assert.equal(FIREBALL_VISUAL_SPEC.emberSparks, 12);
  assert.equal(FIREBALL_VISUAL_SPEC.hasHotCore, true);
  assert.equal(FIREBALL_VISUAL_SPEC.hasIncandescentShell, true);
  assert.equal(FIREBALL_VISUAL_SPEC.hasLayeredFlames, true);
  assert.equal(FIREBALL_VISUAL_SPEC.hasTrailingFlames, true);
  assert.equal(FIREBALL_VISUAL_SPEC.hasVolumetricFlame, true);
  assert.equal(FIREBALL_VISUAL_SPEC.volumetricRaymarchSteps, 18);
  assert.equal(FIREBALL_VISUAL_SPEC.proceduralTurbulenceLayers, 2);

  const volume = fireball.getObjectByName('FireballRaymarchedFlame');
  assert.ok(volume?.isMesh);
  assert.ok(volume.material?.isShaderMaterial);
  assert.equal(volume.material.glslVersion, THREE.GLSL3);
  assert.equal(volume.material.side, THREE.BackSide);
  assert.equal(volume.material.blending, THREE.AdditiveBlending);
  assert.equal(volume.material.depthWrite, false);
  assert.ok(volume.scale.x >= 0.9 && volume.scale.z >= 1.8);
  assert.ok(volume.material.fragmentShader.includes('const int STEPS = 18'));
  assert.ok(volume.material.fragmentShader.includes('valueNoise'));

  const outerGlow = fireball.getObjectByName('FireballOuterGlow');
  const innerGlow = fireball.getObjectByName('FireballInnerGlow');
  assert.ok(outerGlow.scale.x >= 4);
  assert.ok(innerGlow.scale.x >= 1.6);
  assert.ok(fireball.getObjectByName('FireballEmbers')?.isInstancedMesh);

  const flames = fireball.getObjectByName('FireballFlameTongues');
  const embers = fireball.getObjectByName('FireballEmbers');
  const shell = fireball.getObjectByName('MoltenFireShell');
  const core = fireball.getObjectByName('MoltenCore');
  const hotCore = fireball.getObjectByName('WhiteHotCenter');

  assert.ok(flames?.isInstancedMesh);
  assert.equal(flames.count, 28);
  assert.ok(flames.geometry.getAttribute('color'));
  assert.ok(flames.instanceColor);
  assert.ok(embers?.isInstancedMesh);
  assert.equal(embers.count, 12);
  assert.ok(shell?.isMesh);
  assert.ok(core?.isMesh);
  assert.ok(hotCore?.isMesh);
  assert.equal(fireball.getObjectByName('FireballOuterGlow')?.isSprite, true);
  assert.equal(fireball.getObjectByName('FireballInnerGlow')?.isSprite, true);

  disposeFireball(fireball, glow);
});

test('Fireball flame layers and embers animate with finite instance transforms', () => {
  const glow = new THREE.Texture();
  const fireball = createFireballVisual(THREE, glow);
  const flames = fireball.getObjectByName('FireballFlameTongues');
  const embers = fireball.getObjectByName('FireballEmbers');
  const flamesBefore = flames.instanceMatrix.array.slice();
  const embersBefore = embers.instanceMatrix.array.slice();

  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
  camera.position.set(0, 0, -6);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  updateFireballVisual(THREE, fireball, 0.17, camera);

  const flameVolume = fireball.getObjectByName('FireballRaymarchedFlame');
  assert.equal(flameVolume.material.uniforms.uTime.value, 0.17);
  assert.ok(flameVolume.material.uniforms.uCameraLocal.value.toArray().every(Number.isFinite));

  const flamesAfter = flames.instanceMatrix.array;
  const embersAfter = embers.instanceMatrix.array;
  assert.equal(flamesAfter.length, flamesBefore.length);
  assert.equal(embersAfter.length, embersBefore.length);
  assert.ok(flamesAfter.every(Number.isFinite));
  assert.ok(embersAfter.every(Number.isFinite));
  assert.ok(flamesAfter.some((value, index) => Math.abs(value - flamesBefore[index]) > 1e-6));
  assert.ok(embersAfter.some((value, index) => Math.abs(value - embersBefore[index]) > 1e-6));

  disposeFireball(fireball, glow);
});

test('updating an unrelated group safely does nothing', () => {
  assert.doesNotThrow(() => updateFireballVisual(THREE, new THREE.Group(), 1));
  assert.doesNotThrow(() => updateFireballVisual(THREE, null, 1));
});
