const FLAME_RING_PROFILE = Object.freeze([
  [0.00, 0.075, 0.000],
  [0.14, 0.165, 0.000],
  [0.31, 0.145, 0.018],
  [0.50, 0.105, 0.072],
  [0.69, 0.060, 0.105],
  [0.86, 0.018, 0.080],
  [0.96, 0.000, 0.025]
]);

const FLAME_PALETTE = Object.freeze([
  [0.78, 0.055, 0.012],
  [1.00, 0.17, 0.018],
  [1.00, 0.42, 0.025],
  [1.00, 0.68, 0.09],
  [1.00, 0.86, 0.36],
  [1.00, 0.96, 0.72],
  [1.00, 0.99, 0.88]
]);

const FLAME_COUNT = 12;

function buildFlameGeometry(THREE) {
  const segments = 10;
  const positions = [];
  const colors = [];
  const indices = [];

  FLAME_RING_PROFILE.forEach(([height, radius, bend], ringIndex) => {
    for (let segment = 0; segment < segments; segment++) {
      const angle = segment / segments * Math.PI * 2;
      const wobble = 1 + Math.sin(angle * 3 + ringIndex * .7) * .075;
      positions.push(
        Math.cos(angle) * radius * wobble + bend,
        height,
        Math.sin(angle) * radius * wobble
      );
      const color = FLAME_PALETTE[ringIndex];
      colors.push(color[0], color[1], color[2]);
    }
  });

  for (let ring = 0; ring < FLAME_RING_PROFILE.length - 1; ring++) {
    for (let segment = 0; segment < segments; segment++) {
      const next = (segment + 1) % segments;
      const a = ring * segments + segment;
      const b = ring * segments + next;
      const c = (ring + 1) * segments + segment;
      const d = (ring + 1) * segments + next;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeFlameBases(THREE) {
  const entries = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  // Flame tongues radiate around the incandescent core.
  for (let index = 0; index < 8; index++) {
    const y = 1 - (index / 7) * 2;
    const ringRadius = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = goldenAngle * index;
    const direction = new THREE.Vector3(
      Math.cos(angle) * ringRadius,
      y,
      Math.sin(angle) * ringRadius
    ).normalize();
    const position = direction.clone().multiplyScalar(.16);
    const quaternion = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      direction
    );
    const length = .78 + (index % 3) * .12;
    const width = .82 + (index % 2) * .16;
    entries.push({
      position,
      quaternion,
      scale: new THREE.Vector3(width, length, width),
      phase: index * 1.7,
      strength: .075
    });
  }

  // Four longer tongues stream backward, giving the spell a burning tail.
  for (let index = 0; index < 4; index++) {
    const spread = (index - 1.5) * .19;
    const direction = new THREE.Vector3(spread, (index % 2 ? .16 : -.16), -1).normalize();
    entries.push({
      position: new THREE.Vector3(spread * .12, (index % 2 ? .045 : -.045), -.17),
      quaternion: new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        direction
      ),
      scale: new THREE.Vector3(.82, 1.08 + (index % 2) * .18, .82),
      phase: 9 + index * 1.3,
      strength: .11
    });
  }

  return entries;
}

export function createFireballVisual(THREE, glowTexture) {
  const fireball = new THREE.Group();
  fireball.name = 'IncandescentFireball';

  const outerGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture,
    color: '#ff4714',
    transparent: true,
    opacity: .94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  }));
  outerGlow.scale.set(2.15, 2.15, 1);
  fireball.add(outerGlow);

  const flameGeometry = buildFlameGeometry(THREE);
  const flameMaterial = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: .98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  const tongues = new THREE.InstancedMesh(flameGeometry, flameMaterial, FLAME_COUNT);
  tongues.name = 'FireballFlameTongues';
  tongues.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fireball.add(tongues);

  const shell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(.225, 2),
    new THREE.MeshBasicMaterial({
      color: '#ff5a18',
      transparent: true,
      opacity: .72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    })
  );
  shell.name = 'MoltenFireShell';
  fireball.add(shell);

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(.155, 16, 12),
    new THREE.MeshBasicMaterial({ color: '#ff9c27', toneMapped: false })
  );
  core.name = 'MoltenCore';
  fireball.add(core);

  const hotCore = new THREE.Mesh(
    new THREE.SphereGeometry(.085, 12, 10),
    new THREE.MeshBasicMaterial({ color: '#fff3b1', toneMapped: false })
  );
  hotCore.name = 'WhiteHotCenter';
  fireball.add(hotCore);

  const light = new THREE.PointLight('#ff6722', 7.5, 5.2, 2);
  light.position.set(0, 0, 0);
  fireball.add(light);

  fireball.userData.fireballVisual = {
    tongues,
    bases: makeFlameBases(THREE),
    shell,
    core,
    hotCore,
    outerGlow,
    light
  };

  updateFireballVisual(THREE, fireball, 0);
  return fireball;
}

export function updateFireballVisual(THREE, fireball, elapsed) {
  const visual = fireball?.userData?.fireballVisual;
  if (!visual) return;

  const dummy = new THREE.Object3D();
  visual.bases.forEach((base, index) => {
    const flicker = 1 + Math.sin(elapsed * (15 + index % 4) + base.phase) * base.strength;
    const flutter = Math.sin(elapsed * 11 + base.phase) * .035;
    dummy.position.copy(base.position);
    dummy.position.x += flutter;
    dummy.quaternion.copy(base.quaternion);
    dummy.scale.set(
      base.scale.x * flicker,
      base.scale.y * (1 + flutter),
      base.scale.z * flicker
    );
    dummy.updateMatrix();
    visual.tongues.setMatrixAt(index, dummy.matrix);
  });
  visual.tongues.instanceMatrix.needsUpdate = true;

  const pulse = 1 + Math.sin(elapsed * 18) * .055 + Math.sin(elapsed * 31) * .025;
  visual.shell.scale.setScalar(pulse);
  visual.core.scale.setScalar(1 + Math.sin(elapsed * 21 + .4) * .07);
  visual.hotCore.scale.setScalar(1 + Math.sin(elapsed * 25 + 1.2) * .09);
  visual.outerGlow.material.opacity = .78 + (Math.sin(elapsed * 16) + 1) * .08;
  visual.light.intensity = 6.6 + (Math.sin(elapsed * 19) + 1) * .8;
}

export const FIREBALL_VISUAL_SPEC = Object.freeze({
  flameTongues: FLAME_COUNT,
  hasHotCore: true,
  hasIncandescentShell: true,
  hasTrailingFlames: true,
  additiveFlameRendering: true
});
