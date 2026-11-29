import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createMassSiegeArmy } from '../src/siege-mass-army.js';

test('a million enemy soldiers use one compact crowd draw instead of a million Three.js actors', () => {
  const scene = new THREE.Scene();
  const army = createMassSiegeArmy(THREE, scene);

  assert.equal(army.length, 1_000_000);
  assert.equal(army.aliveCount, 1_000_000);
  assert.equal(army.alive.length, 1_000_000);
  assert.equal(army.visualSampleCount, 50_000);
  assert.equal(army.mesh.count, 50_000);
  assert.equal(army.mesh.parent, scene);
  assert.equal(army.aimCollider.parent, scene);
  assert.equal(army.aimCollider.userData.siegeMassArmy, army);
  assert.equal(army.isMassArmy, true);
  assert.equal(army.units, undefined, 'the mass army must not allocate one JavaScript unit object per soldier');
  assert.equal(scene.getObjectByName('SiegeMassArmyRed'), army.mesh);
  assert.equal(scene.getObjectByName('SiegeMassArmyAimCollider'), army.aimCollider);
  army.dispose();
  assert.equal(army.aliveCount, 0);
});

test('a Fireball blast scans only nearby grid cells and hides exhausted GPU crowd proxies', () => {
  const scene = new THREE.Scene();
  const army = createMassSiegeArmy(THREE, scene, {
    count: 100,
    columns: 10,
    rows: 10,
    visualColumns: 5,
    visualRows: 5,
    minX: -5,
    maxX: 5,
    minZ: -5,
    maxZ: 5,
    terrainHeightAt: () => 0
  });

  const result = army.applyBlast({ x: 0, y: 0.88, z: 0 }, 1.2, army);
  assert.equal(result.casualties, 4);
  assert.equal(result.proxiesRemoved, 1);
  assert.equal(result.aliveCount, 96);
  assert.equal(army.aliveCount, 96);
  assert.equal(army.lastBlastStats.directHit, true);
  assert.equal(army.proxyAliveCounts[12], 0);

  const hidden = new THREE.Matrix4();
  army.mesh.getMatrixAt(12, hidden);
  assert.deepEqual(
    [hidden.elements[0], hidden.elements[5], hidden.elements[10]],
    [0, 0, 0],
    'a fully eliminated local cluster must disappear from the GPU crowd'
  );
  army.dispose();
});

test('the Fireball swept path can hit the crowd volume without raycasting every instance', () => {
  const scene = new THREE.Scene();
  const army = createMassSiegeArmy(THREE, scene, {
    count: 100,
    columns: 10,
    rows: 10,
    visualColumns: 5,
    visualRows: 5,
    minX: -5,
    maxX: 5,
    minZ: -5,
    maxZ: 5,
    terrainHeightAt: () => 0
  });

  const hit = army.intersectSegment(
    new THREE.Vector3(0, 1, 6),
    new THREE.Vector3(0, 1, -6),
    0.22
  );
  assert.ok(hit);
  assert.equal(hit.collider.target, army);
  assert.ok(hit.t >= 0 && hit.t <= 1);
  assert.ok(Math.abs(hit.point.z - 5.22) < 0.02);
  army.dispose();
});
