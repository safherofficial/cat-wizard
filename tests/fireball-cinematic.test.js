import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFireballCinematicState,
  beginFireballCinematic,
  updateFireballCinematicTarget,
  beginFireballImpactCinematic,
  interruptFireballCinematic,
  advanceFireballCinematic,
  FIREBALL_CINEMATIC_SPEC
} from '../src/fireball-cinematic.js';

test('cinematic launch tracks the real projectile and smoothly widens the camera', () => {
  const state = createFireballCinematicState();
  assert.equal(beginFireballCinematic(
    state,
    { x: 0, y: 1.5, z: 0 },
    { x: 0.2, y: 0.3, z: -0.93 },
    0.8,
    { yaw: 0.2, pitch: -0.08, fov: 38 }
  ), true);

  assert.equal(state.active, true);
  assert.equal(state.phase, 'flight');
  assert.equal(updateFireballCinematicTarget(state, 4, 5, -12, 0.1, 0.2, -0.9), true);

  for (let frame = 0; frame < 24; frame++) {
    advanceFireballCinematic(state, 1 / 60, 0, 1.62, 0, 0.2, -0.08);
  }

  assert.equal(state.active, true);
  assert.equal(state.phase, 'flight');
  assert.ok(state.yaw < 0.2, 'camera yaw turns toward the projectile without snapping');
  assert.ok(state.pitch > -0.08, 'camera pitches upward to keep the travelling fireball in view');
  assert.ok(state.fov > 38 && state.fov <= 38 + FIREBALL_CINEMATIC_SPEC.flightFovBoost);
  assert.ok(state.bars > 0);
  assert.ok(state.bars <= FIREBALL_CINEMATIC_SPEC.letterboxHeight);
  assert.ok([state.yaw, state.pitch, state.roll, state.fov, state.offsetX, state.offsetY].every(Number.isFinite));
});

test('impact cuts to the detonation, flashes, shakes, then returns to the player view', () => {
  const state = createFireballCinematicState();
  beginFireballCinematic(
    state,
    { x: 0, y: 1.5, z: 0 },
    { x: 0, y: 0.25, z: -1 },
    0.65,
    { yaw: 0, pitch: -0.08, fov: 38 }
  );
  updateFireballCinematicTarget(state, 0, 4, -18, 0, 0, -1);

  for (let frame = 0; frame < 32; frame++) {
    advanceFireballCinematic(state, 1 / 60, 0, 1.62, 0, 0, -0.08);
  }
  assert.equal(beginFireballImpactCinematic(state, { x: 0, y: 1.1, z: -18 }), true);

  advanceFireballCinematic(state, 1 / 60, 0, 1.62, 0, 0, -0.08);
  assert.equal(state.phase, 'impact');
  assert.ok(state.flash > 0.5, 'detonation produces a short screen-space flash');
  assert.ok(state.shake > 0, 'detonation adds a bounded camera impulse');
  assert.ok(state.fov > 38 + FIREBALL_CINEMATIC_SPEC.flightFovBoost);
  assert.ok(state.bars > 0);

  for (let frame = 0; frame < 120 && state.active; frame++) {
    advanceFireballCinematic(state, 1 / 60, 0, 1.62, 0, 0, -0.08);
  }
  assert.equal(state.active, false);
  assert.equal(state.phase, 'idle');
  assert.ok(Math.abs(state.yaw) < 1e-8);
  assert.ok(Math.abs(state.pitch + 0.08) < 1e-8);
  assert.equal(state.fov, 38);
  assert.equal(state.bars, 0);
  assert.equal(state.flash, 0);
  assert.equal(state.shake, 0);
});

test('manual camera control can interrupt the cinematic and restore the latest user view', () => {
  const state = createFireballCinematicState();
  beginFireballCinematic(
    state,
    { x: 0, y: 1, z: 0 },
    { x: 0.6, y: 0.2, z: -0.7 },
    1,
    { yaw: 0, pitch: -0.08, fov: 38 }
  );
  assert.equal(interruptFireballCinematic(state), true);
  for (let frame = 0; frame < 100 && state.active; frame++) {
    advanceFireballCinematic(state, 1 / 60, 0, 1.62, 0, 0.35, -0.2);
  }
  assert.equal(state.active, false);
  assert.ok(Math.abs(state.yaw - 0.35) < 1e-8);
  assert.ok(Math.abs(state.pitch + 0.2) < 1e-8);
});

test('cinematic state rejects invalid launches and does not create non-finite transforms', () => {
  const state = createFireballCinematicState();
  assert.equal(beginFireballCinematic(state, null, { x: 0, y: 0, z: 1 }, 1), false);
  assert.equal(beginFireballCinematic(state, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 0), false);
  assert.equal(updateFireballCinematicTarget(state, NaN, 0, 0), false);
  assert.doesNotThrow(() => advanceFireballCinematic(state, -1, 0, 0, 0, 0, 0));
});
