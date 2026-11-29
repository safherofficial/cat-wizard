import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createFireballImpactVisuals,
  updateFireballImpactVisual,
  createFireballLaunchVisuals,
  updateFireballLaunchVisual,
  FIREBALL_IMPACT_VISUAL_SPEC
} from '../src/fireball-impact.js';

function disposeEffects(effects, texture) {
  for (const effect of effects) {
    effect.object.traverse(node => {
      node.geometry?.dispose();
      if (node.material) {
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        materials.forEach(material => material.dispose());
      }
    });
  }
  texture.dispose();
}

test('Fireball impact layers a hot flash, ground bloom, rising plume and short-range light', () => {
  const texture = new THREE.Texture();
  const point = { x: 4, y: 3, z: -2 };
  const effects = createFireballImpactVisuals(THREE, texture, point, 1.4, 3.8);

  assert.deepEqual(effects.map(effect => effect.kind), [
    'impact-flash',
    'impact-ground-glow',
    'impact-plume',
    'impact-light'
  ]);
  assert.equal(effects[0].duration, FIREBALL_IMPACT_VISUAL_SPEC.flashDuration);
  assert.equal(effects[1].duration, FIREBALL_IMPACT_VISUAL_SPEC.groundGlowDuration);
  assert.equal(effects[2].duration, FIREBALL_IMPACT_VISUAL_SPEC.plumeDuration);
  assert.equal(effects[3].duration, FIREBALL_IMPACT_VISUAL_SPEC.lightDuration);

  const [flash, groundGlow, plume, light] = effects;
  assert.equal(flash.object.name, 'FireballImpactFlash');
  assert.equal(flash.object.isSprite, true);
  assert.equal(flash.object.material.map, texture);
  assert.equal(flash.object.material.blending, THREE.AdditiveBlending);
  assert.equal(flash.object.material.depthWrite, false);
  assert.ok(flash.object.position.y > point.y);

  assert.equal(groundGlow.object.name, 'FireballImpactGroundGlow');
  assert.equal(groundGlow.object.isMesh, true);
  assert.equal(groundGlow.object.geometry.type, 'PlaneGeometry');
  assert.equal(groundGlow.object.material.map, texture);
  assert.equal(groundGlow.object.material.blending, THREE.AdditiveBlending);
  assert.equal(groundGlow.object.material.depthWrite, false);
  assert.ok(Math.abs(groundGlow.object.rotation.x + Math.PI / 2) < 1e-8);
  assert.ok(Math.abs(groundGlow.object.position.y - 1.435) < 1e-8);

  assert.equal(plume.object.name, 'FireballImpactFlamePlume');
  assert.equal(plume.object.isSprite, true);
  assert.ok(plume.object.position.y > groundGlow.object.position.y);
  assert.equal(light.object.name, 'FireballImpactLight');
  assert.equal(light.object.isPointLight, true);
  assert.ok(light.object.distance >= 12);

  const initialFlashScale = flash.object.scale.x;
  const initialGroundScale = groundGlow.object.scale.x;
  const initialPlumeY = plume.object.position.y;
  updateFireballImpactVisual(flash, 0.16);
  updateFireballImpactVisual(groundGlow, 0.16);
  updateFireballImpactVisual(plume, 0.16);
  updateFireballImpactVisual(light, 0.16);

  assert.ok(flash.object.scale.x > initialFlashScale);
  assert.ok(flash.object.material.opacity > 0);
  assert.ok(groundGlow.object.scale.x > initialGroundScale);
  assert.ok(groundGlow.object.material.opacity > 0);
  assert.ok(plume.object.position.y > initialPlumeY);
  assert.ok(plume.object.material.opacity > 0);
  assert.ok(light.object.intensity < light.intensity);
  assert.ok(light.object.intensity > 0);

  for (const effect of effects) {
    updateFireballImpactVisual(effect, 1);
    if (effect.object.material) assert.equal(effect.object.material.opacity, 0);
  }
  assert.equal(light.object.intensity, 0);

  disposeEffects(effects, texture);
});

test('Fireball muzzle flash and directional pressure ring sell the staff launch', () => {
  const texture = new THREE.Texture();
  const origin = new THREE.Vector3(1, 2, 3);
  const direction = new THREE.Vector3(0.25, 0.35, -0.9).normalize();
  const effects = createFireballLaunchVisuals(THREE, texture, origin, direction);

  assert.deepEqual(effects.map(effect => effect.kind), ['launch-flash', 'launch-ring']);
  assert.equal(effects[0].object.name, 'FireballMuzzleFlash');
  assert.equal(effects[0].object.isSprite, true);
  assert.equal(effects[1].object.name, 'FireballMuzzlePressureRing');
  assert.equal(effects[1].object.isMesh, true);
  assert.equal(effects[1].object.material.blending, THREE.AdditiveBlending);
  assert.ok(effects[1].object.quaternion.angleTo(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction)
  ) < 1e-5);

  const initialFlashScale = effects[0].object.scale.x;
  const initialRingScale = effects[1].object.scale.x;
  updateFireballLaunchVisual(effects[0], 0.45);
  updateFireballLaunchVisual(effects[1], 0.45);
  assert.ok(effects[0].object.scale.x > initialFlashScale);
  assert.ok(effects[1].object.scale.x > initialRingScale);
  assert.ok(effects[0].object.material.opacity > 0);
  assert.ok(effects[1].object.material.opacity > 0);

  for (const effect of effects) {
    updateFireballLaunchVisual(effect, 1);
    assert.equal(effect.object.material.opacity, 0);
  }
  disposeEffects(effects, texture);
});

test('Fireball impact visuals reject invalid input and clamp animation progress', () => {
  const texture = new THREE.Texture();
  assert.deepEqual(createFireballImpactVisuals(THREE, texture, null, 0, 3), []);
  assert.deepEqual(createFireballImpactVisuals(THREE, texture, { x: 0, y: 0, z: 0 }, 0, -1), []);
  assert.deepEqual(createFireballLaunchVisuals(THREE, texture, null, { x: 0, y: 0, z: 1 }), []);

  const effects = createFireballImpactVisuals(
    THREE,
    texture,
    { x: 0, y: 0, z: 0 },
    0,
    2
  );
  assert.equal(effects.length, 4);
  assert.doesNotThrow(() => updateFireballImpactVisual(effects[0], 4));
  assert.equal(effects[0].object.material.opacity, 0);
  assert.doesNotThrow(() => updateFireballImpactVisual(effects[1], Number.NaN));
  assert.ok(Number.isFinite(effects[1].object.scale.x));
  assert.doesNotThrow(() => updateFireballImpactVisual(effects[3], 8));
  assert.equal(effects[3].object.intensity, 0);

  disposeEffects(effects, texture);
});
