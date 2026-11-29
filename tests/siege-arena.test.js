import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildSiegeArena, siegeTerrainHeightAt, SIEGE_CAMERA_PITCH, SIEGE_PLAYER_START, SIEGE_PLAYER_MOVEMENT_RADIUS, SIEGE_OVERLOOK_FLOOR_HEIGHT, constrainWizardToOverlook } from '../src/siege-arena.js';
import { SIEGE_RULES } from '../src/siege-rules.js';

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
  assert.ok(arena.overlook.z - alliedLineZ > 70, 'the wizard remains far behind the allied front line on the summit');
  assert.ok(alliedLineZ > enemyLineZ);
  assert.ok(enemyLineZ > arena.castleAnchor.z);
  assert.ok(enemyLineZ - arena.castleAnchor.z >= 20);
  assert.ok(enemyLineZ - arena.castleAnchor.z <= 45);
  assert.ok(alliedLineZ - enemyLineZ >= 15);
  assert.ok(alliedLineZ - enemyLineZ <= 35);
  assert.ok(arena.overlook.y - enemyElevation > 40);
});

test('the default wizard view is tilted down over the valley from the mountain ridge', () => {
  assert.ok(SIEGE_CAMERA_PITCH > 0.9);
  assert.ok(SIEGE_CAMERA_PITCH < 1.0);
  const cameraViewPitch = Math.atan2(6.05, 10.25) - SIEGE_CAMERA_PITCH - 0.085;
  assert.ok(cameraViewPitch < THREE.MathUtils.degToRad(-26));
  assert.ok(cameraViewPitch > THREE.MathUtils.degToRad(-30));
  assert.equal(SIEGE_PLAYER_START.x, 0);
  assert.equal(SIEGE_PLAYER_START.z, 30, 'the wizard starts on the rear summit overlooking the battlefield');
});



test('the elevated attack position retains Fireball range over every army and defence asset', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  const targets = [
    ...arena.attackers,
    ...arena.defenders,
    ...arena.defenseAssets
  ];
  const maximumTargetDistance = Math.max(...targets.map(target => Math.hypot(
    target.group.position.x - SIEGE_PLAYER_START.x,
    target.group.position.z - SIEGE_PLAYER_START.z
  )));

  assert.ok(maximumTargetDistance < SIEGE_RULES.maxAimDistance);
  assert.ok(SIEGE_RULES.maxAimDistance - maximumTargetDistance > 10,
    'the farthest battle target must retain a comfortable aiming margin from the summit');
});

test('the wizard commands the battle from a raised monumental stone crown', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);

  assert.ok(arena.overlook.y > siegeTerrainHeightAt(SIEGE_PLAYER_START.x, SIEGE_PLAYER_START.z) + 1.6);
  assert.equal(arena.overlook.group.name, 'WizardsHighCrownOverlook');
  assert.equal(arena.overlook.group.parent, game.scene);
  assert.equal(SIEGE_OVERLOOK_FLOOR_HEIGHT, 1.67);
  assert.equal(SIEGE_PLAYER_MOVEMENT_RADIUS, 4.2);
  assert.ok(arena.overlook.group.children.length >= 17, 'the firing dais must have its monumental stone tiers, wards, ring and compass');
});

test('the four defensive assets carry the intended tactical values', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  assert.deepEqual(arena.defenseAssets.map(asset => asset.defenseValue), [2, 2, 3, 2]);
  assert.ok(arena.defenseAssets.every(asset => asset.hp > 0 && asset.collisionEntries.length === 1));
  assert.ok(arena.defenseAssets.every(asset => asset.collisionEntries[0].target === asset));
});


test('the wizard cannot leave the high overlook or walk down to either army', () => {
  const inside = constrainWizardToOverlook({ x: 2, z: 31 }, { x: 1.5, z: -0.5 });
  assert.equal(inside.constrained, false);
  assert.equal(inside.x, 2);
  assert.equal(inside.z, 31);

  const forward = constrainWizardToOverlook(
    { x: 0, z: -50 },
    { x: 0, z: -6 }
  );
  assert.equal(forward.constrained, true);
  assert.ok(Math.abs(forward.x - SIEGE_PLAYER_START.x) < 1e-8);
  assert.ok(Math.abs(forward.z - (SIEGE_PLAYER_START.z - SIEGE_PLAYER_MOVEMENT_RADIUS)) < 1e-8);
  assert.equal(forward.velocityZ, 0, 'outward momentum is removed at the overlook edge');

  const sideways = constrainWizardToOverlook(
    { x: 12, z: 30 },
    { x: 2, z: -1 }
  );
  assert.equal(sideways.constrained, true);
  assert.ok(Math.abs(Math.hypot(sideways.x - SIEGE_PLAYER_START.x, sideways.z - SIEGE_PLAYER_START.z) - SIEGE_PLAYER_MOVEMENT_RADIUS) < 1e-8);
  assert.ok(sideways.velocityX < 2, 'movement normal to the platform edge is removed');
  assert.equal(sideways.velocityZ, -1, 'tangential movement remains available on the platform');
});
