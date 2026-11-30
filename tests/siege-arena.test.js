import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  buildSiegeArena,
  SIEGE_CAMERA_FOV,
  SIEGE_CAMERA_PITCH,
  SIEGE_CAMERA_YAW,
  SIEGE_PLAYER_START,
  SIEGE_PLAYER_MOVEMENT_RADIUS,
  constrainWizardToOverlook
} from '../src/siege-arena.js';
import { SIEGE_RULES } from '../src/siege-rules.js';

function createArena() {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  return { game, arena: buildSiegeArena(game) };
}

test('the siege scene creates armies and defense assets but no replacement map geometry', () => {
  const { game, arena } = createArena();

  assert.equal(arena.terrain, null);
  assert.equal(arena.terrainGenerated, false);
  assert.equal(game.scene.getObjectByName('SiegeValleyTerrain'), undefined);
  assert.equal(game.scene.getObjectByName('HighGroundWizardRidge'), undefined);
  assert.equal(game.scene.getObjectByName('SiegeFallbackInstancedCrowd'), game.siege.fallbackCrowd);
  assert.equal(game.meadowTerrainMeshes, undefined);

  const generatedMapMeshNames = game.scene.children
    .filter(node => node.isMesh && /terrain|tree|rock|banner/i.test(node.name))
    .map(node => node.name);
  assert.deepEqual(generatedMapMeshNames, []);
});

test('the existing battlefield still deploys 160 allies against 3,000 red defenders', () => {
  const { game, arena } = createArena();

  assert.equal(arena.attackers.length, 160);
  assert.equal(arena.defenders.length, 3_000);
  assert.equal(arena.defenders.length, SIEGE_RULES.initialDefenders);
  assert.equal(arena.defenseAssets.length, 4);
  assert.equal(arena.counts.attackers, 160);
  assert.equal(arena.counts.defenders, 3_000);
  assert.equal(arena.counts.defenseValue, SIEGE_RULES.initialDefenseValue);
  assert.equal(arena.defenders.filter(unit => unit.role === 'infantry').length, 1_000);
  assert.equal(arena.defenders.filter(unit => unit.role === 'spearman').length, 1_000);
  assert.equal(arena.defenders.filter(unit => unit.role === 'archer').length, 1_000);
  assert.equal(arena.defenders.length / arena.attackers.length, 18.75);

  const redFallbackBodies = game.siege.fallbackCrowd.getObjectByName('SiegeFallbackBodiesRed');
  const blueFallbackBodies = game.siege.fallbackCrowd.getObjectByName('SiegeFallbackBodiesBlue');
  assert.ok(redFallbackBodies?.isInstancedMesh);
  assert.ok(blueFallbackBodies?.isInstancedMesh);
  assert.equal(redFallbackBodies.count, 3_000);
  assert.equal(blueFallbackBodies.count, 160);
  assert.ok([...arena.attackers, ...arena.defenders].every(unit => unit.group.children.length === 0),
    'soldiers remain lightweight logical transforms until the detailed GLB is loaded');

  assert.equal(game.siege.attackers, arena.attackers);
  assert.equal(game.siege.defenders, arena.defenders);
  assert.equal(game.siege.units.length, 3_160);
  assert.equal(game.siege.defenseAssets, arena.defenseAssets);
  assert.ok([...arena.attackers, ...arena.defenders].every(unit => unit.group.position.y === 0),
    'the map loader, not a generated terrain function, supplies ground height');

  for (const asset of arena.defenseAssets) {
    const nearestSoldier = Math.min(...arena.defenders.map(unit =>
      Math.hypot(
        unit.group.position.x - asset.group.position.x,
        unit.group.position.z - asset.group.position.z
      )
    ));
    assert.ok(nearestSoldier > 7,
      'flanking defensive structures must not overlap the three dense red battalions');
  }
});

