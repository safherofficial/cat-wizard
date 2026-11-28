export const FIREBALL_BURN = Object.freeze({
  blastRadius: 2.1,
  explosionDamage: 1.25,
  explosionImpulse: 11,
  ignitionRadius: 2.7,
  duration: 3.3,
  tickInterval: .6,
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

export function createFireBurnState(chainDepth = 0) {
  return {
    remaining: FIREBALL_BURN.duration,
    tick: FIREBALL_BURN.tickInterval,
    spread: FIREBALL_BURN.spreadDelay,
    chainDepth,
    hasSpread: false
  };
}

// Advance one bounded simulation step and report the events the game should
// apply. The caller owns damage, visual effects and object lifecycle.
export function advanceFireBurnState(burn, dt) {
  if (!burn || !Number.isFinite(dt) || dt < 0) {
    return { shouldTick: false, shouldSpread: false, expired: false };
  }

  burn.remaining -= dt;
  burn.tick -= dt;
  let shouldTick = false;
  let shouldSpread = false;

  if (burn.tick <= 0 && burn.remaining > 0) {
    burn.tick += FIREBALL_BURN.tickInterval;
    shouldTick = true;
  }

  const expired = burn.remaining <= 1e-8;
  if (expired) burn.remaining = 0;

  if (!expired && canSpreadFire(burn.chainDepth, burn.hasSpread)) {
    burn.spread -= dt;
    if (burn.spread <= 0) {
      burn.hasSpread = true;
      shouldSpread = true;
    }
  }

  return {
    shouldTick: shouldTick && !expired,
    shouldSpread,
    expired
  };
}
