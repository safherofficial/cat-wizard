import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  FACTION_ARMOR_ACCENTS,
  SOLDIER_MODEL_HEIGHT,
  applyFactionArmorAccent,
  replaceSiegeTroopsWithSoldierModel
} from '../src/siege-soldiers.js';

function makeUnit(name) {
  const group = new THREE.Group();
  group.name = name;
  group.add(new THREE.Mesh(
    new THREE.CapsuleGeometry(0.2, 0.5, 2, 6),
    new THREE.MeshStandardMaterial({ color: '#888888' })
  ));
  return { id: name, alive: true, group, visual: null };
}

test('army armor accents are distinct red and blue faction shaders', () => {
  const blue = applyFactionArmorAccent(THREE, new THREE.MeshStandardMaterial(), 'attacker');
  const red = applyFactionArmorAccent(THREE, new THREE.MeshStandardMaterial(), 'defender');
  const shader = {
    fragmentShader: '#include <common>\nvoid main() {\n#include <metalnessmap_fragment>\n}'
  };

  blue.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /factionArmorMask/);
  assert.match(shader.fragmentShader, /factionArmorTint/);
  assert.match(shader.fragmentShader, /diffuseColor\.rgb/);
  assert.equal(blue.userData.siegeFactionArmorAccent, 'attacker');
  assert.equal(red.userData.siegeFactionArmorAccent, 'defender');
  assert.notEqual(blue.customProgramCacheKey(), red.customProgramCacheKey());
  assert.notEqual(FACTION_ARMOR_ACCENTS.attacker, FACTION_ARMOR_ACCENTS.defender);
});

test('a loaded soldier model replaces every fallback and remains grounded at army scale', () => {
  const source = new THREE.Group();
  source.add(new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 2.2, 0.55),
    new THREE.MeshStandardMaterial({ color: '#aaaaaa' })
  ));
  const attackers = [makeUnit('ally-1'), makeUnit('ally-2')];
  const defenders = [makeUnit('enemy-1')];

  const result = replaceSiegeTroopsWithSoldierModel(THREE, source, attackers, defenders);

  assert.deepEqual(result, { attackers: 2, defenders: 1, total: 3 });
  for (const [units, faction] of [[attackers, 'attacker'], [defenders, 'defender']]) {
    for (const unit of units) {
      assert.equal(unit.modelFaction, faction);
      assert.ok(unit.visual?.parent === unit.group);
      assert.equal(unit.visual.userData.siegePivotHeight, SOLDIER_MODEL_HEIGHT * 0.5,
        'the soldier model rotates around its centre of mass when thrown');
      assert.ok(unit.visual.userData.siegeHalfExtents.x > 0);
      assert.ok(Math.abs(unit.visual.userData.siegeHalfExtents.y - SOLDIER_MODEL_HEIGHT * 0.5) < 0.001);
      assert.ok(unit.visual.userData.siegeHalfExtents.z > 0);
      assert.equal(unit.group.children.length, 2, 'each troop keeps one ground shadow and one soldier model');
      const meshes = [];
      unit.visual.traverse(node => { if (node.isMesh) meshes.push(node); });
      assert.equal(meshes.length, 1);
      assert.equal(meshes[0].material.userData.siegeFactionArmorAccent, faction);
      const bounds = new THREE.Box3().setFromObject(unit.visual);
      assert.ok(Math.abs((bounds.max.y - bounds.min.y) - SOLDIER_MODEL_HEIGHT) < 0.001);
      assert.ok(Math.abs(bounds.min.y) < 0.001, 'soldier feet must align with the battlefield ground');
    }
  }
});

test('soldier material accent rejects unsupported factions', () => {
  assert.throws(
    () => applyFactionArmorAccent(THREE, new THREE.MeshStandardMaterial(), 'neutral'),
    { name: 'RangeError' }
  );
});