test('the established tactical formation remains ordered from allies to defenders to castle', () => {
  const { arena } = createArena();
  const meanZ = units =>
    units.reduce((total, unit) => total + unit.group.position.z, 0) / units.length;
  const alliedLineZ = meanZ(arena.attackers);
  const enemyLineZ = meanZ(arena.defenders);
  const enemyFrontZ = Math.max(...arena.defenders.map(unit => unit.group.position.z));

  assert.ok(alliedLineZ > enemyLineZ);
  assert.ok(enemyLineZ > arena.castleAnchor.z);
  assert.ok(enemyFrontZ > arena.castleAnchor.z);
  assert.ok(enemyFrontZ - arena.castleAnchor.z >= 20);
  assert.ok(enemyFrontZ - arena.castleAnchor.z <= 30);
  assert.ok(alliedLineZ - enemyFrontZ >= 25);
  assert.ok(alliedLineZ - enemyFrontZ <= 35);
  assert.ok(arena.overlook.z > alliedLineZ);
  assert.ok(arena.attackers.every(unit => unit.alive && unit.group.parent === arena.attackers[0].group.parent));
  assert.ok(arena.defenders.every(unit => unit.alive && unit.group.parent === arena.defenders[0].group.parent));
});

test('the wizard retains a high-ground first-person camera profile and the previous start anchor', () => {
  assert.ok(SIEGE_CAMERA_PITCH > 0.9 && SIEGE_CAMERA_PITCH < 1.0);
  assert.ok(SIEGE_CAMERA_YAW > 0.21 && SIEGE_CAMERA_YAW < 0.25);
  assert.equal(SIEGE_CAMERA_FOV, 68);
  assert.equal(SIEGE_PLAYER_START.x, 20);
  assert.equal(SIEGE_PLAYER_START.z, -10);
  assert.equal(SIEGE_PLAYER_MOVEMENT_RADIUS, 4.2);

  const neutralPitch = Math.atan2(6.05, 10.25);
  const viewPitch = neutralPitch - SIEGE_CAMERA_PITCH - .085;
  assert.ok(viewPitch < THREE.MathUtils.degToRad(-26));
  assert.ok(viewPitch > THREE.MathUtils.degToRad(-30));
});

test('all armies and defensive structures remain within the established Fireball range', () => {
  const { arena } = createArena();
  const targets = [...arena.attackers, ...arena.defenders, ...arena.defenseAssets];
  const maximumTargetDistance = Math.max(...targets.map(target => Math.hypot(
    target.group.position.x - SIEGE_PLAYER_START.x,
    target.group.position.z - SIEGE_PLAYER_START.z
  )));
  assert.ok(maximumTargetDistance < SIEGE_RULES.maxAimDistance);
  assert.ok(SIEGE_RULES.maxAimDistance - maximumTargetDistance > 10);
});

test('the four defensive assets retain their tactical values and projectile colliders', () => {
  const { arena } = createArena();
  assert.deepEqual(arena.defenseAssets.map(asset => asset.defenseValue), [6, 6, 9, 6]);
  assert.ok(arena.defenseAssets.every(asset =>
    asset.hp > 0 &&
    asset.collisionEntries.length === 1 &&
    asset.collisionEntries[0].target === asset
  ));
});

test('the wizard can move around the selected natural overlook but cannot descend into the army lines', () => {
  const start = { x: 124, z: -186 };
  const inside = constrainWizardToOverlook(
    { x: start.x + 2, z: start.z + 1 },
    { x: 1.5, z: -0.5 },
    start
  );
  assert.equal(inside.constrained, false);

  const towardBattle = { x: -0.26, z: -0.966 };
  const outside = constrainWizardToOverlook(
    {
      x: start.x + towardBattle.x * 60,
      z: start.z + towardBattle.z * 60
    },
    { x: towardBattle.x * 6, z: towardBattle.z * 6 },
    start
  );
  assert.equal(outside.constrained, true);
  assert.ok(Math.abs(
    Math.hypot(outside.x - start.x, outside.z - start.z) -
    SIEGE_PLAYER_MOVEMENT_RADIUS
  ) < 1e-8);
  assert.ok(Math.hypot(outside.velocityX, outside.velocityZ) < 1e-8);

  const tangent = constrainWizardToOverlook(
    { x: start.x + 12, z: start.z },
    { x: 2, z: 1 },
    start
  );
  assert.equal(tangent.constrained, true);
  assert.equal(tangent.velocityX, 0);
  assert.equal(tangent.velocityZ, 1);
});
