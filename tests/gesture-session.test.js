import test from 'node:test';
import assert from 'node:assert/strict';
import { gestureTerminationForEvent } from '../src/gesture-session.js';

test('only a normal pointer release completes a spell gesture', () => {
  assert.equal(gestureTerminationForEvent('pointerup'), 'complete');
});

test('pointer cancellation and lost capture abort a spell gesture', () => {
  assert.equal(gestureTerminationForEvent('pointercancel'), 'cancel');
  assert.equal(gestureTerminationForEvent('lostpointercapture'), 'cancel');
});

test('window focus loss aborts a spell gesture', () => {
  assert.equal(gestureTerminationForEvent('blur'), 'cancel');
});

test('unrelated pointer events do not terminate a spell gesture', () => {
  for (const eventType of ['pointerdown', 'pointermove', 'click', 'keydown', '']) {
    assert.equal(gestureTerminationForEvent(eventType), null, eventType);
  }
});

test('termination mapping is deterministic and safe to call repeatedly', () => {
  for (let i = 0; i < 3; i++) {
    assert.equal(gestureTerminationForEvent('pointerup'), 'complete');
    assert.equal(gestureTerminationForEvent('pointercancel'), 'cancel');
    assert.equal(gestureTerminationForEvent('lostpointercapture'), 'cancel');
    assert.equal(gestureTerminationForEvent('blur'), 'cancel');
  }
});
