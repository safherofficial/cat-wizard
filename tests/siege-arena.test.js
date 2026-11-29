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

test('the siege fields one million red enemies with compact GPU crowd data', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);

  assert.equal(arena.attackers.length, 160);
  assert.equal(arena.defenders.length, 1_000_000);
  assert.equal(arena.defenders.aliveCount, 1_000_000);
  assert.equal(arena.defenders.length, SIEGE_RULES.initialDefenders);
  assert.equal(arena.defenders.isMassArmy, true);
  assert.equal(arena.defenders.alive.length, 1_000_000);
  assert.equal(arena.defenders.visualSampleCount, 50_000);
  assert.equal(arena.defenders.mesh.count, 50_000);
  assert.equal(arena.defenders.proxyAliveCounts.length, 50_000);
  assert.equal(arena.defenders.mesh.parent, game.scene);
  assert.equal(arena.defenders.aimCollider.parent, game.scene);
  assert.equal(arena.defenseAssets.length, 4);
  assert.equal(arena.counts.defenseValue, 27);
  assert.equal(arena.defenders.length / arena.attackers.length, 6250);

  assert.equal(game.siege.fallbackCrowd.parent, game.scene);
  assert.equal(game.scene.getObjectByName('SiegeFallbackInstancedCrowd'), game.siege.fallbackCrowd);
  const blueFallbackBodies = game.siege.fallbackCrowd.getObjectByName('SiegeFallbackBodiesBlue');
  assert.ok(blueFallbackBodies?.isInstancedMesh);
  assert.equal(blueFallbackBodies.count, 160);
  assert.equal(game.siege.fallbackCrowd.getObjectByName('SiegeFallbackBodiesRed'), undefined,
    'the million-enemy faction must not allocate a second set of per-part instance buffers');
  assert.ok(arena.attackers.every(unit => unit.group.children.length === 0),
    'allied ranks stay as light logical transforms until the soldier model is loaded');
  assert.equal(game.siege.attackers, arena.attackers);
  assert.equal(game.siege.defenders, arena.defenders);
  assert.equal(game.siege.massDefenders, arena.defenders);
  assert.equal(game.siege.units, arena.attackers,
    'the regular per-frame simulation list must never contain a million logical soldiers');

  for (const asset of arena.defenseAssets) {
    const bounds = arena.defenders.bounds;
    const dx = asset.group.position.x < bounds.minX
      ? bounds.minX - asset.group.position.x
      : asset.group.position.x > bounds.maxX ? asset.group.position.x - bounds.maxX : 0;
    const dz = asset.group.position.z < bounds.minZ
      ? bounds.minZ - asset.group.position.z
      : asset.group.position.z > bounds.maxZ ? asset.group.position.z - bounds.maxZ : 0;
    assert.ok(Math.hypot(dx, dz) > 7,
      'flanking defensive structures must sit outside the mass formation');
  }

  assert.ok(arena.terrain.geometry.attributes.position.count > 20_000);
  assert.ok(game.meadowTerrainMeshes.includes(arena.terrain));
  assert.ok(arena.attackers.every(unit => unit.alive && unit.group.parent === game.scene));

  const meanZ = units => units.reduce((total, unit) => total + unit.group.position.z, 0) / units.length;
  const alliedLineZ = meanZ(arena.attackers);
  const enemyFrontZ = arena.defenders.bounds.maxZ;
  const enemyElevation = siegeTerrainHeightAt(0, enemyFrontZ);

  assert.ok(arena.overlook.z > alliedLineZ);
  const nearestAlly = Math.min(...arena.attackers.map(unit => Math.hypot(
    unit.group.position.x - arena.overlook.x,
    unit.group.position.z - arena.overlook.z
  )));
  assert.ok(nearestAlly > 35, 'the wizard remains apart from the allied front line');
  assert.ok(arena.overlook.z > alliedLineZ);
  assert.ok(alliedLineZ > enemyFrontZ);
  assert.ok(enemyFrontZ > arena.castleAnchor.z);
  assert.ok(enemyFrontZ - arena.castleAnchor.z >= 20);
  assert.ok(enemyFrontZ - arena.castleAnchor.z <= 25);
  assert.ok(alliedLineZ - enemyFrontZ >= 15);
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

test('the front rank remains within Fireball range from the elevated attack position', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  const frontCenter = {
    x: (arena.defenders.bounds.minX + arena.defenders.bounds.maxX) * 0.5,
    z: arena.defenders.bounds.maxZ
  };
  const distance = Math.hypot(
    frontCenter.x - SIEGE_PLAYER_START.x,
    frontCenter.z - SIEGE_PLAYER_START.z
  );
  assert.ok(distance < SIEGE_RULES.maxAimDistance);
  assert.ok(SIEGE_RULES.maxAimDistance - distance > 10);
});

test('the cinematic camera frame includes representative mass-army bands and the enemy castle', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  const eyeY = arena.overlook.y + 1.71;
  const viewPitch = Math.atan2(6.05, 10.25) - SIEGE_CAMERA_PITCH - 0.085;
  const halfVertical = THREE.MathUtils.degToRad(SIEGE_CAMERA_FOV / 2);
  const halfHorizontal = Math.atan(Math.tan(halfVertical) * 1.25);
  const wrap = value => Math.atan2(Math.sin(value), Math.cos(value));
  const targets = [
    ...arena.attackers.map(unit => ({
      x: unit.group.position.x,
      y: unit.group.position.y + 1.55,
      z: unit.group.position.z
    })),
    ...arena.defenders.getSilhouetteSamples()
  ].concat([
    ...[-6.35, 6.35].map(x => ({ x, y: siegeTerrainHeightAt(x, -106.65) + 9.5, z: -106.65 })),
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

test('terrain line of sight from the hill crest clears allied ranks and mass-army silhouettes', () => {
  const game = { scene: new THREE.Scene(), props: [], obstacles: [] };
  const arena = buildSiegeArena(game);
  const eye = {
    x: SIEGE_PLAYER_START.x,
    y: arena.overlook.y + 1.62,
    z: SIEGE_PLAYER_START.z
  };
  const targets = [
    ...arena.attackers.map(unit => ({
      x: unit.group.position.x,
      y: unit.group.position.y + 1.55,
      z: unit.group.position.z
    })),
    ...arena.defenders.getSilhouetteSamples()
  ].concat([
    ...arena.defenseAssets.map(asset => ({
      x: asset.group.position.x,
      y: asset.group.position.y + asset.height,
      z: asset.group.position.z
    })),
    ...[-6.35, 6.35].map(x => ({ x, y: siegeTerrainHeightAt(x, -106.65) + 9.5, z: -106.65 })),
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
  assert.equal(clearances.length, 160 + 9 + 4 + 2 + 1);
  assert.ok(clearances.every(clearance => clearance > 0.5),
    'foreground ridge must not hide the visible portion of the armies or castle silhouette');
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
