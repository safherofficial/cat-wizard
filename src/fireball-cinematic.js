export const FIREBALL_CINEMATIC_SPEC = Object.freeze({
  flightYawDamping: 5.4,
  impactYawDamping: 6.2,
  returnYawDamping: 4.8,
  flightFovBoost: 2.8,
  impactFovBoost: 5.4,
  impactHold: 0.76,
  returnDuration: 0.96,
  letterboxHeight: 0.046,
  launchShake: 0.15,
  impactShake: 0.42
});

const clamp01 = value => Math.max(0, Math.min(1, value));
const smoothstep = value => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};
const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function createFireballCinematicState() {
  return {
    active: false,
    phase: 'idle',
    age: 0,
    phaseAge: 0,
    flightDuration: 0,
    baseYaw: 0,
    basePitch: 0,
    baseFov: 38,
    yaw: 0,
    pitch: 0,
    roll: 0,
    fov: 38,
    targetX: 0,
    targetY: 0,
    targetZ: -1,
    offsetX: 0,
    offsetY: 0,
    offsetZ: 0,
    bars: 0,
    flash: 0,
    vignette: 0,
    shake: 0,
    reducedMotion: false
  };
}

export function beginFireballCinematic(state, origin, direction, flightDuration, camera = {}) {
  if (
    !state || !origin || !direction ||
    ![origin.x, origin.y, origin.z, direction.x, direction.y, direction.z, flightDuration].every(Number.isFinite) ||
    flightDuration <= 0
  ) return false;

  state.active = true;
  state.phase = 'flight';
  state.age = 0;
  state.phaseAge = 0;
  state.flightDuration = flightDuration;
  state.baseYaw = Number.isFinite(camera.yaw) ? camera.yaw : 0;
  state.basePitch = Number.isFinite(camera.pitch) ? camera.pitch : 0;
  state.baseFov = Number.isFinite(camera.fov) ? camera.fov : 38;
  state.yaw = state.baseYaw;
  state.pitch = state.basePitch;
  state.roll = 0;
  state.fov = state.baseFov;
  state.targetX = origin.x + direction.x * 3.5;
  state.targetY = origin.y + direction.y * 3.5;
  state.targetZ = origin.z + direction.z * 3.5;
  state.offsetX = 0;
  state.offsetY = 0;
  state.offsetZ = 0;
  state.bars = 0;
  state.flash = 0.18;
  state.vignette = 0.22;
  state.shake = camera.reducedMotion ? 0 : FIREBALL_CINEMATIC_SPEC.launchShake;
  state.reducedMotion = Boolean(camera.reducedMotion);
  return true;
}

export function updateFireballCinematicTarget(state, x, y, z, directionX = 0, directionY = 0, directionZ = 0) {
  if (!state?.active || ![x, y, z, directionX, directionY, directionZ].every(Number.isFinite)) return false;
  const length = Math.hypot(directionX, directionY, directionZ);
  const lead = length > 1e-5 ? 1.4 / length : 0;
  state.targetX = x + directionX * lead;
  state.targetY = y + directionY * lead;
  state.targetZ = z + directionZ * lead;
  return true;
}

export function beginFireballImpactCinematic(state, point) {
  if (!state?.active || !point || ![point.x, point.y, point.z].every(Number.isFinite)) return false;
  state.phase = 'impact';
  state.phaseAge = 0;
  state.targetX = point.x;
  state.targetY = point.y + 0.78;
  state.targetZ = point.z;
  state.flash = state.reducedMotion ? 0.32 : 0.86;
  state.vignette = 0.52;
  state.shake = state.reducedMotion ? 0 : FIREBALL_CINEMATIC_SPEC.impactShake;
  return true;
}

export function interruptFireballCinematic(state) {
  if (!state?.active) return false;
  state.phase = 'return';
  state.phaseAge = 0;
  state.shake = 0;
  return true;
}

