import assert from 'node:assert/strict';
import test from 'node:test';
import {
  areRequiredAssetsReady,
  REQUIRED_GAME_ASSETS,
  summarizeRequiredAssets
} from '../src/loading-gate.js';

test('the game requires the imported map, both armies and both first-person gear models', () => {
  assert.deepEqual(REQUIRED_GAME_ASSETS, ['world', 'soldiers', 'staff', 'book']);
});

test('the game gate remains closed until every required asset is really ready', () => {
  const states = { world: 'ready', soldiers: 'ready', staff: 'loading', book: 'ready' };
  assert.equal(areRequiredAssetsReady(states), false);
  assert.deepEqual(summarizeRequiredAssets(states), {
    ready: 3,
    total: 4,
    failed: [],
    pending: ['staff'],
    complete: false,
    progress: 66
  });
});

test('a failed required asset blocks startup instead of silently using an incomplete scene', () => {
  const states = { world: 'ready', soldiers: 'failed', staff: 'ready', book: 'ready' };
  const summary = summarizeRequiredAssets(states);
  assert.equal(summary.complete, false);
  assert.deepEqual(summary.failed, ['soldiers']);
  assert.deepEqual(summary.pending, []);
  assert.equal(areRequiredAssetsReady(states), false);
});

test('the gate opens only when all four required assets have completed loading', () => {
  const states = { world: 'ready', soldiers: 'ready', staff: 'ready', book: 'ready' };
  assert.equal(areRequiredAssetsReady(states), true);
  assert.equal(summarizeRequiredAssets(states).progress, 88);
});
