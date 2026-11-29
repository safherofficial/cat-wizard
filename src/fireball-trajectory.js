export const FIREBALL_TRAJECTORY = Object.freeze({
  // Fast, low-gravity flight reads as a magical bolt rather than a mortar arc.
  speed: 46,
  gravity: 1.8,
  // Preserve the existing non-siege aim range after increasing projectile speed.
  maxAimDistance: 67.32,
  maxDuration: 3.4,
  projectileRadius: 0.22,
  spawnForwardOffset: 0.92,
  spawnHeight: 1.28,
  groundClearance: 0.16,
  defaultElevation: 0.24,
  elevationGain: 0.72,
  minElevation: 0.015,
  maxElevation: 0.66,
  referenceCameraPitch: Math.atan2(6.05, 10.25)
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function launchElevationFromCameraPitch(cameraPitch) {
  const pitch = Number.isFinite(cameraPitch)
    ? cameraPitch
    : FIREBALL_TRAJECTORY.referenceCameraPitch;
  return clamp(
    FIREBALL_TRAJECTORY.defaultElevation +
      (FIREBALL_TRAJECTORY.referenceCameraPitch - pitch) * FIREBALL_TRAJECTORY.elevationGain,
    FIREBALL_TRAJECTORY.minElevation,
    FIREBALL_TRAJECTORY.maxElevation
  );
}

export function createFireballDirection(yaw, elevation) {
  const safeYaw = Number.isFinite(yaw) ? yaw : 0;
  const safeElevation = Number.isFinite(elevation)
    ? clamp(elevation, -Math.PI / 2, Math.PI / 2)
    : FIREBALL_TRAJECTORY.defaultElevation;
  const horizontal = Math.cos(safeElevation);
  return {
    x: Math.sin(safeYaw) * horizontal,
    y: Math.sin(safeElevation),
    z: Math.cos(safeYaw) * horizontal
  };
}

export function ballisticPositionAt(origin, direction, speed, gravity, elapsed) {
  if (
    !origin || !direction ||
    ![origin.x, origin.y, origin.z, direction.x, direction.y, direction.z, speed, gravity, elapsed].every(Number.isFinite)
  ) return null;
  const time = Math.max(0, elapsed);
  return {
    x: origin.x + direction.x * speed * time,
    y: origin.y + direction.y * speed * time - 0.5 * gravity * time * time,
    z: origin.z + direction.z * speed * time
  };
}

// Swept sphere collision checks the whole segment, preventing fast projectiles
// from skipping thin obstacles between two rendered frames.
export function segmentSphereHit(start, end, center, radius) {
  if (
    !start || !end || !center ||
    ![start.x, start.y, start.z, end.x, end.y, end.z, center.x, center.y, center.z, radius].every(Number.isFinite) ||
    radius < 0
  ) return null;

  const dx = end.x - start.x, dy = end.y - start.y, dz = end.z - start.z;
  const mx = start.x - center.x, my = start.y - center.y, mz = start.z - center.z;
  const a = dx * dx + dy * dy + dz * dz;
  const c = mx * mx + my * my + mz * mz - radius * radius;
  if (c <= 0) return { t: 0, point: { x: start.x, y: start.y, z: start.z } };
  if (a <= 1e-12) return null;

  const b = mx * dx + my * dy + mz * dz;
  const discriminant = b * b - a * c;
  if (discriminant < 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / a;
  if (t < 0 || t > 1) return null;
  return {
    t,
    point: {
      x: start.x + dx * t,
      y: start.y + dy * t,
      z: start.z + dz * t
    }
  };
}

export function findNearestSphereHit(start, end, colliders, projectileRadius = 0) {
  if (!Array.isArray(colliders) || !Number.isFinite(projectileRadius) || projectileRadius < 0) return null;
  let nearest = null;
  for (const collider of colliders) {
    if (!collider || !Number.isFinite(collider.radius) || collider.radius < 0) continue;
    const hit = segmentSphereHit(start, end, collider.center || collider, collider.radius + projectileRadius);
    if (hit && (!nearest || hit.t < nearest.t)) nearest = { ...hit, collider };
  }
  return nearest;
}
