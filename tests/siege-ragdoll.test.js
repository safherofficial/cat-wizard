import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  createSiegeRagdoll,
  stepSiegeRagdoll,
  soldierSupportHeight,
  SIEGE_RAGDOLL_PHYSICS
} from '../src/siege-ragdoll.js';

const HALF_EXTENTS = Object.freeze({ x: 0.34, y: 0.92, z: 0.28 });

function makeUnit(x = 3, z = 0) {
  return {
    id: 'defender_' + x + '_' + z,
    group: {
      position: { x, y: 0.5, z },
      rotation: { x: 0, y: 0, z: 0 },
      visible: true
    },
    visual: {
      position: { y: HALF_EXTENTS.y },
      rotation: { x: 0, y: 0, z: 0 },
      userData: { siegeHalfExtents: { ...HALF_EXTENTS } }
    }
  };
}

function advanceUntil(unit, ragdoll, phase, limitSeconds = 12) {
  const terrainHeightAt = (x, z) => 0.5 + x * 0.01 + z * 0.005;
  const steps = Math.ceil(limitSeconds * 60);
  for (let frame = 0; frame < steps && ragdoll.phase !== phase; frame++) {
    stepSiegeRagdoll(unit, ragdoll, 1 / 60, terrainHeightAt);
  }
  return terrainHeightAt;
}

test('a Fireball launches an inert soldier away from the blast with controlled lift and tumble', () => {
  const unit = makeUnit(2, 0);
  const ragdoll = createSiegeRagdoll(unit, { x: 0, y: 0.8, z: 0 }, 3.8);
  assert.ok(ragdoll.velocity.x > 0, 'the body is thrown away from the impact');
  assert.ok(ragdoll.velocity.y >= 4.8 && ragdoll.velocity.y < 15.1, 'vertical launch is powerful and still scales with blast exposure');
  assert.ok(Math.hypot(ragdoll.angularVelocity.x, ragdoll.angularVelocity.y, ragdoll.angularVelocity.z) > 1);
  assert.ok(Math.hypot(ragdoll.angularVelocity.x, ragdoll.angularVelocity.y, ragdoll.angularVelocity.z) < 6);
  assert.equal(ragdoll.phase, 'airborne');
  assert.equal(ragdoll.opacity, 1);
});

test('a direct Fireball hit throws its target harder than an outer-edge casualty', () => {
  const direct = makeUnit(0.5, 0);
  const edge = makeUnit(3.5, 0);
  const directState = createSiegeRagdoll(direct, { x: 0, y: 0.8, z: 0 }, 3.8, direct);
  const edgeState = createSiegeRagdoll(edge, { x: 0, y: 0.8, z: 0 }, 3.8);
  assert.ok(directState.velocity.y > edgeState.velocity.y);
  assert.ok(Math.hypot(directState.velocity.x, directState.velocity.z) > Math.hypot(edgeState.velocity.x, edgeState.velocity.z));
});

test('the mannequin tumbles through flight and settles using its actual rotated body bounds', () => {
  const unit = makeUnit(1, 0);
  const ragdoll = createSiegeRagdoll(unit, { x: 0, y: 0.8, z: 0 }, 3.8);
  const terrainHeightAt = advanceUntil(unit, ragdoll, 'resting');

  assert.equal(ragdoll.phase, 'resting');
  assert.ok(ragdoll.bounces <= 1, 'ground impact does not create repeated arcade-like bouncing');
  assert.ok(Math.abs(unit.group.position.y - terrainHeightAt(unit.group.position.x, unit.group.position.z)) < 1e-8);
  const expectedSupport = soldierSupportHeight(unit.visual.rotation, HALF_EXTENTS);
  assert.ok(Number.isFinite(expectedSupport) && expectedSupport > 0,
    'the rotated body bounds produce a finite positive ground support height');
  assert.ok(Math.abs(unit.visual.position.y - expectedSupport) < 1e-8,
    'the model pivot is positioned so its actual body bounds touch the battlefield');
  assert.equal(ragdoll.opacity, 1, 'the casualty remains fully visible after settling');
  assert.equal(unit.group.visible, true);
});

