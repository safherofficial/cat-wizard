import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  buildSiegeArena,
  siegeTerrainHeightAt,
  SIEGE_CAMERA_FOV,
  SIEGE_CAMERA_PITCH,
  SIEGE_CAMERA_YAW,
  SIEGE_PLAYER_START,
  SIEGE_PLAYER_MOVEMENT_RADIUS,
  SIEGE_HERO_HILL,
  constrainWizardToOverlook
} from '../src/siege-arena.js';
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

test('the siege fields 160 blue soldiers against 3,000 red enemies in three battalions', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);

  assert.equal(arena.attackers.length, 160);
  assert.equal(arena.defenders.length, 3_000);
  assert.equal(arena.defenders.length, SIEGE_RULES.initialDefenders);
  assert.equal(arena.defenseAssets.length, 4);
  assert.equal(arena.counts.defenseValue, 27);
  assert.equal(arena.defenders.filter(unit => unit.role === 'infantry').length, 1_000);
  assert.equal(arena.defenders.filter(unit => unit.role === 'spearman').length, 1_000);
  assert.equal(arena.defenders.filter(unit => unit.role === 'archer').length, 1_000);
  assert.equal(arena.defenders.length / arena.attackers.length, 18.75);

  assert.equal(game.siege.fallbackCrowd.parent, game.scene);
  assert.equal(game.scene.getObjectByName('SiegeFallbackInstancedCrowd'), game.siege.fallbackCrowd);
  const redFallbackBodies = game.siege.fallbackCrowd.getObjectByName('SiegeFallbackBodiesRed');
  const blueFallbackBodies = game.siege.fallbackCrowd.getObjectByName('SiegeFallbackBodiesBlue');
  assert.ok(redFallbackBodies?.isInstancedMesh);
  assert.ok(blueFallbackBodies?.isInstancedMesh);
  assert.equal(redFallbackBodies.count, 3_000);
  assert.equal(blueFallbackBodies.count, 160);
  assert.ok([...arena.attackers, ...arena.defenders].every(unit => unit.group.children.length === 0),
    'all soldiers remain lightweight logical transforms until the detailed GLB is loaded');

  assert.equal(game.siege.attackers, arena.attackers);
  assert.equal(game.siege.defenders, arena.defenders);
  assert.equal(game.siege.units.length, 3_160);
  assert.equal(game.siege.defenseAssets, arena.defenseAssets);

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

  assert.ok(arena.terrain.geometry.attributes.position.count > 20_000);
  assert.ok(game.meadowTerrainMeshes.includes(arena.terrain));
  assert.ok(arena.attackers.every(unit => unit.alive && unit.group.parent === game.scene));
  assert.ok(arena.defenders.every(unit => unit.alive && unit.group.parent === game.scene));

  const meanZ = units => units.reduce((total, unit) => total + unit.group.position.z, 0) / units.length;
  const alliedLineZ = meanZ(arena.attackers);
  const enemyLineZ = meanZ(arena.defenders);
  const enemyElevation = arena.defenders.reduce(
    (total, unit) => total + unit.group.position.y, 0
  ) / arena.defenders.length;
  const enemyFrontZ = Math.max(...arena.defenders.map(unit => unit.group.position.z));

  assert.ok(arena.overlook.z > alliedLineZ);
  const nearestAlly = Math.min(...arena.attackers.map(unit => Math.hypot(
    unit.group.position.x - arena.overlook.x,
    unit.group.position.z - arena.overlook.z
  )));
  assert.ok(nearestAlly > 35, 'the wizard remains apart from the allied front line');
  assert.ok(alliedLineZ > enemyLineZ);
  assert.ok(enemyLineZ > arena.castleAnchor.z);
  assert.ok(enemyFrontZ > arena.castleAnchor.z);
  assert.ok(enemyFrontZ - arena.castleAnchor.z >= 20);
  assert.ok(enemyFrontZ - arena.castleAnchor.z <= 30);
  assert.ok(alliedLineZ - enemyFrontZ >= 25);
  assert.ok(alliedLineZ - enemyFrontZ <= 35);
  assert.ok(arena.overlook.y - enemyElevation > 40);
});

