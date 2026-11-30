import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  FACTION_ARMOR_ACCENTS,
  SOLDIER_MODEL_HEIGHT,
  SIEGE_DETAILED_SOLDIERS_PER_FACTION,
  applyFactionArmorAccent,
  buildFallbackSiegeCrowd,
  hideSiegeCrowdUnit,
  hideSiegeCrowdUnits,
  materializeSiegeSoldierForDeath,
  replaceSiegeTroopsWithSoldierModel,
  syncSiegeCrowdUnits
} from '../src/siege-soldiers.js';
import { createSiegeSoldierFragments } from '../src/siege-dismember.js';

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

  assert.deepEqual(result, { attackers: 2, defenders: 1, total: 3, detailed: 3, instanced: 0 });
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
      assert.equal(unit.group.children.length, 1, 'ground shadows are instanced separately from the detailed soldier rig');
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


test('detailed soldier LOD is selected relative to the actual imported-map wizard position', () => {
  const scene = new THREE.Scene();
  const attackers = makeCrowdUnits(scene, 30, 'attacker', -20);
  const defenders = makeCrowdUnits(scene, 40, 'defender', -35);
  const fallback = buildFallbackSiegeCrowd(THREE, scene, attackers, defenders);
  const source = makeRiggedSoldier();
  replaceSiegeTroopsWithSoldierModel(
    THREE, source, attackers, defenders, fallback, { x: -18.8, z: -52.8 }
  );

  const chosen = [...attackers, ...defenders].filter(unit => unit.visual);
  assert.equal(chosen.length, SIEGE_DETAILED_SOLDIERS_PER_FACTION * 2);
  for (const factionUnits of [attackers, defenders]) {
    const ordered = [...factionUnits].sort((a, b) =>
      Math.hypot(a.group.position.x + 18.8, a.group.position.z + 52.8) -
      Math.hypot(b.group.position.x + 18.8, b.group.position.z + 52.8)
    );
    assert.ok(ordered.slice(0, SIEGE_DETAILED_SOLDIERS_PER_FACTION).every(unit => unit.visual),
      'the high-detail soldiers must be the ones closest to the real wizard camera');
  }

  chosen.forEach(unit => { if (unit.visual) disposeTree(unit.visual); });
  disposeTree(source);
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

function makeRiggedSoldier() {
  const root = new THREE.Group();
  const visual = new THREE.Group();
  root.add(visual);
  const names = ['spine', 'upper_armL', 'thighL'];
  const bones = names.map(name => {
    const bone = new THREE.Bone();
    bone.name = name;
    visual.add(bone);
    return bone;
  });
  const regions = [
    { x: -0.15, y: 0.62, width: 0.3, height: 0.38 },
    { x: -0.56, y: 0.68, width: 0.34, height: 0.42 },
    { x: -0.16, y: 0.08, width: 0.32, height: 0.48 }
  ];
  const positions = [], skinIndices = [], skinWeights = [];
  regions.forEach((region, boneIndex) => {
    for (let triangle = 0; triangle < 4; triangle++) {
      const x = region.x + (triangle % 2) * region.width * 0.24;
      const y = region.y + Math.floor(triangle / 2) * region.height * 0.24;
      positions.push(
        x, y, 0,
        x + region.width, y, 0,
        x, y + region.height, 0.08
      );
      for (let vertex = 0; vertex < 3; vertex++) {
        skinIndices.push(boneIndex, 0, 0, 0);
        skinWeights.push(1, 0, 0, 0);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  const mesh = new THREE.SkinnedMesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: '#b7a58d', roughness: 0.88, metalness: 0.18 })
  );
  visual.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  root.updateMatrixWorld(true);
  return root;
}

function makeCrowdUnits(scene, count, faction, xOffset) {
  return Array.from({ length: count }, (_, index) => {
    const group = new THREE.Group();
    group.position.set(xOffset + (index % 10) * 1.2, 0, -50 - Math.floor(index / 10) * 1.4);
    group.rotation.y = faction === 'attacker' ? 0 : Math.PI;
    scene.add(group);
    return {
      id: faction + '-crowd-' + index,
      faction,
      alive: true,
      group,
      position: group.position,
      initialY: 0,
      animationPhase: index * 0.17,
      visual: null
    };
  });
}

function disposeTree(root) {
  root?.traverse(node => {
    node.geometry?.dispose();
    if (node.material) {
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => material?.dispose?.());
    }
  });
}

test('multiple Fireball casualties hide crowd instances in one batched buffer update', () => {
  const scene = new THREE.Scene();
  const units = makeCrowdUnits(scene, 2, 'defender', -10);
  const fallback = buildFallbackSiegeCrowd(THREE, scene, [], units);
  const redBodies = fallback.getObjectByName('SiegeFallbackBodiesRed');
  assert.ok(redBodies?.isInstancedMesh);

  assert.equal(hideSiegeCrowdUnits(units), 2);
  assert.ok(units.every(unit => unit.crowdHidden));

  const hidden = new THREE.Matrix4();
  for (let index = 0; index < units.length; index++) {
    redBodies.getMatrixAt(index, hidden);
    assert.deepEqual(
      [hidden.elements[0], hidden.elements[5], hidden.elements[10]],
      [0, 0, 0]
    );
  }

  fallback.traverse(node => {
    if (!node.isInstancedMesh) return;
    node.geometry?.dispose();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    materials.forEach(material => material?.dispose?.());
  });
});

test('mass armies use instanced crowd LOD and materialize the same Fireball death rig', () => {
  const scene = new THREE.Scene();
  const attackers = makeCrowdUnits(scene, 30, 'attacker', -20);
  const defenders = makeCrowdUnits(scene, 40, 'defender', -35);
  const fallback = buildFallbackSiegeCrowd(THREE, scene, attackers, defenders);
  assert.equal(fallback.parent, scene);

  const source = makeRiggedSoldier();
  const result = replaceSiegeTroopsWithSoldierModel(
    THREE, source, attackers, defenders, fallback
  );
  assert.equal(result.total, 70);
  assert.equal(result.detailed, SIEGE_DETAILED_SOLDIERS_PER_FACTION * 2);
  assert.equal(result.instanced, 62);
  assert.equal(fallback.parent, null);
  assert.equal(scene.getObjectByName('SiegeFallbackInstancedCrowd'), undefined);
  assert.ok(scene.children.some(node => node.isInstancedMesh && node.name === 'SiegeCrowdLOD_Blue'));
  assert.ok(scene.children.some(node => node.isInstancedMesh && node.name === 'SiegeCrowdLOD_Red'));
  for (const unit of [...attackers, ...defenders].filter(value => value.visual)) {
    unit.visual.traverse(node => {
      if (!node.isMesh) return;
      assert.equal(node.castShadow, false, 'soldier contact shadows are already batched per faction');
      assert.equal(node.receiveShadow, false, 'close-up soldier meshes do not need a second shadow pass');
    });
  }

  const units = [...attackers, ...defenders];
  const casualty = units.find(unit => typeof unit.createDeathVisual === 'function');
  assert.ok(casualty, 'distant crowd soldiers defer detailed rig creation until they are hit');
  assert.ok(casualty.crowdInstances.length > 0);
  syncSiegeCrowdUnits(units);
  assert.equal(hideSiegeCrowdUnit(casualty), true);

  const hidden = new THREE.Matrix4();
  casualty.crowdInstances[0].mesh.getMatrixAt(casualty.crowdInstances[0].index, hidden);
  assert.deepEqual(
    [hidden.elements[0], hidden.elements[5], hidden.elements[10], hidden.elements[12], hidden.elements[13], hidden.elements[14]],
    [0, 0, 0, 0, 0, 0],
    'the instanced soldier has zero scale and is removed before the close-up death rig is created'
  );

  const deathVisual = materializeSiegeSoldierForDeath(casualty);
  let skinnedMeshCount = 0;
  deathVisual.traverse(node => { if (node.isSkinnedMesh) skinnedMeshCount++; });
  assert.ok(skinnedMeshCount > 0);

  const fragments = createSiegeSoldierFragments(
    THREE,
    casualty,
    { severity: 0.3 },
    {
      x: casualty.group.position.x,
      y: casualty.group.position.y + 0.92,
      z: casualty.group.position.z
    }
  );
  assert.ok(fragments, 'a distant LOD casualty must enter the regular Fireball dismemberment pipeline');
  assert.ok(fragments.fragments.length >= 2);

  fragments.fragments.forEach(fragment => disposeTree(fragment.object));
  units.forEach(unit => {
    if (unit.visual) disposeTree(unit.visual);
    unit.createDeathVisual = null;
  });
  disposeTree(source);
  scene.traverse(node => {
    if (node.isInstancedMesh) {
      node.geometry?.dispose();
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => material?.dispose?.());
    }
  });
});