export function advanceFireballCinematic(
  state,
  dt,
  cameraX,
  cameraY,
  cameraZ,
  baseYaw,
  basePitch
) {
  if (
    !state?.active || !Number.isFinite(dt) || dt <= 0 ||
    ![cameraX, cameraY, cameraZ, baseYaw, basePitch].every(Number.isFinite)
  ) return state;

  state.age += dt;
  state.phaseAge += dt;
  const returning = state.phase === 'return';
  const dx = state.targetX - cameraX;
  const dy = state.targetY - cameraY;
  const dz = state.targetZ - cameraZ;
  const horizontal = Math.max(1e-4, Math.hypot(dx, dz));
  const trackedYaw = Math.atan2(-dx, -dz);
  const trackedPitch = Math.atan2(dy, horizontal);
  const targetYaw = returning ? baseYaw : trackedYaw;
  const targetPitch = returning ? basePitch : trackedPitch;

  const damping = returning
    ? FIREBALL_CINEMATIC_SPEC.returnYawDamping
    : state.phase === 'impact'
      ? FIREBALL_CINEMATIC_SPEC.impactYawDamping
      : FIREBALL_CINEMATIC_SPEC.flightYawDamping;
  const blend = 1 - Math.exp(-damping * dt);
  state.yaw += angleDelta(state.yaw, targetYaw) * blend;
  state.pitch += (targetPitch - state.pitch) * blend;

  if (state.phase === 'flight') {
    const opening = smoothstep(state.phaseAge / 0.2);
    const settle = 1 - smoothstep((state.phaseAge - 0.72) / 0.7) * 0.38;
    state.bars = FIREBALL_CINEMATIC_SPEC.letterboxHeight * opening;
    state.fov = state.baseFov + FIREBALL_CINEMATIC_SPEC.flightFovBoost * opening * settle;
    state.flash = 0.18 * Math.exp(-state.phaseAge * 16);
    state.vignette = 0.2 + opening * 0.08;
    state.shake = state.reducedMotion ? 0 :
      FIREBALL_CINEMATIC_SPEC.launchShake * Math.exp(-state.phaseAge * 11);
    if (state.phaseAge >= state.flightDuration + 0.95) {
      state.phase = 'return';
      state.phaseAge = 0;
    }
  } else if (state.phase === 'impact') {
    const impactDecay = Math.exp(-state.phaseAge * 5.4);
    state.bars = FIREBALL_CINEMATIC_SPEC.letterboxHeight *
      (1 - 0.16 * smoothstep(state.phaseAge / FIREBALL_CINEMATIC_SPEC.impactHold));
    state.fov = state.baseFov + FIREBALL_CINEMATIC_SPEC.impactFovBoost * impactDecay;
    state.flash = (state.reducedMotion ? 0.32 : 0.86) * Math.exp(-state.phaseAge * 16.5);
    state.vignette = 0.52 * Math.exp(-state.phaseAge * 2.8);
    state.shake = state.reducedMotion ? 0 :
      FIREBALL_CINEMATIC_SPEC.impactShake * Math.exp(-state.phaseAge * 9.2);
    if (state.phaseAge >= FIREBALL_CINEMATIC_SPEC.impactHold) {
      state.phase = 'return';
      state.phaseAge = 0;
    }
  } else if (state.phase === 'return') {
    const progress = smoothstep(state.phaseAge / FIREBALL_CINEMATIC_SPEC.returnDuration);
    state.bars = FIREBALL_CINEMATIC_SPEC.letterboxHeight * (1 - progress);
    state.fov += (state.baseFov - state.fov) * (1 - Math.exp(-dt * 5.6));
    state.flash *= Math.exp(-dt * 18);
    state.vignette *= Math.exp(-dt * 4.2);
    state.shake = 0;
    if (state.phaseAge >= FIREBALL_CINEMATIC_SPEC.returnDuration) {
      state.active = false;
      state.phase = 'idle';
      state.yaw = baseYaw;
      state.pitch = basePitch;
      state.roll = 0;
      state.fov = state.baseFov;
      state.offsetX = 0;
      state.offsetY = 0;
      state.offsetZ = 0;
      state.bars = 0;
      state.flash = 0;
      state.vignette = 0;
      state.shake = 0;
      return state;
    }
  }

  const shake = state.shake;
  state.roll = Math.sin(state.age * 33.5) * shake * 0.052;
  state.offsetX = Math.sin(state.age * 43.0) * shake * 0.022;
  state.offsetY = Math.sin(state.age * 56.0 + 0.8) * shake * 0.016;
  state.offsetZ = Math.cos(state.age * 38.0) * shake * 0.008;
  return state;
}

export function createFireballCinematicOverlay(frame) {
  if (!frame?.appendChild) return null;
  const overlay = document.createElement('div');
  overlay.className = 'fireball-cinematic-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  for (const className of [
    'fireball-cinematic-vignette',
    'fireball-cinematic-flash',
    'fireball-cinematic-bar fireball-cinematic-bar--top',
    'fireball-cinematic-bar fireball-cinematic-bar--bottom'
  ]) {
    const layer = document.createElement('div');
    layer.className = className;
    overlay.appendChild(layer);
  }
  frame.appendChild(overlay);
  return overlay;
}

export function renderFireballCinematicOverlay(overlay, state) {
  if (!overlay || !state) return;
  const visible = state.active || state.bars > 0.001 || state.flash > 0.005 || state.vignette > 0.005;
  overlay.classList.toggle('is-active', visible);
  overlay.style.setProperty('--fireball-bars', (state.bars * 100).toFixed(2) + '%');
  overlay.style.setProperty('--fireball-flash', String(clamp01(state.flash)));
  overlay.style.setProperty('--fireball-vignette', String(clamp01(state.vignette)));
}
