import test from 'node:test';
import assert from 'node:assert/strict';
import { appendGestureEventPoints } from '../src/gesture-input.js';

test('keeps coalesced mouse samples so quick corners are not lost', () => {
  const path = [{ x: 10, y: 10 }];
  const event = {
    clientX: 16,
    clientY: 10,
    getCoalescedEvents: () => [
      { clientX: 12, clientY: 10 },
      { clientX: 13, clientY: 12 },
      { clientX: 16, clientY: 10 }
    ]
  };
  assert.equal(appendGestureEventPoints(path, event, { minDistance: 1.25 }), 3);
  assert.deepEqual(path, [
    { x: 10, y: 10 },
    { x: 12, y: 10 },
    { x: 13, y: 12 },
    { x: 16, y: 10 }
  ]);
});

test('filters tiny pointer jitter while retaining slow accumulated movement', () => {
  const path = [{ x: 0, y: 0 }];
  for (const x of [.3, .7, 1.1, 1.6, 2.1]) {
    appendGestureEventPoints(path, { clientX: x, clientY: 0 });
  }
  assert.deepEqual(path, [{ x: 0, y: 0 }, { x: 1.6, y: 0 }]);
});

test('forces the final pointer-up coordinate into the gesture path', () => {
  const path = [{ x: 20, y: 30 }];
  assert.equal(
    appendGestureEventPoints(path, { clientX: 20.4, clientY: 30.1 }, { forceFinal: true }),
    1
  );
  assert.deepEqual(path.at(-1), { x: 20.4, y: 30.1 });
});

test('ignores malformed coalesced samples and safely falls back to the event endpoint', () => {
  const path = [{ x: 5, y: 5 }];
  const event = {
    clientX: 9,
    clientY: 9,
    getCoalescedEvents: () => [
      { clientX: Number.NaN, clientY: 6 },
      null,
      { clientX: 8, clientY: 8 }
    ]
  };
  assert.equal(appendGestureEventPoints(path, event), 2);
  assert.deepEqual(path.slice(1), [{ x: 8, y: 8 }, { x: 9, y: 9 }]);
});

test('returns zero for invalid inputs without changing the existing path', () => {
  const path = [{ x: 3, y: 4 }];
  assert.equal(appendGestureEventPoints(path, null), 0);
  assert.equal(appendGestureEventPoints(null, { clientX: 1, clientY: 1 }), 0);
  assert.deepEqual(path, [{ x: 3, y: 4 }]);
});
