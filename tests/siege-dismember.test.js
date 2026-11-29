import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  createSiegeSoldierFragments,
  getSoldierDismembermentLayout,
  soldierFragmentPartForBone
} from '../src/siege-dismember.js';

function makeRiggedSoldierForFragmentTest() {
  const group = new THREE.Group();
  group.position.set(5, 1, -2);
  const visual = new THREE.Group();
  visual.position.y = 0.5;
  group.add(visual);

  const boneNames = ['spine', 'upper_armL', 'thighL'];
  const bones = boneNames.map(name => {
    const bone = new THREE.Bone();
    bone.name = name;
    visual.add(bone);
    return bone;
  });

  const positions = [];
  const skinIndices = [];
  const skinWeights = [];
  for (let boneIndex = 0; boneIndex < bones.length; boneIndex++) {
    for (let triangle = 0; triangle < 4; triangle++) {
      const x = boneIndex * 1.2 + triangle * 0.08;
      positions.push(
        x, 0, 0,
        x + 0.35, 0, 0,
        x, 0.35, 0
      );
      for (let vertex = 0; vertex < 3; vertex++) {
        skinIndices.push(boneIndex, 0, 0, 0);
        skinWeights.push(1, 0, 0, 0);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  const mesh = new THREE.SkinnedMesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: '#ffffff' })
  );
  visual.add(mesh);
  const skeleton = new THREE.Skeleton(bones);

  group.updateMatrixWorld(true);
  mesh.bind(skeleton);

  return { id: 'fragment-test-soldier', group, visual };
}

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

test('a rigged soldier is split into independently launched skinned-pose fragments', () => {
  const unit = makeRiggedSoldierForFragmentTest();
  const result = createSiegeSoldierFragments(
    THREE,
    unit,
    { severity: 0.3 },
    { x: 5, y: 1.5, z: -2 }
  );

  assert.ok(result, 'a valid skinned soldier produces a fragment set');
  assert.equal(result.tier, 'light');
  assert.equal(result.fragments.length, 3);
  assert.ok(result.fragments.every(fragment => fragment.siegeFragment));
  assert.ok(result.fragments.every(fragment => fragment.v.y >= 12.2),
    'every body section receives the strong upward blast impulse');
  assert.ok(result.fragments.every(fragment => fragment.object.position.x > 4),
    'the fragments are placed in world space, including the soldier parent transform');

  result.fragments.forEach(fragment => {
    fragment.object.traverse(node => {
      node.geometry?.dispose();
      node.material?.dispose?.();
    });
  });
  unit.group.traverse(node => {
    node.geometry?.dispose();
    if (node.material) {
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => material.dispose());
    }
  });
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