test('the default wizard view is tilted down over the valley from the mountain ridge', () => {
  assert.ok(SIEGE_CAMERA_PITCH > 0.9);
  assert.ok(SIEGE_CAMERA_PITCH < 1.0);
  const cameraViewPitch = Math.atan2(6.05, 10.25) - SIEGE_CAMERA_PITCH - 0.085;
  assert.ok(cameraViewPitch < THREE.MathUtils.degToRad(-26));
  assert.ok(cameraViewPitch > THREE.MathUtils.degToRad(-30));
  assert.equal(SIEGE_PLAYER_START.x, 20);
  assert.equal(SIEGE_PLAYER_START.z, -10);
  assert.ok(SIEGE_CAMERA_YAW > 0.21 && SIEGE_CAMERA_YAW < 0.25);
  assert.equal(SIEGE_CAMERA_FOV, 68);
});

test('the entire three-thousand enemy formation remains within Fireball range', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  const targets = [...arena.attackers, ...arena.defenders, ...arena.defenseAssets];
  const maximumTargetDistance = Math.max(...targets.map(target => Math.hypot(
    target.group.position.x - SIEGE_PLAYER_START.x,
    target.group.position.z - SIEGE_PLAYER_START.z
  )));

  assert.ok(maximumTargetDistance < SIEGE_RULES.maxAimDistance);
  assert.ok(SIEGE_RULES.maxAimDistance - maximumTargetDistance > 10);
});

test('the cinematic camera frame includes the full three-thousand enemy formation and castle', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  const eyeY = arena.overlook.y + 1.71;
  const viewPitch = Math.atan2(6.05, 10.25) - SIEGE_CAMERA_PITCH - 0.085;
  const halfVertical = THREE.MathUtils.degToRad(SIEGE_CAMERA_FOV / 2);
  const halfHorizontal = Math.atan(Math.tan(halfVertical) * 1.25);
  const wrap = value => Math.atan2(Math.sin(value), Math.cos(value));
  const targets = [...arena.attackers, ...arena.defenders].map(unit => ({
    x: unit.group.position.x,
    y: unit.group.position.y + 1.55,
    z: unit.group.position.z
  })).concat([
    ...arena.defenseAssets.map(asset => ({
      x: asset.group.position.x,
      y: asset.group.position.y + asset.height,
      z: asset.group.position.z
    })),
    ...[-6.35, 6.35].map(x => ({
      x, y: siegeTerrainHeightAt(x, -106.65) + 9.5, z: -106.65
    })),
    { x: 0, y: siegeTerrainHeightAt(0, -112) + 8.4, z: -112 }
  ]);
  const offsets = targets.map(target => {
    const dx = target.x - SIEGE_PLAYER_START.x;
    const dz = target.z - SIEGE_PLAYER_START.z;
    const distance = Math.hypot(dx, dz);
    return {
      yaw: Math.abs(wrap(Math.atan2(-dx, -dz) - SIEGE_CAMERA_YAW)),
      pitch: Math.abs(-Math.atan2(eyeY - target.y, distance) - viewPitch)
    };
  });

  assert.ok(Math.max(...offsets.map(value => value.yaw)) < halfHorizontal - THREE.MathUtils.degToRad(2));
  assert.ok(Math.max(...offsets.map(value => value.pitch)) < halfVertical - THREE.MathUtils.degToRad(2));
});

test('the wizard occupies a natural elevated knoll, not a blocking man-made platform', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  assert.ok(SIEGE_HERO_HILL.rise >= 3);
  assert.equal(arena.overlook.y, siegeTerrainHeightAt(SIEGE_PLAYER_START.x, SIEGE_PLAYER_START.z));
  assert.equal(arena.overlook.group.name, 'HighGroundWizardRidge');
  assert.equal(arena.overlook.group.parent, game.scene);
  assert.equal(SIEGE_PLAYER_MOVEMENT_RADIUS, 4.2);
  assert.ok(arena.overlook.group.children.length >= 10);
  assert.ok(!arena.overlook.group.children.some(child => child.geometry?.type === 'CylinderGeometry'));
  assert.ok(!arena.overlook.group.children.some(child => child.geometry?.type === 'TorusGeometry'),
    'the wizard position must not contain the blue ground ring');
});

