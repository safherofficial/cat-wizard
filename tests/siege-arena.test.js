import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildSiegeArena, siegeTerrainHeightAt, SIEGE_CAMERA_PITCH, SIEGE_PLAYER_START } from '../src/siege-arena.js';

test('the battlefield climbs from the valley floor to a mountain overlook', () => {
  const overlook = siegeTerrainHeightAt(0, 18);
  const battlefield = siegeTerrainHeightAt(0, -50);
  const castleFloor = siegeTerrainHeightAt(0, -112);
  assert.ok(overlook > 30);
  assert.ok(overlook > battlefield + 35);
  assert.ok(battlefield > castleFloor);
  assert.ok(castleFloor < 3);
});

test('the siege arena builds 22 allied soldiers, 32 defenders and nine defence points', () => {
  const game = {
    scene: new THREE.Scene(),
    props: [],
    obstacles: []
  };
  const arena = buildSiegeArena(game);

  assert.equal(arena.attackers.length, 22);
  assert.equal(arena.defenders.length, 32);
  assert.equal(arena.defenseAssets.length, 4);
  assert.equal(arena.counts.defenseValue, 9);
  assert.equal(game.siege.attackers, arena.attackers);
  assert.equal(game.siege.defenders, arena.defenders);
  assert.equal(game.siege.defenseAssets, arena.defenseAssets);
  assert.ok(arena.terrain.geometry.attributes.position.count > 20000);
  assert.ok(game.meadowTerrainMeshes.includes(arena.terrain));
  assert.ok(arena.attackers.every(unit => unit.alive && unit.group.parent === game.scene));
  assert.ok(arena.defenders.every(unit => unit.alive && unit.group.parent === game.scene));

  const meanZ = units => units.reduce((total, unit) => total + unit.group.position.z, 0) / units.length;
  const alliedLineZ = meanZ(arena.attackers);
  const enemyLineZ = meanZ(arena.defenders);
  const enemyElevation = arena.defenders.reduce((total, unit) => total + unit.group.position.y, 0) / arena.defenders.length;

  assert.ok(arena.overlook.z > alliedLineZ);
  assert.ok(arena.overlook.z - alliedLineZ < 60, 'the wizard starts close enough to survey the forward army without walking down the mountain');
  assert.ok(alliedLineZ > enemyLineZ);
  assert.ok(enemyLineZ > arena.castleAnchor.z);
  assert.ok(enemyLineZ - arena.castleAnchor.z >= 20);
  assert.ok(enemyLineZ - arena.castleAnchor.z <= 45);
  assert.ok(alliedLineZ - enemyLineZ >= 15);
  assert.ok(alliedLineZ - enemyLineZ <= 35);
  assert.ok(arena.overlook.y - enemyElevation > 40);
});

test('the default wizard view is tilted down over the valley from the mountain ridge', () => {
  assert.ok(SIEGE_CAMERA_PITCH > 1.0);
  assert.ok(SIEGE_CAMERA_PITCH < 1.1);
  const cameraViewPitch = Math.atan2(6.05, 10.25) - SIEGE_CAMERA_PITCH - 0.085;
  assert.ok(cameraViewPitch < THREE.MathUtils.degToRad(-30));
  assert.ok(cameraViewPitch > THREE.MathUtils.degToRad(-36));
  assert.equal(SIEGE_PLAYER_START.x, 0);
  assert.equal(SIEGE_PLAYER_START.z, 6, 'the wizard starts on the forward mountain overlook');
});

test('the four defensive assets carry the intended tactical values', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  assert.deepEqual(arena.defenseAssets.map(asset => asset.defenseValue), [2, 2, 3, 2]);
  assert.ok(arena.defenseAssets.every(asset => asset.hp > 0 && asset.collisionEntries.length === 1));
  assert.ok(arena.defenseAssets.every(asset => asset.collisionEntries[0].target === asset));
});
