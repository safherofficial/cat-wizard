import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraRelativeMovement } from '../src/camera-controls.js';

test('forward and strafe use the default camera facing', () => {
  const forward = cameraRelativeMovement(0, 1, 0);
  const backward = cameraRelativeMovement(0, -1, 0);
  const right = cameraRelativeMovement(1, 0, 0);
  assert.ok(Math.abs(forward.x) < 1e-10);
  assert.equal(forward.z, -1);
  assert.equal(backward.z, 1);
  assert.equal(right.x, 1);
  assert.ok(Math.abs(right.z) < 1e-10);
});

test('movement rotates with the camera yaw', () => {
  const quarterTurn = Math.PI / 2;
  const forward = cameraRelativeMovement(0, 1, quarterTurn);
  const right = cameraRelativeMovement(1, 0, quarterTurn);
  assert.ok(Math.abs(forward.x + 1) < 1e-10);
  assert.ok(Math.abs(forward.z) < 1e-10);
  assert.ok(Math.abs(right.x) < 1e-10);
  assert.ok(Math.abs(right.z + 1) < 1e-10);
});

test('diagonal movement preserves input magnitude before normalization', () => {
  const move = cameraRelativeMovement(1, 1, .73);
  assert.ok(Math.abs(Math.hypot(move.x,move.z)-Math.SQRT2) < 1e-10);
});
