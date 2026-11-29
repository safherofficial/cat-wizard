export const SIEGE_RAGDOLL_PHYSICS = Object.freeze({
  gravity: 19.5,
  bounce: 0.24,
  minimumBounceSpeed: 2.6,
  maximumBounces: 2,
  settlingDuration: 0.42
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function stableHash(value) {
  const text = String(value ?? 'soldier');
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Build a deterministic blast impulse for an individual soldier body. */
export function createSiegeRagdoll(unit, impact, blastRadius, directTarget = null) {
  const position = unit?.group?.position || unit?.position;
  if (!position || !impact || ![position.x, position.y, position.z, impact.x, impact.y, impact.z, blastRadius].every(Number.isFinite) || blastRadius <= 0) {
    throw new TypeError('A soldier position, Fireball impact point and positive blast radius are required.');
  }

  const dx = position.x - impact.x;
  const dz = position.z - impact.z;
  const distance = Math.hypot(dx, dz);
  const positionKey = String(position.x) + ':' + String(position.z);
  const seed = stableHash(unit.id || unit.group?.name || positionKey);
  const random = (offset = 0) => {
    const value = Math.sin((seed + offset * 1013) * 0.000123) * 43758.5453;
    return (value - Math.floor(value)) * 2 - 1;
  };
  const fallbackAngle = (seed / 0xffffffff) * Math.PI * 2;
  const nx = distance > 1e-4 ? dx / distance : Math.cos(fallbackAngle);
  const nz = distance > 1e-4 ? dz / distance : Math.sin(fallbackAngle);
  const falloff = clamp(1 - distance / (blastRadius + 0.24), 0, 1);
  const directBonus = unit === directTarget ? 1 : 0;
  const sideways = random(1) * (1.1 + falloff * 1.1);
  const horizontalSpeed = 4.8 + falloff * 4.7 + directBonus * 2.1;

  return {
    velocity: {
      x: nx * horizontalSpeed - nz * sideways,
      y: 5.8 + falloff * 4.1 + directBonus * 2.4,
      z: nz * horizontalSpeed + nx * sideways
    },
    angularVelocity: {
      x: random(2) * (5.5 + falloff * 4.5),
      y: random(3) * (4.5 + falloff * 3.5),
      z: random(4) * (6 + falloff * 5)
    },
    height: 0.06,
    baseHeight: unit.visual?.userData?.siegePivotHeight ?? 0,
    visualPivotCaptured: Boolean(unit.visual?.position),
    age: 0,
    bounces: 0,
    landed: false,
    settlingAge: 0,
    settled: false,
    fallSide: random(5) < 0 ? -1 : 1
  };
}

/** Advance a launched body while leaving the unit's ground shadow on the terrain. */
export function stepSiegeRagdoll(unit, ragdoll, dt, terrainHeightAt) {
  if (!unit?.group?.position || !ragdoll || typeof terrainHeightAt !== 'function' || !Number.isFinite(dt) || dt <= 0 || ragdoll.settled) {
    return false;
  }

  const position = unit.group.position;
  const body = unit.visual || unit.group;
  const hasSeparateVisual = Boolean(unit.visual?.position);
  if (hasSeparateVisual && !ragdoll.visualPivotCaptured) {
    ragdoll.baseHeight = unit.visual.userData?.siegePivotHeight ?? unit.visual.position.y ?? 0;
    ragdoll.visualPivotCaptured = true;
  }
  const velocity = ragdoll.velocity;
  const spin = ragdoll.angularVelocity;

  ragdoll.age += dt;
  position.x += velocity.x * dt;
  position.z += velocity.z * dt;
  position.y = terrainHeightAt(position.x, position.z);

  if (ragdoll.landed) {
    ragdoll.settlingAge += dt;
    velocity.x *= Math.exp(-dt * 5.5);
    velocity.z *= Math.exp(-dt * 5.5);
    const settle = 1 - Math.exp(-dt * 8);
    body.rotation.x += (0 - body.rotation.x) * settle;
    body.rotation.z += (ragdoll.fallSide * Math.PI * 0.5 - body.rotation.z) * settle;
    if (hasSeparateVisual) body.position.y += (ragdoll.baseHeight + 0.12 - body.position.y) * settle;
    if (ragdoll.settlingAge >= SIEGE_RAGDOLL_PHYSICS.settlingDuration) {
      ragdoll.settled = true;
    }
    return true;
  }

  velocity.y -= SIEGE_RAGDOLL_PHYSICS.gravity * dt;
  ragdoll.height = Math.max(0.06, ragdoll.height + velocity.y * dt);
  if (hasSeparateVisual) body.position.y = ragdoll.baseHeight + ragdoll.height;
  else position.y += ragdoll.height;

  body.rotation.x += spin.x * dt;
  body.rotation.y += spin.y * dt;
  body.rotation.z += spin.z * dt;

  if (ragdoll.height <= 0.06 && velocity.y < 0) {
    const impactSpeed = -velocity.y;
    ragdoll.height = 0.06;
    if (impactSpeed > SIEGE_RAGDOLL_PHYSICS.minimumBounceSpeed && ragdoll.bounces < SIEGE_RAGDOLL_PHYSICS.maximumBounces) {
      velocity.y = impactSpeed * SIEGE_RAGDOLL_PHYSICS.bounce;
      velocity.x *= 0.68;
      velocity.z *= 0.68;
      spin.x *= 0.72;
      spin.y *= 0.72;
      spin.z *= 0.72;
      ragdoll.bounces++;
    } else {
      velocity.y = 0;
      velocity.x *= 0.22;
      velocity.z *= 0.22;
      ragdoll.landed = true;
      if (hasSeparateVisual) body.position.y = ragdoll.baseHeight + 0.12;
      else position.y = terrainHeightAt(position.x, position.z) + 0.12;
    }
  }

  return true;
}
