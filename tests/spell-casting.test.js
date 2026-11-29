import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CHARGE_MS,
  MIN_CAST_POWER,
  SPELL_ORDER,
  chargeProgressAt,
  chargePowerAt,
  nextSpell
} from '../src/spell-casting.js';

test('a quick tap releases at one-third power', () => {
  assert.equal(chargeProgressAt(0), 0);
  assert.equal(chargePowerAt(0), MIN_CAST_POWER);
});

test('charge power increases smoothly and never exceeds full strength', () => {
  const short = chargePowerAt(150);
  const middle = chargePowerAt(MAX_CHARGE_MS / 2);
  const full = chargePowerAt(MAX_CHARGE_MS);
  assert.ok(short > MIN_CAST_POWER);
  assert.ok(middle > short);
  assert.equal(full, 1);
  assert.equal(chargePowerAt(MAX_CHARGE_MS * 3), 1);
  assert.equal(chargeProgressAt(MAX_CHARGE_MS * 3), 1);
});

test('invalid elapsed times safely produce the minimum charge', () => {
  assert.equal(chargeProgressAt(Number.NaN), 0);
  assert.equal(chargePowerAt(Number.NaN), MIN_CAST_POWER);
  assert.equal(chargeProgressAt(Number.POSITIVE_INFINITY), 0);
});

test('mouse-wheel spell selection wraps in both directions', () => {
  assert.equal(nextSpell('Fireball', -1), 'Chaos');
  assert.equal(nextSpell('Chaos', 1), 'Fireball');
  assert.equal(nextSpell('Frost', 1), 'Gravity');
  assert.equal(nextSpell('Gravity', -1), 'Frost');
});

test('unknown spell names and zero wheel movement are stable', () => {
  assert.equal(nextSpell('unknown', 1), 'Thunderbolt');
  assert.equal(nextSpell('Frost', 0), 'Frost');
  assert.equal(SPELL_ORDER.length, 5);
});
