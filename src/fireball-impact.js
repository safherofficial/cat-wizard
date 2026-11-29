export const FIREBALL_IMPACT_VISUAL_SPEC = Object.freeze({
  flashDuration: 0.42,
  groundGlowDuration: 1.05,
  flashOpacity: 0.98,
  groundGlowOpacity: 0.68,
  flashScaleFactor: 1.35,
  groundGlowScaleFactor: 2.15
});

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
  flash.renderOrder = 15;

  // A ground-hugging radial bloom gives the blast a visible footprint from
  // the elevated siege camera. It reuses the shared glow texture and adds
  // only one lightweight draw call per impact.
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
    }
  ];
}

export function updateFireballImpactVisual(effect, rawProgress) {
  if (!effect?.object?.material) return;

  const progress = Number.isFinite(rawProgress)
    ? Math.max(0, Math.min(1, rawProgress))
    : 0;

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
  }
}
