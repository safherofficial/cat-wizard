const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Estimate how much of a closed Fireball circle has been traced.
 * The current stroke length is compared with the circumference of its live
 * bounding ellipse, so the charge follows the player's actual gesture size.
 */
export function fireballGlyphChargeProgress(points) {
  if (!Array.isArray(points) || points.length < 2) return 0;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let pathLength = 0;
  let previous = null;
  for (const point of points) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
    if (previous) pathLength += Math.hypot(point.x - previous.x, point.y - previous.y);
    previous = point;
  }

  if (!previous || !Number.isFinite(pathLength) || pathLength <= 0) return 0;
  const radiusX = Math.max(12, (maxX - minX) * 0.5);
  const radiusY = Math.max(12, (maxY - minY) * 0.5);
  const perimeter = Math.PI * (
    3 * (radiusX + radiusY) -
    Math.sqrt((3 * radiusX + radiusY) * (radiusX + 3 * radiusY))
  );
  if (!Number.isFinite(perimeter) || perimeter <= 0) return 0;
  return clamp(pathLength / perimeter, 0, 1);
}
