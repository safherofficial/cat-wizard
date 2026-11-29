import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIREBALL_TRAJECTORY,
  ballisticPositionAt,
  createFireballDirection,
  findNearestSphereHit,
  launchElevationFromCameraPitch,
  segmentSphereHit
} from '../src/fireball-trajectory.js';

test('horizontal fire direction follows character facing yaw', () => {
  const forward = createFireballDirection(0, 0);
  assert.ok(Math.abs(forward.x) < 1e-8);
  assert.equal(forward.y, 0);
  assert.ok(Math.abs(forward.z - 1) < 1e-8);
  const turned = createFireballDirection(Math.PI / 2, 0);
  assert.ok(Math.abs(turned.x - 1) < 1e-8);
  assert.ok(Math.abs(turned.z) < 1e-8);
});

test('camera pitch calibrates launch elevation within safe bounds', () => {
  const reference = launchElevationFromCameraPitch(FIREBALL_TRAJECTORY.referenceCameraPitch);
  const lowerCamera = launchElevationFromCameraPitch(FIREBALL_TRAJECTORY.referenceCameraPitch - 0.2);
  const higherCamera = launchElevationFromCameraPitch(FIREBALL_TRAJECTORY.referenceCameraPitch + 0.2);
  assert.ok(Math.abs(reference - FIREBALL_TRAJECTORY.defaultElevation) < 1e-8);
  assert.ok(lowerCamera > reference);
  assert.ok(higherCamera < reference);
  assert.ok(launchElevationFromCameraPitch(-100) <= FIREBALL_TRAJECTORY.maxElevation);
  assert.ok(launchElevationFromCameraPitch(100) >= FIREBALL_TRAJECTORY.minElevation);
});

test('ballistic path rises and then descends under gravity', () => {
  const direction = createFireballDirection(0, Math.PI / 6);
  const origin = { x: 0, y: 1, z: 0 };
  const early = ballisticPositionAt(origin, direction, 20, 8, 0.25);
  const late = ballisticPositionAt(origin, direction, 20, 8, 2.8);
  assert.ok(early.y > origin.y);
  assert.ok(late.y < early.y);
  assert.ok(late.z > early.z);
  assert.equal(ballisticPositionAt(origin, direction, 20, 8, 0).y, origin.y);
});

test('swept collision stops at the first obstacle on the projectile segment', () => {
  const start = { x: 0, y: 1, z: 0 }, end = { x: 0, y: 1, z: 10 };
  const near = { center: { x: 0, y: 1, z: 4 }, radius: 0.6, id: 'near' };
  const far = { center: { x: 0, y: 1, z: 8 }, radius: 0.6, id: 'far' };
  const hit = findNearestSphereHit(start, end, [far, near], 0.2);
  assert.equal(hit.collider.id, 'near');
  assert.ok(hit.t < 0.5);
  assert.ok(Math.abs(hit.point.z - 3.2) < 1e-8);
});

test('swept collision catches an obstacle between rendered frame positions', () => {
  const hit = segmentSphereHit(
    { x: -3, y: 1, z: 0 }, { x: 3, y: 1, z: 0 },
    { x: 0, y: 1, z: 0 }, 0.5
  );
  assert.ok(hit);
  assert.ok(Math.abs(hit.point.x + 0.5) < 1e-8);
});

test('collision helpers reject malformed or out-of-segment data', () => {
  assert.equal(segmentSphereHit(
    { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, 0.5
  ), null);
  assert.equal(segmentSphereHit(
    { x: Number.NaN, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 1
  ), null);
  assert.equal(findNearestSphereHit(
    { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, null, 0.2
  ), null);
});
