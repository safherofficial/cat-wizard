import test from 'node:test';
import assert from 'node:assert/strict';
import { recognizeGesture, SPELLS } from '../src/gesture.js';

const circle = Array.from({ length: 64 }, (_, index) => {
  const angle = Math.PI * 2 * index / 63;
  return { x: 180 + Math.cos(angle) * 90, y: 120 + Math.sin(angle) * 90 };
});

test('Fireball is the only active rune and uses a closed circle', () => {
  assert.deepEqual(Object.keys(SPELLS), ['Fireball']);
  assert.equal(recognizeGesture(circle)?.spell, 'Fireball');
});

test('Fireball circle works reversed, rotated, translated and scaled', () => {
  assert.equal(recognizeGesture([...circle].reverse())?.spell, 'Fireball');
  const angle = 0.62, scale = 1.35;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const transformed = circle.map(point => ({
    x: 320 + (point.x * cos - point.y * sin) * scale,
    y: 210 + (point.x * sin + point.y * cos) * scale
  }));
  assert.equal(recognizeGesture(transformed)?.spell, 'Fireball');
});

test('a click, straight line or incomplete circle cannot cast Fireball', () => {
  assert.equal(recognizeGesture([{ x: 2, y: 3 }, { x: 3, y: 3 }]), null);
  const line = Array.from({ length: 30 }, (_, index) => ({ x: index * 6, y: index * 2 }));
  assert.equal(recognizeGesture(line), null);
  assert.notEqual(recognizeGesture(circle.slice(0, 54))?.spell, 'Fireball');
});

test('closed circle tolerates a small release gap but rejects unfinished arcs', () => {
  assert.equal(recognizeGesture(circle.slice(0, 60))?.spell, 'Fireball');
  assert.notEqual(recognizeGesture(circle.slice(0, 55))?.spell, 'Fireball');
});

test('invalid pointer samples do not compromise glyph recognition', () => {
  const noisy = [...circle.slice(0, 20), null, { x: Number.NaN, y: 10 }, ...circle.slice(19)];
  assert.equal(recognizeGesture(noisy)?.spell, 'Fireball');
  assert.equal(recognizeGesture([{ x: 1, y: 1 }, null, { x: 2, y: 2 }]), null);
});
