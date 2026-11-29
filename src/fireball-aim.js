const finitePoint = point => point && Number.isFinite(point.x) && Number.isFinite(point.y);

function cleanStroke(points) {
  if (!Array.isArray(points)) return [];
  const clean = [];
  for (const point of points) {
    if (!finitePoint(point)) continue;
    const previous = clean.at(-1);
    if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) > 0.05) {
      clean.push({ x: point.x, y: point.y });
    }
  }
  return clean;
}

// Resample by distance travelled before finding the centre. This prevents
// faster sections of the hand-drawn circle from biasing its aim point.
export function glyphScreenCenter(points, sampleCount = 72) {
  const clean = cleanStroke(points);
  if (clean.length < 3 || !Number.isInteger(sampleCount) || sampleCount < 8) return null;

  const cumulative = new Array(clean.length).fill(0);
  for (let index = 1; index < clean.length; index++) {
    const previous = clean[index - 1], current = clean[index];
    cumulative[index] = cumulative[index - 1] + Math.hypot(
      current.x - previous.x, current.y - previous.y
    );
  }
  const openLength = cumulative.at(-1);
  if (!Number.isFinite(openLength) || openLength < 12) return null;
  const first = clean[0], last = clean.at(-1);
  const closingLength = Math.hypot(first.x - last.x, first.y - last.y);
  const isClosed = closingLength <= Math.max(14, openLength * 0.13);
  // Wait until the circle is nearly closed before revealing an aim point.
  // Partial arcs have a drifting centroid and would make the preview misleading.
  if (!isClosed) return null;
  const totalLength = openLength + closingLength;

  let segment = 1, sumX = 0, sumY = 0;
  for (let index = 0; index < sampleCount; index++) {
    const distance = totalLength * index / sampleCount;
    let x, y;
    if (isClosed && distance > openLength) {
      const t = closingLength <= 1e-8 ? 0 : (distance - openLength) / closingLength;
      x = last.x + (first.x - last.x) * t;
      y = last.y + (first.y - last.y) * t;
    } else {
      while (segment < cumulative.length - 1 && cumulative[segment] < distance) segment++;
      const startDistance = cumulative[segment - 1];
      const segmentLength = cumulative[segment] - startDistance;
      const t = segmentLength <= 1e-8 ? 0 : (distance - startDistance) / segmentLength;
      const a = clean[segment - 1], b = clean[segment];
      x = a.x + (b.x - a.x) * t;
      y = a.y + (b.y - a.y) * t;
    }
    sumX += x;
    sumY += y;
  }
  return { x: sumX / sampleCount, y: sumY / sampleCount };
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

  // Minimum airtime keeps close-range casts readable instead of teleporting.
  const minimumFlightTime = Math.min(0.24, maxFlightTime);
  const flightTime = Math.min(Math.max(distance / referenceSpeed, minimumFlightTime), maxFlightTime);
  const vx = dx / flightTime;
  const vy = dy / flightTime + 0.5 * gravity * flightTime;
  const vz = dz / flightTime;
  const speed = Math.hypot(vx, vy, vz);
  if (!Number.isFinite(speed) || speed < 1e-4) return null;

  return {
    direction: { x: vx / speed, y: vy / speed, z: vz / speed },
    speed,
    flightTime
  };
}
