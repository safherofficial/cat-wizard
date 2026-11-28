import assert from 'node:assert/strict';
import test from 'node:test';
import { terrainRelief } from '../src/meadow-art.js';

test('the complete playable footprint remains level', () => {
  const playablePoints = [
    [0, 0],
    [16.7, 0], [-16.7, 0],
    [0, 12.2], [0, -12.2],
    [16.7, 12.2], [-16.7, -12.2],
    [16.7, -12.2], [-16.7, 12.2]
  ];

  for (const [x, z] of playablePoints) {
    assert.equal(terrainRelief(x, z), 0, `expected flat terrain at ${x}, ${z}`);
  }
});

test('the perimeter transitions smoothly into raised terrain', () => {
  const boundary = terrainRelief(16.9, 0);
  const justOutside = terrainRelief(17, 0);
  const fartherOut = terrainRelief(21, 0);

  assert.equal(boundary, 0);
  assert.ok(justOutside >= 0);
  assert.ok(fartherOut > justOutside);
});

test('distant landforms are deterministic, finite and bounded', () => {
  const samplePoints = [
    [-24, -17], [0, -23], [24, -15], [-27, 4], [27, 6],
    [-35, -31], [35, 23], [0, 0]
  ];

  for (const [x, z] of samplePoints) {
    const height = terrainRelief(x, z);
    assert.ok(Number.isFinite(height));
    assert.ok(height >= 0 && height <= 3.2);
    assert.equal(height, terrainRelief(x, z));
  }
});
