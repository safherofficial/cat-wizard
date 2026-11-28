import assert from 'node:assert/strict';
import test from 'node:test';
import { ROCK_CLUSTER_LAYOUT, terrainRelief } from '../src/meadow-art.js';

test('forest rocks stay outside the playable meadow bounds', () => {
  assert.ok(ROCK_CLUSTER_LAYOUT.length >= 12);
  for (const [x, z] of ROCK_CLUSTER_LAYOUT) {
    assert.ok(Math.abs(x) > 18 || Math.abs(z) > 13.2, `rock cluster overlaps playable bounds at ${x}, ${z}`);
    assert.ok(Math.abs(x) <= 35 && z >= -31 && z <= 23, `rock cluster falls outside outer terrain at ${x}, ${z}`);
  }
});

test('rock scatter positions have valid ground heights', () => {
  for (const [x, z] of ROCK_CLUSTER_LAYOUT) {
    const height = terrainRelief(x, z);
    assert.ok(Number.isFinite(height));
    assert.ok(height >= 0 && height <= 3.2);
  }
});

test('rock scatter layout is deterministic and immutable', () => {
  const snapshot = ROCK_CLUSTER_LAYOUT.map(([x, z]) => [x, z]);
  assert.deepEqual(ROCK_CLUSTER_LAYOUT, snapshot);
  assert.ok(Object.isFrozen(ROCK_CLUSTER_LAYOUT));
  assert.ok(ROCK_CLUSTER_LAYOUT.every(point => Object.isFrozen(point)));
});
