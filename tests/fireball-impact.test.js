import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createFireballImpactVisuals,
  updateFireballImpactVisual,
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

test('Fireball impact layers a short hot flash over a wider ground bloom', () => {
  const texture = new THREE.Texture();
  const point = { x: 4, y: 3, z: -2 };
  const effects = createFireballImpactVisuals(THREE, texture, point, 1.4, 3.8);

  assert.deepEqual(effects.map(effect => effect.kind), [
    'impact-flash',
    'impact-ground-glow'
  ]);
  assert.equal(effects[0].duration, FIREBALL_IMPACT_VISUAL_SPEC.flashDuration);
  assert.equal(effects[1].duration, FIREBALL_IMPACT_VISUAL_SPEC.groundGlowDuration);

  const [flash, groundGlow] = effects;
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

  const initialFlashScale = flash.object.scale.x;
  const initialGroundScale = groundGlow.object.scale.x;
  updateFireballImpactVisual(flash, 0.16);
  updateFireballImpactVisual(groundGlow, 0.16);

  assert.ok(flash.object.scale.x > initialFlashScale);
  assert.ok(flash.object.material.opacity > 0);
  assert.ok(groundGlow.object.scale.x > initialGroundScale);
  assert.ok(groundGlow.object.material.opacity > 0);

  updateFireballImpactVisual(flash, 1);
  updateFireballImpactVisual(groundGlow, 1);
  assert.equal(flash.object.material.opacity, 0);
  assert.equal(groundGlow.object.material.opacity, 0);

  disposeEffects(effects, texture);
});

test('Fireball impact visuals reject invalid input and clamp animation progress', () => {
  const texture = new THREE.Texture();
  assert.deepEqual(createFireballImpactVisuals(THREE, texture, null, 0, 3), []);
  assert.deepEqual(createFireballImpactVisuals(THREE, texture, { x: 0, y: 0, z: 0 }, 0, -1), []);

  const effects = createFireballImpactVisuals(
    THREE,
    texture,
    { x: 0, y: 0, z: 0 },
    0,
    2
  );
  assert.equal(effects.length, 2);
  assert.doesNotThrow(() => updateFireballImpactVisual(effects[0], 4));
  assert.equal(effects[0].object.material.opacity, 0);
  assert.doesNotThrow(() => updateFireballImpactVisual(effects[1], Number.NaN));
  assert.ok(Number.isFinite(effects[1].object.scale.x));

  disposeEffects(effects, texture);
});
