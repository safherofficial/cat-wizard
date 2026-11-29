const finitePoint = point => point && Number.isFinite(point.x) && Number.isFinite(point.y);

export function glyphScreenCenter(points) {
  if (!Array.isArray(points) || points.length < 3) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const point of points) {
    if (!finitePoint(point)) continue;
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  if (![minX, minY, maxX, maxY].every(Number.isFinite) || maxX - minX < 1 || maxY - minY < 1) return null;
  return { x: (minX + maxX) * .5, y: (minY + maxY) * .5 };
}

export function normalizedDeviceCoordinates(point, viewport) {
  if (!finitePoint(point) || !viewport ||
      ![viewport.left, viewport.top, viewport.width, viewport.height].every(Number.isFinite) ||
      viewport.width <= 0 || viewport.height <= 0) return null;
  return {
    x: ((point.x - viewport.left) / viewport.width) * 2 - 1,
    y: 1 - ((point.y - viewport.top) / viewport.height) * 2
  };
}

export function directionToTarget(origin, target) {
  if (!origin || !target ||
      ![origin.x, origin.y, origin.z, target.x, target.y, target.z].every(Number.isFinite)) return null;
  const x = target.x - origin.x;
  const y = target.y - origin.y;
  const z = target.z - origin.z;
  const length = Math.hypot(x, y, z);
  if (!Number.isFinite(length) || length < 1e-6) return null;
  return { x: x / length, y: y / length, z: z / length };
}
export function ballisticLaunchToTarget(origin, target, referenceSpeed, gravity, maxFlightTime = 3.4) {
  if (!origin || !target ||
      ![origin.x, origin.y, origin.z, target.x, target.y, target.z,
        referenceSpeed, gravity, maxFlightTime].every(Number.isFinite) ||
      referenceSpeed <= 0 || gravity < 0 || maxFlightTime <= 0) return null;

  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  const distance = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(distance) || distance < 1e-4) return null;

  const flightTime = Math.min(distance / referenceSpeed, maxFlightTime);
  const vx = dx / flightTime;
  const vy = dy / flightTime + .5 * gravity * flightTime;
  const vz = dz / flightTime;
  const speed = Math.hypot(vx, vy, vz);
  if (!Number.isFinite(speed) || speed < 1e-4) return null;

  return {
    direction: { x: vx / speed, y: vy / speed, z: vz / speed },
    speed,
    flightTime
  };
}
