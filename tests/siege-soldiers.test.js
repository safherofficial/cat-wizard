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
      assert.equal(unit.visual.userData.siegeBoneCount, 0, 'plain non-rigged fixtures remain supported');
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


test('each soldier clone receives its own independent skeletal bones', () => {
  const source = new THREE.Group();
  const root = new THREE.Bone();
  root.name = 'root';
  const pelvis = new THREE.Bone();
  pelvis.name = 'pelvis';
  const upperArm = new THREE.Bone();
  upperArm.name = 'upper_arm.L';
  root.add(pelvis);
  pelvis.add(upperArm);
  source.add(root);
  const geometry = new THREE.BoxGeometry(0.8, 2.2, 0.55);
  const vertexCount = geometry.attributes.position.count;
  const skinIndices = new Uint16Array(vertexCount * 4);
  const skinWeights = new Float32Array(vertexCount * 4);
  for (let index = 0; index < vertexCount; index++) skinWeights[index * 4] = 1;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  const skinnedMesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ color: '#aaaaaa' }));
  const skeleton = new THREE.Skeleton([root, pelvis, upperArm]);
  skinnedMesh.bind(skeleton);
  source.add(skinnedMesh);
  source.updateMatrixWorld(true);
  const attackers = [makeUnit('rigged-ally-1'), makeUnit('rigged-ally-2')];
  replaceSiegeTroopsWithSoldierModel(THREE, source, attackers, []);

  const first = attackers[0].visual.userData.siegeBones;
  const second = attackers[1].visual.userData.siegeBones;
  assert.deepEqual(Object.keys(first).sort(), ['pelvis', 'root', 'upper_arm.L']);
  assert.notStrictEqual(first.root, second.root, 'soldier roots cannot share pose state');
  assert.notStrictEqual(first['upper_arm.L'], second['upper_arm.L'], 'one casualty cannot rotate another soldier arm');
  const clonedSkin = [];
  attackers[0].visual.traverse(node => { if (node.isSkinnedMesh) clonedSkin.push(node); });
  assert.equal(clonedSkin.length, 1);
  assert.equal(clonedSkin[0].frustumCulled, false, 'animated limbs cannot disappear behind stale bind-pose bounds');
  const secondSkin = [];
  attackers[1].visual.traverse(node => { if (node.isSkinnedMesh) secondSkin.push(node); });
  assert.notStrictEqual(clonedSkin[0].skeleton.bones[0], secondSkin[0].skeleton.bones[0]);
});
