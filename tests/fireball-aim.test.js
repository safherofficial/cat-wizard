import test from 'node:test';
import assert from 'node:assert/strict';
import { FIREBALL_TRAJECTORY } from '../src/fireball-trajectory.js';
import {
  glyphScreenCenter,
  normalizedDeviceCoordinates,
  directionToTarget,
  ballisticLaunchToTarget
} from '../src/fireball-aim.js';

test('glyph centre follows the drawn circle instead of a fixed screen direction', () => {
  const circle = (cx, cy) => Array.from({ length: 48 }, (_, index) => {
    const angle = Math.PI * 2 * index / 48;
    return { x: cx + Math.cos(angle) * 34, y: cy + Math.sin(angle) * 34 };
  });
  const first = glyphScreenCenter(circle(180, 140));
  const second = glyphScreenCenter(circle(410, 260));
  assert.ok(first && Math.hypot(first.x - 180, first.y - 140) < 0.1);
  assert.ok(second && Math.hypot(second.x - 410, second.y - 260) < 0.1);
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


test('gravity compensation makes the ballistic path reach the glyph target', () => {
  const origin = { x: 1.2, y: 1.9, z: 4.5 };
  const target = { x: -18, y: -0.1, z: -32 };
  const gravity = 8.5;
  const launch = ballisticLaunchToTarget(origin, target, 22, gravity, 3.4);
  assert.ok(launch);
  const impact = {
    x: origin.x + launch.direction.x * launch.speed * launch.flightTime,
    y: origin.y + launch.direction.y * launch.speed * launch.flightTime -
      .5 * gravity * launch.flightTime ** 2,
    z: origin.z + launch.direction.z * launch.speed * launch.flightTime
  };
  assert.ok(Math.abs(impact.x - target.x) < 1e-9);
  assert.ok(Math.abs(impact.y - target.y) < 1e-9);
  assert.ok(Math.abs(impact.z - target.z) < 1e-9);
});

test('ballistic targeting rejects invalid speeds, gravity and points', () => {
  assert.equal(ballisticLaunchToTarget(null, { x: 1, y: 2, z: 3 }, 22, 8.5), null);
  assert.equal(ballisticLaunchToTarget({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 0, 8.5), null);
  assert.equal(ballisticLaunchToTarget({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 22, -1), null);
});

test('glyph centre remains accurate when the hand moves at uneven speeds', () => {
  const points = [];
  const centre = { x: 265, y: 185 };
  for (let index = 0; index <= 180; index++) {
    const angle = Math.PI * 2 * index / 180;
    const warped = angle < Math.PI
      ? angle * 0.35
      : Math.PI * 0.35 + (angle - Math.PI) * 1.65;
    points.push({
      x: centre.x + Math.cos(warped) * 62,
      y: centre.y + Math.sin(warped) * 62
    });
  }
  const fitted = glyphScreenCenter(points);
  assert.ok(fitted);
  assert.ok(Math.hypot(fitted.x - centre.x, fitted.y - centre.y) < 1.25);
});

test('glyph centre ignores invalid and repeated pointer samples', () => {
  const points = [
    { x: 100, y: 100 },
    { x: 100, y: 100 },
    null,
    { x: Number.NaN, y: 7 },
    { x: 140, y: 100 },
    { x: 140, y: 140 },
    { x: 100, y: 140 },
    { x: 100, y: 100 }
  ];
  assert.ok(glyphScreenCenter(points));
});

test('short-range Fireball gets enough airtime to read as a projectile', () => {
  const launch = ballisticLaunchToTarget(
    { x: 0, y: 1.8, z: 0 },
    { x: 0, y: 0, z: -2 },
    22, 8.5, 3.4
  );
  assert.ok(launch);
  assert.equal(launch.flightTime, 0.24);
  const impactY = 1.8 +
    launch.direction.y * launch.speed * launch.flightTime -
    0.5 * 8.5 * launch.flightTime ** 2;
  assert.ok(Math.abs(impactY) < 1e-9);
});


test('siege Fireball flies as a fast, shallow magical bolt rather than a mortar arc', () => {
  const origin = { x: 0, y: 42, z: 0 };
  const target = { x: 20, y: 2, z: -140 };
  const launch = ballisticLaunchToTarget(
    origin,
    target,
    FIREBALL_TRAJECTORY.speed,
    FIREBALL_TRAJECTORY.gravity,
    FIREBALL_TRAJECTORY.maxDuration
  );

  assert.ok(launch);
  assert.equal(FIREBALL_TRAJECTORY.speed, 46);
  assert.equal(FIREBALL_TRAJECTORY.gravity, 1.8);
  assert.ok(launch.flightTime < 3.3);

  const midpointTime = launch.flightTime * 0.5;
  const midpoint = {
    x: origin.x + launch.direction.x * launch.speed * midpointTime,
    y: origin.y + launch.direction.y * launch.speed * midpointTime -
      0.5 * FIREBALL_TRAJECTORY.gravity * midpointTime ** 2,
    z: origin.z + launch.direction.z * launch.speed * midpointTime
  };
  const straightMidpointY = (origin.y + target.y) * 0.5;
  const arcAboveStraightPath = midpoint.y - straightMidpointY;

  // At siege range the projectile must stay close to the direct line:
  // old 8.5 m/s² gravity produced a 10+ metre lob at comparable flight times.
  assert.ok(arcAboveStraightPath >= 0);
  assert.ok(arcAboveStraightPath < 2.5);
  assert.ok(Math.hypot(
    midpoint.x - (origin.x + target.x) * 0.5,
    midpoint.z - (origin.z + target.z) * 0.5
  ) < 1e-8);
  assert.ok(FIREBALL_TRAJECTORY.maxAimDistance <=
    FIREBALL_TRAJECTORY.speed * FIREBALL_TRAJECTORY.maxDuration);
});
