import test from 'node:test';
import assert from 'node:assert/strict';
import { gestureAimScreenPoint } from '../src/spell-targeting.js';

test('closed circular glyph aims at its center rather than its release point', () => {
  const circle = Array.from({ length: 65 }, (_, index) => {
    const angle = Math.PI * 2 * index / 64;
    return { x: 240 + Math.cos(angle) * 90, y: 160 + Math.sin(angle) * 90 };
  });
  const aim = gestureAimScreenPoint(circle);
  assert.ok(Math.abs(aim.x - 240) < 1);
  assert.ok(Math.abs(aim.y - 160) < 1);
  assert.ok(Math.hypot(aim.x - circle.at(-1).x, aim.y - circle.at(-1).y) > 80);
});

test('symmetric glyph path aims at its geometric center', () => {
  const triangle = [
    { x: 300, y: 40 },
    { x: 420, y: 250 },
    { x: 180, y: 250 },
    { x: 300, y: 40 }
  ];
  const aim = gestureAimScreenPoint(triangle);
  assert.ok(Math.abs(aim.x - 300) < 1);
  assert.ok(Math.abs(aim.y - 180) < 1);
});

test('resampling keeps aim stable when pointer samples are unevenly spaced', () => {
  const horizontal = Array.from({ length: 21 }, (_, index) => ({
    x: index * 5,
    y: 100
  }));
  const vertical = Array.from({ length: 21 }, (_, index) => ({
    x: 100,
    y: 100 + index * 5
  })).slice(1);
  const evenlySpaced = [...horizontal, ...vertical];
  const uneven = [
    evenlySpaced[0],
    evenlySpaced[3],
    evenlySpaced[12],
    evenlySpaced[20],
    evenlySpaced[26],
    evenlySpaced[34],
    evenlySpaced[40]
  ];
  const a = gestureAimScreenPoint(evenlySpaced);
  const b = gestureAimScreenPoint(uneven);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < .01);
});

test('a single-point path remains a valid live preview position', () => {
  assert.deepEqual(
    gestureAimScreenPoint([{ x: 83, y: 141 }]),
    { x: 83, y: 141 }
  );
});

test('empty or invalid paths do not produce an aim point', () => {
  assert.equal(gestureAimScreenPoint([]), null);
  assert.equal(gestureAimScreenPoint(null), null);
  assert.equal(gestureAimScreenPoint([{ x: 1, y: Number.NaN }]), null);
});

test('calculating the aim point does not mutate the drawn path', () => {
  const path = [
    { x: 10, y: 20 },
    { x: 70, y: 80 },
    { x: 100, y: 30 }
  ];
  const snapshot = structuredClone(path);
  gestureAimScreenPoint(path);
  assert.deepEqual(path, snapshot);
});
