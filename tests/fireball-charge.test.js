import test from 'node:test';
import assert from 'node:assert/strict';
import { fireballGlyphChargeProgress } from '../src/fireball-charge.js';

function circleSamples(count = 65, radius = 100) {
  return Array.from({ length: count }, (_, index) => {
    const angle = Math.PI * 2 * index / (count - 1);
    return { x: 240 + Math.cos(angle) * radius, y: 180 + Math.sin(angle) * radius };
  });
}

test('Fireball charge grows with the portion of the circle traced', () => {
  const full = circleSamples();
  const quarter = full.slice(0, 17);
  const half = full.slice(0, 33);
  const quarterCharge = fireballGlyphChargeProgress(quarter);
  const halfCharge = fireballGlyphChargeProgress(half);
  const fullCharge = fireballGlyphChargeProgress(full);

  assert.ok(quarterCharge > 0 && quarterCharge < halfCharge);
  assert.ok(halfCharge < fullCharge);
  assert.ok(fullCharge > .96 && fullCharge <= 1);
});

test('Fireball charge handles empty, malformed and non-finite pointer samples', () => {
  assert.equal(fireballGlyphChargeProgress(null), 0);
  assert.equal(fireballGlyphChargeProgress([]), 0);
  assert.equal(fireballGlyphChargeProgress([{ x: 1, y: 2 }]), 0);
  assert.equal(fireballGlyphChargeProgress([
    { x: 0, y: 0 }, { x: NaN, y: 2 }, { x: Infinity, y: 3 }
  ]), 0);
  assert.ok(Number.isFinite(fireballGlyphChargeProgress([
    { x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }, { x: 0, y: 30 }
  ])));
});

test('Fireball charge is clamped for overshooting or self-crossing pointer paths', () => {
  const path = circleSamples(65, 50);
  path.push(...circleSamples(65, 50).reverse());
  assert.equal(fireballGlyphChargeProgress(path), 1);
});
