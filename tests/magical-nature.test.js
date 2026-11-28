import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MUSHROOM_PATCH_LAYOUT,
  WILDFLOWER_PATCH_LAYOUT,
  terrainRelief
} from '../src/meadow-art.js';

const isOutsidePlayableBounds = (x, z) => Math.abs(x) > 16.7 || Math.abs(z) > 12.2;

test('giant mushroom patches stay on the outer landscape', () => {
  assert.equal(MUSHROOM_PATCH_LAYOUT.length, 8);
  for (const [x, z, style] of MUSHROOM_PATCH_LAYOUT) {
    assert.ok(isOutsidePlayableBounds(x, z), `mushroom patch overlaps playable space at ${x}, ${z}`);
    assert.ok(Math.abs(x) <= 35 && z >= -31 && z <= 23);
    assert.ok(Number.isInteger(style) && style >= 0 && style <= 4);
  }
});

test('wildflower patches decorate the meadow fringe without changing the playable footprint', () => {
  assert.equal(WILDFLOWER_PATCH_LAYOUT.length, 8);
  for (const [x, z, palette] of WILDFLOWER_PATCH_LAYOUT) {
    assert.ok(isOutsidePlayableBounds(x, z), `wildflower patch overlaps playable space at ${x}, ${z}`);
    assert.ok(Math.abs(x) <= 20 && Math.abs(z) <= 15);
    assert.ok(Number.isInteger(palette) && palette >= 0 && palette <= 7);
  }
});

test('magical nature layouts are deterministic and immutable', () => {
  assert.ok(Object.isFrozen(MUSHROOM_PATCH_LAYOUT));
  assert.ok(Object.isFrozen(WILDFLOWER_PATCH_LAYOUT));
  assert.ok(MUSHROOM_PATCH_LAYOUT.every(point => Object.isFrozen(point)));
  assert.ok(WILDFLOWER_PATCH_LAYOUT.every(point => Object.isFrozen(point)));

  const mushrooms = MUSHROOM_PATCH_LAYOUT.map(([x, z, style]) => [x, z, style]);
  const flowers = WILDFLOWER_PATCH_LAYOUT.map(([x, z, palette]) => [x, z, palette]);
  assert.deepEqual(MUSHROOM_PATCH_LAYOUT, mushrooms);
  assert.deepEqual(WILDFLOWER_PATCH_LAYOUT, flowers);
});

test('all decorative patch ground heights are finite and bounded', () => {
  for (const [x, z] of [...MUSHROOM_PATCH_LAYOUT, ...WILDFLOWER_PATCH_LAYOUT]) {
    const height = terrainRelief(x, z);
    assert.ok(Number.isFinite(height));
    assert.ok(height >= 0 && height <= 3.2);
  }
});