test('the fallen mannequin remains for several seconds, fades smoothly, then is marked for removal', () => {
  const unit = makeUnit(1, 0);
  const ragdoll = createSiegeRagdoll(unit, { x: 0, y: 0.8, z: 0 }, 3.8);
  const terrainHeightAt = advanceUntil(unit, ragdoll, 'resting');
  const restingPosition = { x: unit.group.position.x, z: unit.group.position.z };

  for (let frame = 0; frame < Math.ceil(SIEGE_RAGDOLL_PHYSICS.bodyRestDuration * 60) + 3; frame++) {
    stepSiegeRagdoll(unit, ragdoll, 1 / 60, terrainHeightAt);
  }
  assert.equal(ragdoll.phase, 'fading');
  assert.ok(ragdoll.opacity > 0.9, 'the fade starts only after the body has rested for several seconds');

  for (let frame = 0; frame < Math.ceil(SIEGE_RAGDOLL_PHYSICS.fadeDuration * 30); frame++) {
    stepSiegeRagdoll(unit, ragdoll, 1 / 60, terrainHeightAt);
  }
  assert.equal(ragdoll.phase, 'fading');
  assert.ok(ragdoll.opacity > 0 && ragdoll.opacity < 1, 'the disappearance uses a gradual opacity fade');

  for (let frame = 0; frame < 60 && !ragdoll.removed; frame++) {
    stepSiegeRagdoll(unit, ragdoll, 1 / 60, terrainHeightAt);
  }
  assert.equal(ragdoll.phase, 'removed');
  assert.equal(ragdoll.opacity, 0);
  assert.equal(ragdoll.removed, true);
  assert.equal(unit.group.visible, true, 'scene removal is handled by the game after the fade completes');
  assert.ok(Math.hypot(unit.group.position.x - restingPosition.x, unit.group.position.z - restingPosition.z) < 0.01,
    'the body stays settled while fading');
});

