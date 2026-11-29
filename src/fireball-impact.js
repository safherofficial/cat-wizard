export const FIREBALL_IMPACT_VISUAL_SPEC = Object.freeze({
  flashDuration: 0.42,
  groundGlowDuration: 1.05,
  plumeDuration: 0.78,
  lightDuration: 0.46,
  flashOpacity: 0.98,
  groundGlowOpacity: 0.68,
  plumeOpacity: 0.72,
  flashScaleFactor: 1.35,
  groundGlowScaleFactor: 2.15,
  plumeScaleFactor: 1.18
});

export function createFireballLaunchVisuals(THREE, glowTexture, origin, direction) {
  if (
    !THREE?.Sprite || !THREE?.TorusGeometry || !glowTexture || !origin || !direction ||
    ![origin.x, origin.y, origin.z, direction.x, direction.y, direction.z].every(Number.isFinite)
  ) return [];

  const flash = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture,
    color: '#fff3cb',
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  }));
  flash.name = 'FireballMuzzleFlash';
  flash.position.copy(origin);
  flash.scale.setScalar(0.12);
  flash.renderOrder = 16;

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.19, 0.022, 7, 36),
    new THREE.MeshBasicMaterial({
      color: '#ffb45c',
      transparent: true,
      opacity: 0.84,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    })
  );
  ring.name = 'FireballMuzzlePressureRing';
  ring.position.copy(origin);
  ring.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(direction.x, direction.y, direction.z).normalize()
  );
  ring.scale.setScalar(0.22);
  ring.renderOrder = 15;

  return [
    { kind: 'launch-flash', object: flash, age: 0, duration: 0.2, scale: 1.05 },
    { kind: 'launch-ring', object: ring, age: 0, duration: 0.28, scale: 2.45 }
  ];
}

export function updateFireballLaunchVisual(effect, rawProgress) {
  if (!effect?.object?.material) return;
  const progress = Number.isFinite(rawProgress)
    ? Math.max(0, Math.min(1, rawProgress))
    : 0;
  const expansion = 1 - Math.pow(1 - progress, 2.1);
  const attack = Math.min(1, progress / 0.035);

  if (effect.kind === 'launch-flash') {
    const size = 0.12 + expansion * effect.scale;
    effect.object.scale.set(size, size, 1);
    effect.object.material.opacity = 0.96 * attack * (1 - progress) ** 1.8;
  } else if (effect.kind === 'launch-ring') {
    effect.object.scale.setScalar(0.22 + expansion * effect.scale);
    effect.object.material.opacity = 0.84 * attack * (1 - progress) ** 1.55;
  }
}

export function createFireballImpactVisuals(THREE, glowTexture, point, groundHeight, blastRadius) {
  if (
    !THREE?.Sprite || !THREE?.PlaneGeometry ||
    !glowTexture || !point ||
    ![point.x, point.y, point.z, groundHeight, blastRadius].every(Number.isFinite) ||
    blastRadius <= 0
  ) {
    return [];
  }

  const flash = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture,
    color: '#fff0cc',
    transparent: true,
    opacity: FIREBALL_IMPACT_VISUAL_SPEC.flashOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  }));
  flash.name = 'FireballImpactFlash';
  flash.position.set(point.x, point.y + 0.48, point.z);
  flash.scale.setScalar(0.22);
  flash.renderOrder = 17;

  const groundGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: glowTexture,
      color: '#ff642b',
      transparent: true,
      opacity: FIREBALL_IMPACT_VISUAL_SPEC.groundGlowOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide
    })
  );
  groundGlow.name = 'FireballImpactGroundGlow';
  groundGlow.rotation.x = -Math.PI / 2;
  groundGlow.position.set(point.x, groundHeight + 0.035, point.z);
  groundGlow.scale.set(0.32, 0.32, 1);
  groundGlow.renderOrder = 14;

  const plume = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture,
    color: '#ff9a42',
    transparent: true,
    opacity: FIREBALL_IMPACT_VISUAL_SPEC.plumeOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  }));
  plume.name = 'FireballImpactFlamePlume';
  plume.position.set(point.x, groundHeight + 0.72, point.z);
  plume.scale.set(0.38, 0.72, 1);
  plume.renderOrder = 16;

  const impactLight = new THREE.PointLight('#ff8a36', 34, Math.max(12, blastRadius * 5.2), 2);
  impactLight.name = 'FireballImpactLight';
  impactLight.position.set(point.x, groundHeight + 1.1, point.z);

  const radius = Math.max(0.1, blastRadius);
  return [
    {
      kind: 'impact-flash',
      object: flash,
      age: 0,
      duration: FIREBALL_IMPACT_VISUAL_SPEC.flashDuration,
      scale: radius * FIREBALL_IMPACT_VISUAL_SPEC.flashScaleFactor
    },
    {
      kind: 'impact-ground-glow',
      object: groundGlow,
      age: 0,
      duration: FIREBALL_IMPACT_VISUAL_SPEC.groundGlowDuration,
      scale: radius * FIREBALL_IMPACT_VISUAL_SPEC.groundGlowScaleFactor
    },
    {
      kind: 'impact-plume',
      object: plume,
      age: 0,
      duration: FIREBALL_IMPACT_VISUAL_SPEC.plumeDuration,
      scale: radius * FIREBALL_IMPACT_VISUAL_SPEC.plumeScaleFactor,
      baseY: plume.position.y
    },
    {
      kind: 'impact-light',
      object: impactLight,
      age: 0,
      duration: FIREBALL_IMPACT_VISUAL_SPEC.lightDuration,
      intensity: impactLight.intensity
    }
  ];
}

export function updateFireballImpactVisual(effect, rawProgress) {
  if (!effect?.object) return;
  const progress = Number.isFinite(rawProgress)
    ? Math.max(0, Math.min(1, rawProgress))
    : 0;

  if (effect.kind === 'impact-light') {
    effect.object.intensity = effect.intensity * (1 - progress) ** 1.7;
    return;
  }
  if (!effect.object.material) return;

  if (effect.kind === 'impact-flash') {
    const expansion = 1 - Math.pow(1 - progress, 2.4);
    const attack = Math.min(1, progress / 0.035);
    effect.object.scale.setScalar(0.22 + expansion * effect.scale);
    effect.object.material.opacity =
      FIREBALL_IMPACT_VISUAL_SPEC.flashOpacity * attack * (1 - progress) ** 2.1;
  } else if (effect.kind === 'impact-ground-glow') {
    const expansion = 1 - Math.pow(1 - progress, 1.85);
    const attack = Math.min(1, progress / 0.07);
    const size = 0.32 + expansion * effect.scale;
    effect.object.scale.set(size, size, 1);
    effect.object.material.opacity =
      FIREBALL_IMPACT_VISUAL_SPEC.groundGlowOpacity * attack * (1 - progress) ** 1.35;
  } else if (effect.kind === 'impact-plume') {
    const attack = Math.min(1, progress / 0.06);
    const expansion = 1 - Math.pow(1 - progress, 2.0);
    const size = 0.38 + expansion * effect.scale * 0.74;
    effect.object.position.y = effect.baseY + progress * 0.46;
    effect.object.scale.set(size * 0.82, size * 1.85, 1);
    effect.object.material.opacity =
      FIREBALL_IMPACT_VISUAL_SPEC.plumeOpacity * attack * (1 - progress) ** 1.65;
  }
}
