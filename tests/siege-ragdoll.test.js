import assert from 'node:assert/strict';
import test from 'node:test';
import { createSiegeRagdoll, stepSiegeRagdoll, SIEGE_RAGDOLL_PHYSICS } from '../src/siege-ragdoll.js';

function makeUnit(x = 3, z = 0) {
  return {
    id: 'defender_01',
    group: {
      position: { x, y: 0.5, z },
      rotation: { x: 0, y: 0, z: 0 }
    },
    visual: {
      position: { y: 0.06 },
      rotation: { x: 0, y: 0, z: 0 }
    }
  };
}

test('a Fireball launches a soldier away from the blast with upward and tumbling velocity', () => {
  const unit = makeUnit(2, 0);
  const ragdoll = createSiegeRagdoll(unit, { x: 0, y: 0.8, z: 0 }, 3.8);
  assert.ok(ragdoll.velocity.x > 0, 'the body is thrown away from the impact');
  assert.ok(ragdoll.velocity.y > 5, 'the body lifts visibly into the air');
  assert.ok(Math.hypot(ragdoll.angularVelocity.x, ragdoll.angularVelocity.y, ragdoll.angularVelocity.z) > 5);
  assert.equal(ragdoll.settled, false);
});

test('a direct Fireball hit throws its target harder than an outer-edge casualty', () => {
  const direct = makeUnit(0.5, 0);
  const edge = makeUnit(3.5, 0);
  const directState = createSiegeRagdoll(direct, { x: 0, y: 0.8, z: 0 }, 3.8, direct);
  const edgeState = createSiegeRagdoll(edge, { x: 0, y: 0.8, z: 0 }, 3.8);
  assert.ok(directState.velocity.y > edgeState.velocity.y);
  assert.ok(Math.hypot(directState.velocity.x, directState.velocity.z) > Math.hypot(edgeState.velocity.x, edgeState.velocity.z));
});

test('the airborne dummy tumbles, bounces and settles as a visible body on the terrain', () => {
  const unit = makeUnit(1, 0);
  const initialX = unit.group.position.x;
  const ragdoll = createSiegeRagdoll(unit, { x: 0, y: 0.8, z: 0 }, 3.8);
  const terrainHeightAt = (x, z) => 0.5 + x * 0.01 + z * 0.005;

  stepSiegeRagdoll(unit, ragdoll, 0.08, terrainHeightAt);
  assert.ok(ragdoll.height > 0.06);
  assert.ok(unit.group.position.x > initialX);
  assert.ok(Math.abs(unit.visual.rotation.x) + Math.abs(unit.visual.rotation.z) > 0.1);

  for (let frame = 0; frame < 900 && !ragdoll.settled; frame++) {
    stepSiegeRagdoll(unit, ragdoll, 1 / 60, terrainHeightAt);
  }
  assert.equal(ragdoll.settled, true);
  assert.equal(ragdoll.landed, true);
  assert.ok(ragdoll.bounces <= SIEGE_RAGDOLL_PHYSICS.maximumBounces);
  assert.ok(Math.abs(unit.group.position.y - terrainHeightAt(unit.group.position.x, unit.group.position.z)) < 1e-8);
  assert.ok(Math.abs(unit.visual.rotation.z) > 1, 'the soldier remains lying on the ground');
  assert.ok(unit.group.visible !== false, 'the fallen soldier is not removed after impact');
});

test('invalid ragdoll inputs are rejected rather than corrupting unit transforms', () => {
  assert.throws(() => createSiegeRagdoll(null, {}, 3), TypeError);
  const unit = makeUnit();
  const ragdoll = createSiegeRagdoll(unit, { x: 0, y: 0, z: 0 }, 3);
  assert.equal(stepSiegeRagdoll(unit, ragdoll, 0, () => 0), false);
  assert.equal(stepSiegeRagdoll(unit, ragdoll, 0.1, null), false);
});