test('fallback troops retain their feet-level root while receiving the same airborne force', () => {
  const unit = {
    id: 'fallback-defender',
    group: { position: { x: 2, y: 0.5, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, visible: true }
  };
  const ragdoll = createSiegeRagdoll(unit, { x: 0, y: 0.8, z: 0 }, 3.8);
  const terrainHeightAt = () => 0.5;
  stepSiegeRagdoll(unit, ragdoll, 1 / 60, terrainHeightAt);
  assert.ok(unit.group.position.y < 1, 'a feet-pivot fallback is not lifted by a centre-of-mass offset');
  assert.ok(unit.group.position.y > 0.5, 'the fallback still rises with the blast impulse');
});

test('casualties receive varied blast impulses instead of moving as a synchronized crowd', () => {
  const first = createSiegeRagdoll(makeUnit(1, 0), { x: 0, y: 0.8, z: 0 }, 3.8);
  const second = createSiegeRagdoll(makeUnit(1, 0.4), { x: 0, y: 0.8, z: 0 }, 3.8);
  assert.notDeepEqual(first.velocity, second.velocity);
  assert.notDeepEqual(first.angularVelocity, second.angularVelocity);
});

test('support height follows the rotated mannequin bounds instead of a fixed upright offset', () => {
  assert.ok(Math.abs(soldierSupportHeight({ x: 0, y: 0, z: 0 }, HALF_EXTENTS) - HALF_EXTENTS.y) < 1e-8);
  assert.ok(Math.abs(soldierSupportHeight({ x: 0, y: 0, z: Math.PI / 2 }, HALF_EXTENTS) - HALF_EXTENTS.x) < 1e-8);
  assert.ok(Math.abs(soldierSupportHeight({ x: Math.PI / 2, y: 0, z: 0 }, HALF_EXTENTS) - HALF_EXTENTS.z) < 1e-8);
});

test('invalid ragdoll inputs are rejected rather than corrupting unit transforms', () => {
  assert.throws(() => createSiegeRagdoll(null, {}, 3), TypeError);
  const unit = makeUnit();
  const ragdoll = createSiegeRagdoll(unit, { x: 0, y: 0, z: 0 }, 3);
  assert.equal(stepSiegeRagdoll(unit, ragdoll, 0, () => 0), false);
  assert.equal(stepSiegeRagdoll(unit, ragdoll, 0.1, null), false);
});


test('a rigged casualty drives independent torso, head and limb joints during flight and impact', () => {
  const unit = makeUnit(1, 0);
  const visual = new THREE.Group();
  visual.position.y = HALF_EXTENTS.y;
  visual.userData.siegeHalfExtents = { ...HALF_EXTENTS };
  unit.visual = visual;
  const bones = {};
  const names = ['pelvis', 'spine', 'chest', 'neck', 'head', 'upper_arm.L', 'forearm.L', 'hand.L', 'thigh.R', 'shin.R', 'foot.R'];
  let parent = null;
  for (const name of names) {
    const bone = new THREE.Bone();
    bone.name = name;
    if (parent) parent.add(bone);
    else visual.add(bone);
    bones[name] = bone;
    parent = bone;
  }
  unit.visual.userData.siegeBones = bones;
  const ragdoll = createSiegeRagdoll(unit, { x: 0, y: 0.8, z: 0 }, 3.8);
  assert.equal(ragdoll.jointStates.length, names.length, 'all supported body joints receive physics state');
  const startingArm = bones['upper_arm.L'].quaternion.clone();
  const startingHead = bones.head.quaternion.clone();
  const terrainHeightAt = (x, z) => 0.5;
  for (let frame = 0; frame < 24; frame++) {
    stepSiegeRagdoll(unit, ragdoll, 1 / 60, terrainHeightAt);
  }
  assert.ok(bones['upper_arm.L'].quaternion.angleTo(startingArm) > 0.02,
    'the arm flops independently instead of remaining welded to the torso');
  assert.ok(bones.head.quaternion.angleTo(startingHead) > 0.005,
    'the head follows its own damped neck joint');
  assert.ok(ragdoll.jointStates.every(state => state.angularVelocity.every(Number.isFinite)));
});


test('Fireball blast throws exposed soldiers several metres into the air', () => {
  const direct = makeUnit(0.5, 0);
  const outer = makeUnit(3.5, 0);
  const directState = createSiegeRagdoll(direct, { x: 0, y: 0.8, z: 0 }, 3.8, direct);
  const outerState = createSiegeRagdoll(outer, { x: 0, y: 0.8, z: 0 }, 3.8);
  const directApex = directState.velocity.y ** 2 / (2 * SIEGE_RAGDOLL_PHYSICS.gravity);
  const outerApex = outerState.velocity.y ** 2 / (2 * SIEGE_RAGDOLL_PHYSICS.gravity);

  assert.ok(directApex > 5, 'a direct/near-centre hit should send a soldier roughly five metres or more upward');
  assert.ok(outerApex >= 4.15, 'even soldiers near the blast edge must rise at least four metres');
  assert.ok(directApex > outerApex * 1.6, 'direct hits must still produce a clearly higher launch than edge hits');
});


test('every soldier inside the Fireball blast rises at least four metres on a natural outward arc', () => {
  const blastRadius = 3.8;
  const impact = { x: 0, y: 0.8, z: 0 };
  const exposedUnits = [
    { unit: makeUnit(0.5, 0), direct: true },
    { unit: makeUnit(2.0, 0), direct: false },
    { unit: makeUnit(blastRadius, 0), direct: false }
  ];

  for (const { unit, direct } of exposedUnits) {
    const startX = unit.group.position.x;
    const ragdoll = createSiegeRagdoll(unit, impact, blastRadius, direct ? unit : null);
    let maximumHeight = ragdoll.height;
    let apexFrame = 0;
    let previousHeight = ragdoll.height;
    let beganDescending = false;

    for (let frame = 1; frame <= 240; frame++) {
      stepSiegeRagdoll(unit, ragdoll, 1 / 120, () => 0);
      if (ragdoll.height > maximumHeight) {
        maximumHeight = ragdoll.height;
        apexFrame = frame;
      }
      if (frame > apexFrame && ragdoll.height < previousHeight) beganDescending = true;
      previousHeight = ragdoll.height;
    }

    assert.ok(maximumHeight >= 4.15,
      'blast exposure must lift every casualty at least four metres, including at the outer edge');
    assert.ok(apexFrame > 30 && apexFrame < 150,
      'the body should follow a ballistic rise rather than teleporting upward');
    assert.ok(beganDescending, 'gravity must pull the unit back down after its apex');
    assert.ok(unit.group.position.x > startX + 2,
      'the shockwave should carry the body outward instead of launching it vertically like a rocket');
  }
});
