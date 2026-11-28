import { resamplePath } from './gesture.js';

// A gesture's spatial center is its aim point. Resampling first prevents
// slow hand movement over one segment from biasing the target toward it.
export function gestureAimScreenPoint(points) {
  const sampled = resamplePath(points, 64);
  if (sampled.length !== 64 || sampled.some(point =>
    !Number.isFinite(point.x) || !Number.isFinite(point.y)
  )) return null;

  const center = sampled.reduce(
    (sum, point) => ({ x: sum.x + point.x / sampled.length, y: sum.y + point.y / sampled.length }),
    { x: 0, y: 0 }
  );
  return center;
}
