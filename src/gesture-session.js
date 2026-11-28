const CANCELLATION_EVENTS = new Set([
  'pointercancel',
  'lostpointercapture',
  'blur'
]);

export function gestureTerminationForEvent(eventType) {
  if (eventType === 'pointerup') return 'complete';
  if (CANCELLATION_EVENTS.has(eventType)) return 'cancel';
  return null;
}
