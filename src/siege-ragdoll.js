import { Euler, Quaternion } from 'three';

export const SIEGE_RAGDOLL_PHYSICS = Object.freeze({
  gravity: 17.5,
  // Minimum vertical impulse gives every unit inside the blast a clear 4m+ arc.
  launchLiftBase: 12.2,
  launchLiftByExposure: 3.2,
  launchLiftDirectBonus: 1.8,
  // The shockwave also pushes outward, so victims travel on a diagonal arc.
  launchRadialBase: 3.2,
  launchRadialByExposure: 3.8,
  launchRadialDirectBonus: 1.1,
  airSpinDrag: 0.34,
  groundFriction: 2.65,
  groundSpinDrag: 2.25,
  bounce: 0.035,
  minimumBounceSpeed: 5.2,
  maximumBounces: 1,
  settleSpinThreshold: 0.42,
  settleDelay: 0.55,
  maximumGroundTumble: 2.1,
  settleDuration: 0.62,
  bodyRestDuration: 3.4,
  fadeDuration: 0.95
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const JOINT_EULER = new Euler(0, 0, 0, 'XYZ');
const JOINT_DELTA = new Quaternion();
const DEFAULT_HALF_EXTENTS = Object.freeze({ x: 0.34, y: 0.92, z: 0.28 });

function stableHash(value) {
  const text = String(value ?? 'soldier');
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getHalfExtents(unit) {
  const supplied = unit.visual?.userData?.siegeHalfExtents;
  if (supplied && [supplied.x, supplied.y, supplied.z].every(value => Number.isFinite(value) && value > 0)) {
    return { x: supplied.x, y: supplied.y, z: supplied.z };
  }
  return { ...DEFAULT_HALF_EXTENTS };
}

/** Lowest point of the rotated soldier bounds relative to its centre pivot. */
export function soldierSupportHeight(rotation = {}, halfExtents = DEFAULT_HALF_EXTENTS) {
  const x = Number.isFinite(rotation.x) ? rotation.x : 0;
  const y = Number.isFinite(rotation.y) ? rotation.y : 0;
  const z = Number.isFinite(rotation.z) ? rotation.z : 0;
  const a = Math.cos(x), b = Math.sin(x);
  const c = Math.cos(y), d = Math.sin(y);
  const e = Math.cos(z), f = Math.sin(z);
  // Y row of Three.js' XYZ Euler rotation matrix.
  const axisX = a * f + b * e * d;
  const axisY = a * e - b * f * d;
  const axisZ = -b * c;
  return Math.abs(axisX) * halfExtents.x +
    Math.abs(axisY) * halfExtents.y +
    Math.abs(axisZ) * halfExtents.z;
}

function angleDelta(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function integrateRotation(body, spin, dt) {
  body.rotation.x += spin.x * dt;
  body.rotation.y += spin.y * dt;
  body.rotation.z += spin.z * dt;
}

function bodyFor(unit) {
  return unit.visual || unit.group;
}


const SKELETAL_JOINT_PROFILES = Object.freeze({
  pelvis: { limits: [0.22, 0.14, 0.2], velocity: [0.9, 0.45, 0.75], stiffness: 8.5, damping: 5.8, target: [0.025, 0, 0] },
  spine: { limits: [0.34, 0.18, 0.28], velocity: [1.45, 0.7, 1.2], stiffness: 5.7, damping: 3.9, target: [0.025, 0, 0] },
  chest: { limits: [0.32, 0.18, 0.28], velocity: [1.7, 0.75, 1.35], stiffness: 5.2, damping: 3.7, target: [0.035, 0, 0] },
  neck: { limits: [0.38, 0.28, 0.32], velocity: [1.5, 0.95, 1.25], stiffness: 7.5, damping: 4.8, target: [0.035, 0, 0] },
  head: { limits: [0.48, 0.32, 0.46], velocity: [1.9, 1.15, 1.7], stiffness: 8.5, damping: 5.0, target: [0.045, 0, 0] },
  clavicle: { limits: [0.62, 0.42, 0.68], velocity: [2.4, 1.3, 2.5], stiffness: 3.8, damping: 2.8, target: [0.06, 0, 0] },
  upper_arm: { limits: [1.18, 0.64, 1.08], velocity: [4.1, 1.9, 3.8], stiffness: 3.0, damping: 2.35, target: [0.08, 0, 0.03] },
  forearm: { limits: [1.42, 0.38, 0.58], velocity: [3.6, 1.0, 1.85], stiffness: 3.8, damping: 2.8, target: [0.34, 0, 0] },
  hand: { limits: [0.96, 0.52, 0.82], velocity: [3.2, 1.35, 2.5], stiffness: 4.4, damping: 3.1, target: [0.12, 0, 0] },
  thigh: { limits: [1.08, 0.48, 0.86], velocity: [3.5, 1.25, 2.8], stiffness: 3.0, damping: 2.3, target: [0.10, 0, 0] },
  shin: { limits: [1.34, 0.3, 0.54], velocity: [3.35, 0.9, 1.75], stiffness: 3.7, damping: 2.75, target: [0.30, 0, 0] },
  foot: { limits: [0.72, 0.4, 0.58], velocity: [2.2, 0.9, 1.5], stiffness: 4.8, damping: 3.3, target: [0.08, 0, 0] }
});

function jointProfile(name) {
  const prefix = name.split('.')[0];
  return SKELETAL_JOINT_PROFILES[prefix] || null;
}

function createSkeletalJointStates(unit, random, impulseScale) {
  const bones = unit.visual?.userData?.siegeBones;
  if (!bones) return [];
  const states = [];
  let index = 0;
  for (const [name, bone] of Object.entries(bones)) {
    const profile = jointProfile(name);
    if (!profile || !bone?.quaternion?.clone) continue;
    const side = name.endsWith('.L') ? -1 : name.endsWith('.R') ? 1 : 0;
    const angle = profile.limits.map((limit, axis) => random(20 + index * 7 + axis) * limit * 0.08);
    const angularVelocity = profile.velocity.map((strength, axis) =>
      random(21 + index * 7 + axis) * strength * impulseScale
    );
    const target = profile.target.map((value, axis) =>
      axis === 2 ? value * side : value
    );
    states.push({
      name,
      bone,
      restQuaternion: bone.quaternion.clone(),
      angle,
      angularVelocity,
      target,
      limits: profile.limits,
      stiffness: profile.stiffness,
      damping: profile.damping,
      impactKick: profile.velocity.map((strength, axis) =>
        random(22 + index * 7 + axis) * Math.min(0.095, strength * 0.018)
      )
    });
    index++;
  }
  return states;
}

function kickSkeletalJoints(ragdoll, impactSpeed) {
  for (const joint of ragdoll.jointStates || []) {
    for (let axis = 0; axis < 3; axis++) {
      joint.angularVelocity[axis] += joint.impactKick[axis] * impactSpeed;
    }
  }
}

function stepSkeletalJoints(ragdoll, dt) {
  if (!ragdoll.jointStates?.length || ragdoll.phase === 'fading' || ragdoll.phase === 'removed') return;
  const phase = ragdoll.phase;
  const dampingScale = phase === 'airborne' ? 0.78
    : phase === 'grounded' ? 1.28
      : phase === 'settling' ? 2.0 : 3.2;
  const stiffnessScale = phase === 'airborne' ? 0.82
    : phase === 'grounded' ? 1.0
      : phase === 'settling' ? 1.22 : 1.4;
  const step = Math.min(dt, 0.05);
  for (const joint of ragdoll.jointStates) {
    for (let axis = 0; axis < 3; axis++) {
      const error = joint.target[axis] - joint.angle[axis];
      const acceleration = error * joint.stiffness * stiffnessScale -
        joint.angularVelocity[axis] * joint.damping * dampingScale;
      joint.angularVelocity[axis] += acceleration * step;
      joint.angle[axis] += joint.angularVelocity[axis] * step;
      const limit = joint.limits[axis];
      if (joint.angle[axis] > limit) {
        joint.angle[axis] = limit;
        joint.angularVelocity[axis] = Math.min(0, joint.angularVelocity[axis]) * 0.16;
      } else if (joint.angle[axis] < -limit) {
        joint.angle[axis] = -limit;
        joint.angularVelocity[axis] = Math.max(0, joint.angularVelocity[axis]) * 0.16;
      }
    }
    JOINT_EULER.set(joint.angle[0], joint.angle[1], joint.angle[2], 'XYZ');
    JOINT_DELTA.setFromEuler(JOINT_EULER);
    joint.bone.quaternion.copy(joint.restQuaternion).multiply(JOINT_DELTA);
  }
}

function setBodyGroundClearance(unit, ragdoll, terrainHeightAt) {
  const groundY = terrainHeightAt(unit.group.position.x, unit.group.position.z);
  unit.group.position.y = groundY;
  const body = bodyFor(unit);
  if (unit.visual?.position) {
    const support = soldierSupportHeight(body.rotation, ragdoll.halfExtents);
    unit.visual.position.y = support + ragdoll.height;
  } else {
    // Fallback troops are built around a feet-level root, not a centre pivot.
    unit.group.position.y = groundY + ragdoll.height;
  }
}

function transitionToSettling(unit, ragdoll) {
  const rotation = bodyFor(unit).rotation;
  ragdoll.phase = 'settling';
  ragdoll.settleAge = 0;
  // Preserve the actual impact pose: do not snap every casualty onto an
  // identical side-lying mannequin pose. Let residual motion damp naturally.
  ragdoll.restPose = {
    x: rotation.x + ragdoll.restTilt,
    y: rotation.y + ragdoll.restYaw,
    z: rotation.z + ragdoll.restRoll
  };
  ragdoll.velocity.x *= 0.42;
  ragdoll.velocity.z *= 0.42;
  ragdoll.angularVelocity.x *= 0.24;
  ragdoll.angularVelocity.y *= 0.24;
  ragdoll.angularVelocity.z *= 0.24;
}

/** Build a deterministic, inert mannequin impulse from one Fireball blast. */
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
  // The blast now gives every exposed casualty a clear vertical launch;
  // the radial falloff makes centre hits soar far above edge-of-blast troops.
  const sideways = random(1) * (0.35 + falloff * 1.15);
  const horizontalSpeed = SIEGE_RAGDOLL_PHYSICS.launchRadialBase +
    falloff * SIEGE_RAGDOLL_PHYSICS.launchRadialByExposure +
    directBonus * SIEGE_RAGDOLL_PHYSICS.launchRadialDirectBonus;
  const body = bodyFor(unit);
  const halfExtents = getHalfExtents(unit);
  const support = unit.visual ? soldierSupportHeight(body.rotation, halfExtents) : 0;
  const initialClearance = unit.visual?.position && Number.isFinite(unit.visual.position.y)
    ? Math.max(0, unit.visual.position.y - support)
    : 0.015;
  const skeletalImpulse = clamp(0.62 + falloff * 0.55 + directBonus * 0.32, 0.6, 1.55);
  const jointStates = createSkeletalJointStates(unit, random, skeletalImpulse);

  return {
    velocity: {
      x: nx * horizontalSpeed - nz * sideways,
      y: SIEGE_RAGDOLL_PHYSICS.launchLiftBase +
        falloff * SIEGE_RAGDOLL_PHYSICS.launchLiftByExposure +
        directBonus * SIEGE_RAGDOLL_PHYSICS.launchLiftDirectBonus,
      z: nz * horizontalSpeed + nx * sideways
    },
    angularVelocity: {
      x: Math.sign(random(2) || 1) * (0.55 + Math.abs(random(2)) * (1.05 + falloff * 1.1)),
      y: random(3) * (0.35 + falloff * 0.85),
      z: Math.sign(random(4) || 1) * (0.65 + Math.abs(random(4)) * (1.15 + falloff * 1.25))
    },
    halfExtents,
    height: initialClearance,
    phase: 'airborne',
    age: 0,
    bounces: 0,
    groundTime: 0,
    settleAge: 0,
    fadeAge: 0,
    opacity: 1,
    removed: false,
    fallSide: random(5) < 0 ? -1 : 1,
    restTilt: random(6) * 0.09,
    restYaw: random(7) * 0.08,
    restRoll: random(8) * 0.08,
    restPose: null,
    jointStates
  };
}

/** Advance the articulated casualty through flight, impact, settling and delayed fade-out. */
export function stepSiegeRagdoll(unit, ragdoll, dt, terrainHeightAt) {
  if (!unit?.group?.position || !ragdoll || typeof terrainHeightAt !== 'function' || !Number.isFinite(dt) || dt <= 0 || ragdoll.removed) {
    return false;
  }

  const position = unit.group.position;
  const body = bodyFor(unit);
  const velocity = ragdoll.velocity;
  const spin = ragdoll.angularVelocity;
  ragdoll.age += dt;

  if (ragdoll.phase === 'airborne') {
    position.x += velocity.x * dt;
    position.z += velocity.z * dt;
    integrateRotation(body, spin, dt);
    const airDrag = Math.exp(-SIEGE_RAGDOLL_PHYSICS.airSpinDrag * dt);
    spin.x *= airDrag;
    spin.y *= airDrag;
    spin.z *= airDrag;
    velocity.y -= SIEGE_RAGDOLL_PHYSICS.gravity * dt;
    ragdoll.height += velocity.y * dt;

    if (ragdoll.height <= 0 && velocity.y < 0) {
      const impactSpeed = -velocity.y;
      ragdoll.height = 0;
      kickSkeletalJoints(ragdoll, impactSpeed);
      if (impactSpeed > SIEGE_RAGDOLL_PHYSICS.minimumBounceSpeed &&
          ragdoll.bounces < SIEGE_RAGDOLL_PHYSICS.maximumBounces) {
        velocity.y = impactSpeed * SIEGE_RAGDOLL_PHYSICS.bounce;
        velocity.x *= 0.72;
        velocity.z *= 0.72;
        spin.x *= 0.72;
        spin.y *= 0.72;
        spin.z *= 0.72;
        ragdoll.bounces++;
      } else {
        velocity.y = 0;
        ragdoll.phase = 'grounded';
        ragdoll.groundTime = 0;
        velocity.x *= 0.82;
        velocity.z *= 0.82;
        spin.x *= 0.78;
        spin.y *= 0.78;
        spin.z *= 0.78;
      }
    }
  } else if (ragdoll.phase === 'grounded') {
    position.x += velocity.x * dt;
    position.z += velocity.z * dt;
    integrateRotation(body, spin, dt);
    const friction = Math.exp(-SIEGE_RAGDOLL_PHYSICS.groundFriction * dt);
    const spinDrag = Math.exp(-SIEGE_RAGDOLL_PHYSICS.groundSpinDrag * dt);
    velocity.x *= friction;
    velocity.z *= friction;
    spin.x *= spinDrag;
    spin.y *= spinDrag;
    spin.z *= spinDrag;
    ragdoll.groundTime += dt;
    const spinSpeed = Math.hypot(spin.x, spin.y, spin.z);
    if (ragdoll.groundTime >= SIEGE_RAGDOLL_PHYSICS.settleDelay &&
        (spinSpeed <= SIEGE_RAGDOLL_PHYSICS.settleSpinThreshold ||
         ragdoll.groundTime >= SIEGE_RAGDOLL_PHYSICS.maximumGroundTumble)) {
      transitionToSettling(unit, ragdoll);
    }
  } else if (ragdoll.phase === 'settling') {
    ragdoll.settleAge += dt;
    const alpha = 1 - Math.exp(-dt * 3.4);
    body.rotation.x += angleDelta(body.rotation.x, ragdoll.restPose.x) * alpha;
    body.rotation.y += angleDelta(body.rotation.y, ragdoll.restPose.y) * alpha;
    body.rotation.z += angleDelta(body.rotation.z, ragdoll.restPose.z) * alpha;
    if (ragdoll.settleAge >= SIEGE_RAGDOLL_PHYSICS.settleDuration) {
      body.rotation.x = ragdoll.restPose.x;
      body.rotation.y = ragdoll.restPose.y;
      body.rotation.z = ragdoll.restPose.z;
      ragdoll.phase = 'resting';
      ragdoll.groundTime = 0;
    }
  } else if (ragdoll.phase === 'resting') {
    ragdoll.groundTime += dt;
    if (ragdoll.groundTime >= SIEGE_RAGDOLL_PHYSICS.bodyRestDuration) {
      ragdoll.phase = 'fading';
      ragdoll.fadeAge = 0;
    }
  } else if (ragdoll.phase === 'fading') {
    ragdoll.fadeAge += dt;
    ragdoll.opacity = 1 - clamp(ragdoll.fadeAge / SIEGE_RAGDOLL_PHYSICS.fadeDuration, 0, 1);
    if (ragdoll.fadeAge >= SIEGE_RAGDOLL_PHYSICS.fadeDuration) {
      ragdoll.opacity = 0;
      ragdoll.phase = 'removed';
      ragdoll.removed = true;
    }
  }

  if (ragdoll.phase !== 'removed') {
    stepSkeletalJoints(ragdoll, dt);
    setBodyGroundClearance(unit, ragdoll, terrainHeightAt);
  }
  return { phase: ragdoll.phase, opacity: ragdoll.opacity, remove: ragdoll.removed };
}
