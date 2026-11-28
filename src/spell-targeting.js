// Find the center of the drawn path using segment-length weighting.
// This keeps the aim point stable when pointer event spacing varies.
export function gestureAimScreenPoint(points) {
  if (!Array.isArray(points) || points.length === 0) return null;
  if (points.some(point =>
    !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)
  )) return null;
  if (points.length === 1) return { x: points[0].x, y: points[0].y };

  let totalLength = 0;
  let weightedX = 0;
  let weightedY = 0;

  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1];
    const end = points[index];
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length <= 1e-9) continue;

    weightedX += (start.x + end.x) * .5 * length;
    weightedY += (start.y + end.y) * .5 * length;
    totalLength += length;
  }

  if (totalLength <= 1e-9) {
    return { x: points[0].x, y: points[0].y };
  }

  return {
    x: weightedX / totalLength,
    y: weightedY / totalLength
  };
}