test('terrain line of sight from the hill crest clears both armies and castle silhouettes', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  const eye = {
    x: SIEGE_PLAYER_START.x,
    y: arena.overlook.y + 1.62,
    z: SIEGE_PLAYER_START.z
  };
  const targets = [...arena.attackers, ...arena.defenders].map(unit => ({
    x: unit.group.position.x,
    y: unit.group.position.y + 1.55,
    z: unit.group.position.z
  })).concat([
    ...arena.defenseAssets.map(asset => ({
      x: asset.group.position.x,
      y: asset.group.position.y + asset.height,
      z: asset.group.position.z
    })),
    ...[-6.35, 6.35].map(x => ({
      x, y: siegeTerrainHeightAt(x, -106.65) + 9.5, z: -106.65
    })),
    { x: 0, y: siegeTerrainHeightAt(0, -112) + 8.4, z: -112 }
  ]);
  const clearances = targets.map(target => {
    let minimum = Infinity;
    for (let step = 1; step < 100; step++) {
      const t = step / 100;
      const x = eye.x + (target.x - eye.x) * t;
      const y = eye.y + (target.y - eye.y) * t;
      const z = eye.z + (target.z - eye.z) * t;
      minimum = Math.min(minimum, y - siegeTerrainHeightAt(x, z));
    }
    return minimum;
  });
  assert.equal(clearances.length, 160 + 3_000 + 4 + 2 + 1);
  assert.ok(clearances.every(clearance => clearance > 0.5),
    'the foreground ridge must not hide either army or the enemy castle silhouette');
});

test('the battlefield has dusty earth and clear blue/red faction standards', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  const positions = arena.terrain.geometry.attributes.position;
  const colors = arena.terrain.geometry.attributes.color;
  const sample = (x, z) => {
    let nearest = 0;
    let best = Infinity;
    for (let index = 0; index < positions.count; index++) {
      const distance = (positions.getX(index) - x) ** 2 + (positions.getZ(index) - z) ** 2;
      if (distance < best) {
        best = distance;
        nearest = index;
      }
    }
    return new THREE.Color(
      colors.getX(nearest), colors.getY(nearest), colors.getZ(nearest)
    );
  };
  const earth = sample(0, -85);
  const hill = sample(SIEGE_PLAYER_START.x, SIEGE_HERO_HILL.z);
  assert.ok(earth.r > earth.g * 1.15 && earth.g > earth.b * 1.5);
  assert.ok(hill.g > hill.r);
  const banners = game.scene.children.filter(node => node.userData.bannerLabel);
  assert.equal(banners.length, 2);
  const colorsByLabel = new Map(banners.map(node => [
    node.userData.bannerLabel,
    node.children[1]?.material?.color?.getHexString()
  ]));
  assert.equal(colorsByLabel.get('ALLIED STANDARD'), '2879e8');
  assert.equal(colorsByLabel.get('DEFENDER STANDARD'), 'e44642');
});

test('the four defensive assets carry the intended tactical values', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  assert.deepEqual(arena.defenseAssets.map(asset => asset.defenseValue), [6, 6, 9, 6]);
  assert.ok(arena.defenseAssets.every(asset => asset.hp > 0 && asset.collisionEntries.length === 1));
  assert.ok(arena.defenseAssets.every(asset => asset.collisionEntries[0].target === asset));
});

test('the wizard can reposition on the hill but cannot descend to the armies', () => {
  const inside = constrainWizardToOverlook(
    { x: SIEGE_PLAYER_START.x + 2, z: SIEGE_PLAYER_START.z + 1 },
    { x: 1.5, z: -0.5 }
  );
  assert.equal(inside.constrained, false);
  const towardBattle = { x: -0.26, z: -0.966 };
  const outside = constrainWizardToOverlook(
    {
      x: SIEGE_PLAYER_START.x + towardBattle.x * 60,
      z: SIEGE_PLAYER_START.z + towardBattle.z * 60
    },
    { x: towardBattle.x * 6, z: towardBattle.z * 6 }
  );
  assert.equal(outside.constrained, true);
  assert.ok(Math.abs(
    Math.hypot(outside.x - SIEGE_PLAYER_START.x, outside.z - SIEGE_PLAYER_START.z) -
    SIEGE_PLAYER_MOVEMENT_RADIUS
  ) < 1e-8);
  assert.ok(Math.hypot(outside.velocityX, outside.velocityZ) < 1e-8);
  const tangent = constrainWizardToOverlook(
    { x: SIEGE_PLAYER_START.x + 12, z: SIEGE_PLAYER_START.z },
    { x: 2, z: 1 }
  );
  assert.equal(tangent.constrained, true);
  assert.equal(tangent.velocityX, 0);
  assert.equal(tangent.velocityZ, 1);
});
