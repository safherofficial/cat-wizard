import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RIVER_BRIDGE_LAYOUT,
  RIVER_CONTROL_POINTS,
  RIVER_REED_LAYOUT,
  RIVER_TRIBUTARY_POINTS,
  terrainRelief
} from '../src/meadow-art.js';

test('the river keeps a deterministic, immutable winding course', () => {
  assert.equal(RIVER_CONTROL_POINTS.length, 9);
  assert.ok(Object.isFrozen(RIVER_CONTROL_POINTS));
  for (const point of RIVER_CONTROL_POINTS) {
    assert.ok(Object.isFrozen(point));
    assert.equal(point.length, 2);
    assert.ok(point.every(Number.isFinite));
    assert.ok(Math.abs(point[0]) <= 18);
    assert.ok(point[1] >= -10 && point[1] <= -8.5);
  }
  assert.ok(RIVER_CONTROL_POINTS.every((point, index) =>
    index === 0 || point[0] > RIVER_CONTROL_POINTS[index - 1][0]
  ));
});

test('riverbank reeds stay outside the water ribbon and use valid curve anchors', () => {
  assert.equal(RIVER_REED_LAYOUT.length, 15);
  assert.ok(Object.isFrozen(RIVER_REED_LAYOUT));
  for (const [position, side, offset] of RIVER_REED_LAYOUT) {
    assert.ok(position > 0 && position < 1);
    assert.ok(side === -1 || side === 1);
    assert.ok(offset >= 1.35 && offset <= 1.6);
  }
});

test('the footbridge is sized to span the river without changing the playable plane', () => {
  assert.ok(Object.isFrozen(RIVER_BRIDGE_LAYOUT));
  assert.ok(RIVER_BRIDGE_LAYOUT.curvePosition > .6 && RIVER_BRIDGE_LAYOUT.curvePosition < .75);
  assert.ok(RIVER_BRIDGE_LAYOUT.width >= 2.4 && RIVER_BRIDGE_LAYOUT.width <= 2.7);
  assert.ok(RIVER_BRIDGE_LAYOUT.length >= 3.5 && RIVER_BRIDGE_LAYOUT.length <= 4);
  assert.ok(RIVER_BRIDGE_LAYOUT.rise >= .18 && RIVER_BRIDGE_LAYOUT.rise <= .3);
});

test('the narrow tributary meets the main river near its eastern bank', () => {
  assert.equal(RIVER_TRIBUTARY_POINTS.length, 4);
  assert.ok(Object.isFrozen(RIVER_TRIBUTARY_POINTS));
  for (const point of RIVER_TRIBUTARY_POINTS) {
    assert.ok(Object.isFrozen(point));
    assert.ok(point.every(Number.isFinite));
    assert.ok(Math.abs(point[0]) <= 20 && point[1] >= -16 && point[1] <= -8);
  }

  const [joinX, joinZ] = RIVER_TRIBUTARY_POINTS.at(-1);
  const nearest = RIVER_CONTROL_POINTS.reduce((best, [x, z]) =>
    Math.min(best, Math.hypot(joinX - x, joinZ - z)), Infinity);
  assert.ok(nearest < 2.2, 'tributary endpoint should meet the eastern river section');
});

test('all river, bank and tributary anchors have finite bounded terrain relief', () => {
  const anchors = [...RIVER_CONTROL_POINTS, ...RIVER_TRIBUTARY_POINTS];
  for (const [x, z] of anchors) {
    const height = terrainRelief(x, z);
    assert.ok(Number.isFinite(height));
    assert.ok(height >= 0 && height <= 3.2);
  }
});
