import test from 'node:test';
import assert from 'node:assert/strict';
import {
  glyphScreenCenter,
  normalizedDeviceCoordinates,
  directionToTarget
} from '../src/fireball-aim.js';

test('glyph centre follows the drawn circle instead of a fixed screen direction', () => {
  const circle = (cx, cy) => Array.from({ length: 48 }, (_, index) => {
    const angle = Math.PI * 2 * index / 48;
    return { x: cx + Math.cos(angle) * 34, y: cy + Math.sin(angle) * 34 };
  });
  assert.deepEqual(glyphScreenCenter(circle(180, 140)), { x: 180, y: 140 });
  assert.deepEqual(glyphScreenCenter(circle(410, 260)), { x: 410, y: 260 });
});

test('screen points map to the correct camera ray coordinates', () => {
  const viewport = { left: 100, top: 50, width: 800, height: 600 };
  assert.deepEqual(normalizedDeviceCoordinates({ x: 100, y: 50 }, viewport), { x: -1, y: 1 });
  assert.deepEqual(normalizedDeviceCoordinates({ x: 500, y: 350 }, viewport), { x: 0, y: 0 });
  assert.deepEqual(normalizedDeviceCoordinates({ x: 900, y: 650 }, viewport), { x: 1, y: -1 });
});

test('different world aim points produce different normalized fireball directions', () => {
  const origin = { x: 0, y: 1.7, z: 0 };
  const left = directionToTarget(origin, { x: -20, y: 0, z: -35 });
  const right = directionToTarget(origin, { x: 20, y: 0, z: -35 });
  const near = directionToTarget(origin, { x: 0, y: 0, z: -12 });
  assert.ok(left && right && near);
  assert.ok(left.x < 0 && right.x > 0);
  assert.notEqual(left.x, right.x);
  assert.notEqual(near.z, left.z);
  for (const direction of [left, right, near]) {
    assert.ok(Math.abs(Math.hypot(direction.x, direction.y, direction.z) - 1) < 1e-10);
  }
});

test('invalid glyph points and degenerate aim targets are safely rejected', () => {
  assert.equal(glyphScreenCenter([]), null);
  assert.equal(glyphScreenCenter([{ x: 1, y: 2 }, { x: 1, y: 2 }, { x: 1, y: 2 }]), null);
  assert.equal(normalizedDeviceCoordinates({ x: 0, y: 0 }, { left: 0, top: 0, width: 0, height: 100 }), null);
  assert.equal(directionToTarget({ x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 3 }), null);
});
