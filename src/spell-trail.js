const finitePoint = point => point &&
  Number.isFinite(point.x) &&
  Number.isFinite(point.y) &&
  Number.isFinite(point.z);

const distanceSquared = (a, b) => {
  const x = b.x - a.x;
  const y = b.y - a.y;
  const z = b.z - a.z;
  return x * x + y * y + z * z;
};

function catmullRom(a, b, c, d, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return .5 * (
    2 * b +
    (-a + c) * t +
    (2 * a - 5 * b + 4 * c - d) * t2 +
    (-a + 3 * b - 3 * c + d) * t3
  );
}

// Smooth only the visual centerline. Recognition continues to use the exact
// pointer samples, so this cannot make a rejected glyph become a valid spell.
export function smoothSpellPath(input, subdivisions = 3) {
  if (!Array.isArray(input) || input.length === 0) return [];

  const points = [];
  for (const point of input) {
    if (!finitePoint(point)) continue;
    const next = { x: point.x, y: point.y, z: point.z };
    if (!points.length || distanceSquared(points.at(-1), next) > 1e-10) {
      points.push(next);
    }
  }
  if (points.length <= 2) return points;

  const steps = Number.isFinite(subdivisions)
    ? Math.max(1, Math.min(8, Math.floor(subdivisions)))
    : 3;
  const smooth = [];

  for (let index = 0; index < points.length - 1; index++) {
    const p1 = points[index];
    const p2 = points[index + 1];
    const p0 = index > 0
      ? points[index - 1]
      : { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y, z: 2 * p1.z - p2.z };
    const p3 = index + 2 < points.length
      ? points[index + 2]
      : { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y, z: 2 * p2.z - p1.z };

    for (let step = 0; step < steps; step++) {
      const t = step / steps;
      smooth.push({
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
        // Keep terrain height monotonic between projected samples. Curving Y
        // can lift the ribbon above ridges or push it through the ground.
        y: p1.y + (p2.y - p1.y) * t,
        z: catmullRom(p0.z, p1.z, p2.z, p3.z, t)
      });
    }
  }

  smooth.push({ ...points.at(-1) });
  return smooth;
}

// Write a ground-following ribbon (two vertices per centerline point). The
// width is measured in world units and the index buffer is supplied by caller.
export function writeSpellRibbonVertices(points, target, halfWidth, heightOffset = 0) {
  if (!Array.isArray(points) || points.length === 0 ||
      !target || target.length < points.length * 6 ||
      !Number.isFinite(halfWidth) || halfWidth <= 0 ||
      !Number.isFinite(heightOffset) ||
      points.some(point => !finitePoint(point))) return 0;

  for (let index = 0; index < points.length; index++) {
    const point = points[index];
    const previous = points[Math.max(0, index - 1)];
    const next = points[Math.min(points.length - 1, index + 1)];
    const dx = next.x - previous.x;
    const dz = next.z - previous.z;
    const length = Math.hypot(dx, dz);
    const sideX = length > 1e-7 ? -dz / length * halfWidth : halfWidth;
    const sideZ = length > 1e-7 ? dx / length * halfWidth : 0;
    const offset = index * 6;

    target[offset] = point.x + sideX;
    target[offset + 1] = point.y + heightOffset;
    target[offset + 2] = point.z + sideZ;
    target[offset + 3] = point.x - sideX;
    target[offset + 4] = point.y + heightOffset;
    target[offset + 5] = point.z - sideZ;
  }

  return points.length * 2;
}
