import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFrogWizardFallback, buildWisps } from '../src/world-art.js';

test('loading fallback is a frog wizard, never the old cat character', () => {
  const character = buildFrogWizardFallback();
  const meshNames = [];
  character.traverse(node => {
    if (node.isMesh) meshNames.push(node.name);
  });

  assert.equal(character.name, 'FrogWizardFallback');
  assert.ok(meshNames.length >= 15, 'fallback should have a recognizable assembled character');
  assert.ok(character.children.some(node => node.geometry?.type === 'SphereGeometry'), 'frog head and eyes should be present');
});

test('the meadow no longer spawns combat wisps', () => {
  const enemies = buildWisps({ scene: { add() { throw new Error('enemy scene should not be touched'); } } });
  assert.deepEqual(enemies, []);
});
