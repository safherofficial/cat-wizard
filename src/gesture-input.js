const DEFAULT_MIN_DISTANCE = 1.25;
const FINAL_POINT_EPSILON = 0.2;

function isValidPointerSample(sample) {
  return Boolean(sample && Number.isFinite(sample.clientX) && Number.isFinite(sample.clientY));
}

function readPointerSamples(event) {
  if (!isValidPointerSample(event)) return [];

  let coalesced = [];
  if (typeof event.getCoalescedEvents === 'function') {
    try {
      coalesced = event.getCoalescedEvents() || [];
    } catch {
      coalesced = [];
    }
  }

  const samples = coalesced.length ? [...coalesced] : [event];
  const last = samples.at(-1);
  // Some browsers omit the dispatched PointerEvent from the coalesced list.
  if (!last || Math.hypot(last.clientX - event.clientX, last.clientY - event.clientY) > 0.01) {
    samples.push(event);
  }

  return samples.filter(isValidPointerSample);
}

/**
 * Append high-resolution pointer samples to an active gesture.
 * Coalesced hardware samples preserve quick corners; the distance gate filters
 * tiny sensor noise without throwing away deliberate, slow mouse movement.
 */
export function appendGestureEventPoints(path, event, { minDistance = DEFAULT_MIN_DISTANCE, forceFinal = false } = {}) {
  if (!Array.isArray(path) || !event) return 0;

  const threshold = Number.isFinite(minDistance) ? Math.max(0.1, minDistance) : DEFAULT_MIN_DISTANCE;
  const samples = readPointerSamples(event);
  let appended = 0;

  for (let index = 0; index < samples.length; index++) {
    const sample = samples[index];
    const previous = path.at(-1);
    const point = { x: sample.clientX, y: sample.clientY };

    if (!previous) {
      path.push(point);
      appended++;
      continue;
    }

    const gap = Math.hypot(point.x - previous.x, point.y - previous.y);
    const isFinalSample = index === samples.length - 1;
    const requiredGap = forceFinal && isFinalSample ? FINAL_POINT_EPSILON : threshold;

    if (gap >= requiredGap) {
      path.push(point);
      appended++;
    }
  }

  return appended;
}
