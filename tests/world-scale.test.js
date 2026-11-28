import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WORLD_ACTIVE_CHUNK_RADIUS,
  WORLD_CHUNK_SEGMENTS,
  WORLD_CHUNK_SIZE,
  WORLD_METERS_PER_UNIT,
  WORLD_RADIUS_METERS,
  WORLD_VISIBLE_RADIUS_METERS,
  getActiveChunkCoordinates,
  isInsideWorldRadius,
  worldHeightAt
} from '../src/world-stream.js';

test('the world is exactly 30 kilometres in playable radius at one metre per unit', () => {
  assert.equal(WORLD_RADIUS_METERS, 30000);
  assert.equal(WORLD_METERS_PER_UNIT, 1);
  assert.equal(WORLD_RADIUS_METERS / WORLD_METERS_PER_UNIT, 30000);
  assert.ok(isInsideWorldRadius(30000, 0));
  assert.ok(isInsideWorldRadius(0, -30000));
  assert.ok(!isInsideWorldRadius(30000.1, 0));
  assert.ok(!isInsideWorldRadius(0, -30000.1));
});

test('streamed horizon includes a visual buffer outside the playable radius', () => {
  assert.equal(WORLD_VISIBLE_RADIUS_METERS, 32000);
  assert.ok(WORLD_VISIBLE_RADIUS_METERS > WORLD_RADIUS_METERS);
  assert.equal(WORLD_CHUNK_SIZE, 512);
  assert.equal(WORLD_CHUNK_SEGMENTS, 128);
  assert.equal(WORLD_CHUNK_SIZE / WORLD_CHUNK_SEGMENTS, 4);
});

test('nearby chunk streaming is bounded, deterministic and overlap-free', () => {
  const first = getActiveChunkCoordinates(0, 0);
  const second = getActiveChunkCoordinates(0, 0);
  assert.equal(WORLD_ACTIVE_CHUNK_RADIUS, 2);
  assert.equal(first.length, 25);
  assert.deepEqual(first, second);
  assert.equal(new Set(first.map(chunk => chunk.key)).size, first.length);
  assert.ok(first.some(chunk => chunk.x === 0 && chunk.z === 0));

  const edge = getActiveChunkCoordinates(30000, 0);
  assert.ok(edge.length > 0);
  assert.ok(edge.length < first.length);
  for (const chunk of edge) assert.equal(chunk.key, chunk.x + ':' + chunk.z);
});

test('the preserved enchanted clearing retains its original floor height', () => {
  assert.equal(worldHeightAt(0, 0), -.09);
  assert.equal(worldHeightAt(12, 8), -.09);
  assert.ok(Number.isFinite(worldHeightAt(35, 18)));
});

test('procedural terrain remains deterministic and finite across the full map radius', () => {
  const samples = [
    [-30000, 0], [30000, 0], [0, -30000], [0, 30000],
    [-21213, 21213], [21213, -21213], [18500, 7200], [-12700, -24100]
  ];
  for (const [x, z] of samples) {
    const height = worldHeightAt(x, z);
    assert.ok(Number.isFinite(height));
    assert.ok(height >= -118 && height <= 142);
    assert.equal(height, worldHeightAt(x, z));
  }
  assert.notEqual(worldHeightAt(2500, 1200), worldHeightAt(-2500, -1200));
});

test('terrain height transitions smoothly away from the original meadow', () => {
  const left = worldHeightAt(37.99, 0);
  const right = worldHeightAt(38.01, 0);
  assert.ok(Math.abs(right - left) < 1);
});
