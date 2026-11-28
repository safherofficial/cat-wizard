export const FIREBALL_BURN = Object.freeze({
  blastRadius: 2.1,
  explosionDamage: 1.25,
  explosionImpulse: 11,
  ignitionRadius: 2.7,
  duration: 3.25,
  tickInterval: .65,
  tickDamage: .38,
  spreadDelay: .7,
  spreadRadius: 2.8,
  maxSpreadDepth: 2
});

export function isFireballCombustible(type) {
  return type === 'crate' || type === 'barrel';
}

export function canSpreadFire(chainDepth, hasSpread) {
  return !hasSpread &&
    Number.isInteger(chainDepth) &&
    chainDepth >= 0 &&
    chainDepth < FIREBALL_BURN.maxSpreadDepth;
}

// Find the nearest eligible object without allocating temporary vectors.
// Array order breaks exact-distance ties deterministically.
export function findFireSpreadTarget(source, props, radius = FIREBALL_BURN.spreadRadius) {
  const sourceX = source?.group?.position?.x;
  const sourceZ = source?.group?.position?.z;
  if (!Number.isFinite(sourceX) || !Number.isFinite(sourceZ) ||
      !Array.isArray(props) || !Number.isFinite(radius) || radius < 0) {
    return null;
  }

  const radiusSquared = radius * radius;
  let nearest = null;
  let nearestDistanceSquared = radiusSquared;

  for (const candidate of props) {
    if (
      !candidate ||
      candidate === source ||
      candidate.destroyed ||
      candidate.burning ||
      !isFireballCombustible(candidate.type)
    ) continue;

    const x = candidate.group?.position?.x;
    const z = candidate.group?.position?.z;
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;

    const dx = x - sourceX;
    const dz = z - sourceZ;
    const distanceSquared = dx * dx + dz * dz;
    if (distanceSquared <= nearestDistanceSquared) {
      if (nearest === null || distanceSquared < nearestDistanceSquared) {
        nearest = candidate;
        nearestDistanceSquared = distanceSquared;
      }
    }
  }

  return nearest;
}
