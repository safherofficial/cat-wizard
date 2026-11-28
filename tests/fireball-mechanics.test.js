import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIREBALL_BURN,
  advanceFireBurnState,
  canSpreadFire,
  createFireBurnState,
  findFireSpreadTarget,
  isFireballCombustible
} from '../src/fireball-mechanics.js';

const makeProp = (type, x, z, extra = {}) => ({
  type,
  group: { position: { x, z } },
  destroyed: false,
  burning: null,
  ...extra
});

test('only wooden crates and barrels can catch Fireball burn', () => {
  assert.equal(isFireballCombustible('crate'), true);
  assert.equal(isFireballCombustible('barrel'), true);
  assert.equal(isFireballCombustible('vase'), false);
  assert.equal(isFireballCombustible('stone'), false);
  assert.equal(isFireballCombustible('unknown'), false);
});

test('Fireball keeps a direct blast and a longer ignition reach', () => {
  assert.equal(FIREBALL_BURN.blastRadius, 2.1);
  assert.equal(FIREBALL_BURN.ignitionRadius, 2.7);
  assert.ok(FIREBALL_BURN.ignitionRadius > FIREBALL_BURN.blastRadius);
  assert.ok(FIREBALL_BURN.duration >= 3);
});

test('fire spread selects the nearest unburned combustible prop in range', () => {
  const source = makeProp('crate', 0, 0);
  const farther = makeProp('barrel', 2.2, 0);
  const nearest = makeProp('crate', 1.1, 0);
  const result = findFireSpreadTarget(source, [source, farther, nearest]);
  assert.equal(result, nearest);
});

test('fire spread ignores the source, destroyed objects, already burning props and nonflammables', () => {
  const source = makeProp('crate', 0, 0);
  const burning = makeProp('barrel', .3, 0, { burning: { remaining: 1 } });
  const destroyed = makeProp('barrel', .2, 0, { destroyed: true });
  const vase = makeProp('vase', .1, 0);
  const stone = makeProp('stone', .15, 0);
  assert.equal(
    findFireSpreadTarget(source, [source, burning, destroyed, vase, stone]),
    null
  );
});

test('fire spread never selects an object outside its radius', () => {
  const source = makeProp('crate', 0, 0);
  const outside = makeProp('barrel', FIREBALL_BURN.spreadRadius + .01, 0);
  assert.equal(findFireSpreadTarget(source, [source, outside]), null);
});

test('fire spread safely rejects malformed source and collection input', () => {
  assert.equal(findFireSpreadTarget(null, []), null);
  assert.equal(findFireSpreadTarget(makeProp('crate', NaN, 0), []), null);
  assert.equal(findFireSpreadTarget(makeProp('crate', 0, 0), null), null);
  assert.equal(findFireSpreadTarget(makeProp('crate', 0, 0), [], -1), null);
});

test('a burning prop gets at most one spread attempt and chains are depth-limited', () => {
  assert.equal(canSpreadFire(0, false), true);
  assert.equal(canSpreadFire(1, false), true);
  assert.equal(canSpreadFire(2, false), false);
  assert.equal(canSpreadFire(0, true), false);
  assert.equal(canSpreadFire(-1, false), false);
  assert.equal(canSpreadFire(1.5, false), false);
});

test('burn damage ticks on a fixed interval and expires after its lifetime', () => {
  const burn = createFireBurnState(0);
  let ticks = 0;
  let expired = false;

  for (let frame = 0; frame < 66; frame++) {
    const result = advanceFireBurnState(burn, .05);
    if (result.shouldTick) ticks++;
    expired = result.expired;
  }

  assert.equal(ticks, 5);
  assert.equal(expired, true);
});

test('each burning prop gets one delayed spread opportunity', () => {
  const burn = createFireBurnState(0);
  let spreadEvents = 0;

  for (let frame = 0; frame < 20; frame++) {
    const result = advanceFireBurnState(burn, .05);
    if (result.shouldSpread) spreadEvents++;
  }

  assert.equal(spreadEvents, 1);
  assert.equal(burn.hasSpread, true);
  assert.equal(advanceFireBurnState(burn, .05).shouldSpread, false);
});

test('the final burn state at chain depth two cannot spread', () => {
  const burn = createFireBurnState(2);
  let spreadEvents = 0;

  for (let frame = 0; frame < 30; frame++) {
    if (advanceFireBurnState(burn, .05).shouldSpread) spreadEvents++;
  }

  assert.equal(spreadEvents, 0);
});

test('invalid elapsed time cannot advance or trigger fire events', () => {
  const burn = createFireBurnState(0);
  const initialRemaining = burn.remaining;
  const result = advanceFireBurnState(burn, Number.NaN);
  assert.equal(result.shouldTick, false);
  assert.equal(result.shouldSpread, false);
  assert.equal(result.expired, false);
  assert.equal(burn.remaining, initialRemaining);
});

test('an expired burn cannot start a late chain spread', () => {
  const burn = createFireBurnState(0);
  const result = advanceFireBurnState(burn, FIREBALL_BURN.duration + .1);
  assert.equal(result.expired, true);
  assert.equal(result.shouldSpread, false);
  assert.equal(result.shouldTick, false);
});
