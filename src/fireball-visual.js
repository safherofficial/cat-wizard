
const FIREBALL_VOLUME_VERTEX = `
// Three.js ShaderMaterial provides position, modelViewMatrix and projectionMatrix.
uniform vec3 uCameraLocal;
out vec3 vLocalPosition;
flat out vec3 vCameraLocal;

void main() {
  vLocalPosition = position;
  vCameraLocal = uCameraLocal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FIREBALL_VOLUME_FRAGMENT = `
precision highp float;
precision highp int;

uniform float uTime;
uniform float uIntensity;
in vec3 vLocalPosition;
flat in vec3 vCameraLocal;
out vec4 outColor;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float valueNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i);
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float x00 = mix(n000, n100, f.x);
  float x10 = mix(n010, n110, f.x);
  float x01 = mix(n001, n101, f.x);
  float x11 = mix(n011, n111, f.x);
  return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
}

void main() {
  vec3 rayOrigin = vCameraLocal;
  vec3 rayDirection = normalize(vLocalPosition - rayOrigin);
  vec3 safeDirection = vec3(
    abs(rayDirection.x) < 0.0001 ? (rayDirection.x < 0.0 ? -0.0001 : 0.0001) : rayDirection.x,
    abs(rayDirection.y) < 0.0001 ? (rayDirection.y < 0.0 ? -0.0001 : 0.0001) : rayDirection.y,
    abs(rayDirection.z) < 0.0001 ? (rayDirection.z < 0.0 ? -0.0001 : 0.0001) : rayDirection.z
  );

  vec3 boxMin = vec3(-0.5);
  vec3 boxMax = vec3(0.5);
  vec3 t0 = (boxMin - rayOrigin) / safeDirection;
  vec3 t1 = (boxMax - rayOrigin) / safeDirection;
  vec3 tMin = min(t0, t1);
  vec3 tMax = max(t0, t1);
  float rayStart = max(max(tMin.x, tMin.y), max(tMin.z, 0.0));
  float rayEnd = min(min(tMax.x, tMax.y), tMax.z);
  rayEnd = min(rayEnd, length(vLocalPosition - rayOrigin) + 0.002);

  if (rayEnd <= rayStart) discard;

  const int STEPS = 18;
  float rayLength = rayEnd - rayStart;
  float accumulatedAlpha = 0.0;
  vec3 accumulatedColor = vec3(0.0);

  for (int stepIndex = 0; stepIndex < STEPS; stepIndex++) {
    float distanceAlongRay = rayStart + (float(stepIndex) + 0.5) * rayLength / float(STEPS);
    vec3 p = rayOrigin + rayDirection * distanceAlongRay;

    // The front is a dense incandescent body; the back tapers into a turbulent flame tail.
    float tail = clamp((0.24 - p.z) / 0.76, 0.0, 1.0);
    float radius = 0.035 + 0.33 * sqrt(max(1.0 - tail * 0.94, 0.035));
    float broadNoise = valueNoise(p * vec3(8.0, 8.0, 5.0) - vec3(0.0, uTime * 0.55, uTime * 1.8));
    float fineNoise = valueNoise(p * vec3(17.0, 17.0, 11.0) - vec3(0.0, uTime * 1.15, uTime * 3.1));
    float edgeNoise = (broadNoise - 0.5) * 0.09 + (fineNoise - 0.5) * 0.025;

    float radialDistance = length(p.xy);
    float boundary = radius + edgeNoise - radialDistance;
    float frontFade = 1.0 - smoothstep(0.30, 0.50, p.z);
    float tailFade = smoothstep(-0.50, -0.40, p.z);
    float density = smoothstep(-0.075, 0.07, boundary) * frontFade * tailFade;
    density *= 0.72 + 0.28 * broadNoise;

    float radialRatio = radialDistance / max(radius, 0.001);
    float hotCore = 1.0 - smoothstep(0.15, 0.92, radialRatio);
    float flicker = 0.88 + 0.12 * sin(uTime * 24.0 + p.z * 31.0 + broadNoise * 5.0);
    vec3 orange = vec3(1.0, 0.12, 0.008);
    vec3 gold = vec3(1.0, 0.53, 0.06);
    vec3 whiteHot = vec3(1.0, 0.96, 0.72);
    vec3 flameColor = mix(orange, gold, smoothstep(0.25, 0.95, broadNoise));
    flameColor = mix(flameColor, whiteHot, hotCore * 0.86);

    float sampleAlpha = clamp(density * 0.18 * flicker * uIntensity, 0.0, 0.34);
    accumulatedColor += (1.0 - accumulatedAlpha) * flameColor * sampleAlpha * 2.35;
    accumulatedAlpha += (1.0 - accumulatedAlpha) * sampleAlpha;
  }

  if (accumulatedAlpha < 0.008) discard;
  outColor = vec4(accumulatedColor, accumulatedAlpha);
}
`;

function createVolumetricFlame(THREE) {
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1 },
      uCameraLocal: { value: new THREE.Vector3(0, 0, -3) }
    },
    vertexShader: FIREBALL_VOLUME_VERTEX,
    fragmentShader: FIREBALL_VOLUME_FRAGMENT,
    side: THREE.BackSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    toneMapped: false
  });
  const volume = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  volume.name = 'FireballRaymarchedFlame';
  volume.scale.set(0.74, 0.74, 1.55);
  volume.position.z = -0.035;
  volume.renderOrder = 10;
  volume.frustumCulled = false;
  return volume;
}

const FLAME_RING_PROFILE = Object.freeze([
  [0.00, 0.042, 0.000],
  [0.11, 0.125, 0.000],
  [0.27, 0.168, 0.014],
  [0.43, 0.145, 0.038],
  [0.61, 0.105, 0.078],
  [0.78, 0.061, 0.112],
  [0.92, 0.019, 0.098],
  [1.00, 0.001, 0.052]
]);

const FLAME_PALETTE = Object.freeze([
  [0.48, 0.018, 0.004],
  [0.88, 0.055, 0.006],
  [1.00, 0.19, 0.012],
  [1.00, 0.39, 0.025],
  [1.00, 0.62, 0.055],
  [1.00, 0.79, 0.16],
  [1.00, 0.91, 0.48],
  [1.00, 0.98, 0.82]
]);

const SHELL_FLAME_COUNT = 14;
const TRAILING_FLAME_COUNT = 6;
const INNER_FLAME_COUNT = 8;
const FLAME_COUNT = SHELL_FLAME_COUNT + TRAILING_FLAME_COUNT + INNER_FLAME_COUNT;
const SPARK_COUNT = 12;

function buildFlameGeometry(THREE) {
  const segments = 12;
  const positions = [];
  const colors = [];
  const indices = [];

  FLAME_RING_PROFILE.forEach(([height, radius, bend], ringIndex) => {
    for (let segment = 0; segment < segments; segment++) {
      const angle = (segment / segments) * Math.PI * 2 + ringIndex * 0.115;
      const wobble = 1 + Math.sin(angle * 3 + ringIndex * 0.83) * 0.095;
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

function makeRadialBases(THREE, count, {
  radius = 0.16,
  width = 0.8,
  length = 1,
  layer = 'outer'
} = {}) {
  const entries = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let index = 0; index < count; index++) {
    const y = 1 - ((index + 0.5) / count) * 2;
    const ringRadius = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = goldenAngle * index;
    const direction = new THREE.Vector3(
      Math.cos(angle) * ringRadius,
      y,
      Math.sin(angle) * ringRadius
    ).normalize();
    const position = direction.clone().multiplyScalar(radius);
    const quaternion = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      direction
    );

    entries.push({
      position,
      quaternion,
      scale: new THREE.Vector3(
        width * (0.88 + (index % 4) * 0.055),
        length * (0.88 + (index % 3) * 0.12),
        width * (0.84 + (index % 3) * 0.065)
      ),
      phase: index * 1.713,
      strength: layer === 'inner' ? 0.09 : 0.12,
      layer
    });
  }

  return entries;
}

function makeTrailingBases(THREE) {
  const entries = [];

  for (let index = 0; index < TRAILING_FLAME_COUNT; index++) {
    const spread = (index - (TRAILING_FLAME_COUNT - 1) / 2) * 0.115;
    const direction = new THREE.Vector3(
      spread,
      (index % 2 ? 0.17 : -0.17) + Math.sin(index * 1.4) * 0.07,
      -1
    ).normalize();

    entries.push({
      position: new THREE.Vector3(spread * 0.14, (index % 2 ? 0.055 : -0.055), -0.17),
      quaternion: new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        direction
      ),
      scale: new THREE.Vector3(0.76 + (index % 3) * 0.1, 1.08 + (index % 2) * 0.2, 0.76),
      phase: 10 + index * 1.37,
      strength: 0.15,
      layer: 'trail'
    });
  }

  return entries;
}

function makeSparkBases(THREE) {
  return Array.from({ length: SPARK_COUNT }, (_, index) => {
    const angle = index * 2.399963229728653;
    const height = 1 - ((index + 0.5) / SPARK_COUNT) * 2;
    const radial = Math.sqrt(Math.max(0, 1 - height * height));
    return {
      angle,
      height,
      radius: 0.31 + (index % 3) * 0.035,
      phase: index * 1.91,
      speed: 1.1 + (index % 4) * 0.23,
      size: 0.65 + (index % 3) * 0.28,
      x: Math.cos(angle) * radial,
      z: Math.sin(angle) * radial
    };
  });
}

export function createFireballVisual(THREE, glowTexture) {
  const fireball = new THREE.Group();
  fireball.name = 'IncandescentFireball';

  // Compact raymarched volume: the GLSL implementation is purpose-built for
  // this renderer and stays independent from Ultra Elements' larger FX engine.
  const flameVolume = createVolumetricFlame(THREE);
  fireball.add(flameVolume);

  const outerGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture,
    color: '#ff4714',
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  }));
  outerGlow.name = 'FireballOuterGlow';
  outerGlow.scale.set(2.55, 2.55, 1);
  fireball.add(outerGlow);

  const innerGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture,
    color: '#ffb13c',
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  }));
  innerGlow.name = 'FireballInnerGlow';
  innerGlow.scale.set(1.05, 1.05, 1);
  fireball.add(innerGlow);

  const flameGeometry = buildFlameGeometry(THREE);
  const flameMaterial = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  const tongues = new THREE.InstancedMesh(flameGeometry, flameMaterial, FLAME_COUNT);
  tongues.name = 'FireballFlameTongues';
  tongues.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const flameBases = [
    ...makeRadialBases(THREE, SHELL_FLAME_COUNT, {
      radius: 0.155,
      width: 0.76,
      length: 1.02,
      layer: 'outer'
    }),
    ...makeTrailingBases(THREE),
    ...makeRadialBases(THREE, INNER_FLAME_COUNT, {
      radius: 0.085,
      width: 0.55,
      length: 0.68,
      layer: 'inner'
    })
  ];

  flameBases.forEach((base, index) => {
    const tint = base.layer === 'inner'
      ? new THREE.Color('#ffd37a')
      : base.layer === 'trail'
        ? new THREE.Color('#ff852b')
        : new THREE.Color('#ff9b37');
    tongues.setColorAt(index, tint);
  });
  if (tongues.instanceColor) tongues.instanceColor.needsUpdate = true;
  fireball.add(tongues);

  const sparks = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.034, 0),
    new THREE.MeshBasicMaterial({
      color: '#ffd36e',
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    }),
    SPARK_COUNT
  );
  sparks.name = 'FireballEmbers';
  sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fireball.add(sparks);

  const shell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.205, 2),
    new THREE.MeshBasicMaterial({
      color: '#a82b0b',
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    })
  );
  shell.name = 'MoltenFireShell';
  fireball.add(shell);

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 20, 16),
    new THREE.MeshBasicMaterial({ color: '#ff9c27', toneMapped: false })
  );
  core.name = 'MoltenCore';
  fireball.add(core);

  const hotCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.078, 16, 12),
    new THREE.MeshBasicMaterial({ color: '#fff3b1', toneMapped: false })
  );
  hotCore.name = 'WhiteHotCenter';
  fireball.add(hotCore);

  const light = new THREE.PointLight('#ff6722', 8.2, 6.2, 2);
  light.position.set(0, 0, 0);
  fireball.add(light);

  fireball.userData.fireballVisual = {
    tongues,
    flameBases,
    sparks,
    sparkBases: makeSparkBases(THREE),
    shell,
    core,
    hotCore,
    outerGlow,
    innerGlow,
    light,
    flameVolume,
    inverseWorld: new THREE.Matrix4(),
    cameraWorld: new THREE.Vector3(),
    cameraLocal: new THREE.Vector3(),
    dummy: new THREE.Object3D()
  };

  updateFireballVisual(THREE, fireball, 0);
  return fireball;
}

export function updateFireballVisual(THREE, fireball, elapsed, camera = null) {
  const visual = fireball?.userData?.fireballVisual;
  if (!visual) return;

  const { dummy } = visual;
  const volumeUniforms = visual.flameVolume.material.uniforms;
  volumeUniforms.uTime.value = elapsed;
  volumeUniforms.uIntensity.value = 0.94 + Math.sin(elapsed * 17.0) * 0.06;
  if (camera?.isCamera) {
    visual.flameVolume.updateWorldMatrix(true, false);
    camera.getWorldPosition(visual.cameraWorld);
    visual.inverseWorld.copy(visual.flameVolume.matrixWorld).invert();
    visual.cameraLocal.copy(visual.cameraWorld).applyMatrix4(visual.inverseWorld);
    volumeUniforms.uCameraLocal.value.copy(visual.cameraLocal);
  }

  visual.flameBases.forEach((base, index) => {
    const flicker = 1 + Math.sin(elapsed * (15 + index % 5) + base.phase) * base.strength;
    const flutter = Math.sin(elapsed * 12.5 + base.phase) * (base.layer === 'inner' ? 0.022 : 0.038);
    const swirl = elapsed * (base.layer === 'inner' ? -0.72 : 0.58) + base.phase * 0.025;
    const cos = Math.cos(swirl);
    const sin = Math.sin(swirl);

    dummy.position.set(
      base.position.x * cos - base.position.z * sin + flutter,
      base.position.y + Math.sin(elapsed * 10 + base.phase) * 0.025,
      base.position.x * sin + base.position.z * cos
    );
    dummy.quaternion.copy(base.quaternion);
    dummy.rotateY(Math.sin(elapsed * 8 + base.phase) * 0.2);
    dummy.scale.set(
      base.scale.x * flicker,
      base.scale.y * (1 + flutter * 1.5),
      base.scale.z * (1 + Math.cos(elapsed * 13 + base.phase) * 0.08)
    );
    dummy.updateMatrix();
    visual.tongues.setMatrixAt(index, dummy.matrix);
  });
  visual.tongues.instanceMatrix.needsUpdate = true;

  visual.sparkBases.forEach((base, index) => {
    const angle = base.angle + elapsed * base.speed;
    const drift = Math.sin(elapsed * 9 + base.phase) * 0.035;
    dummy.position.set(
      Math.cos(angle) * base.radius + drift,
      base.height * base.radius + Math.sin(elapsed * 7 + base.phase) * 0.035,
      Math.sin(angle) * base.radius
    );
    dummy.rotation.set(
      elapsed * (2.1 + index * 0.07),
      angle,
      elapsed * (1.7 + index * 0.05)
    );
    const sparkle = base.size * (0.68 + (Math.sin(elapsed * 19 + base.phase) + 1) * 0.32);
    dummy.scale.setScalar(sparkle);
    dummy.updateMatrix();
    visual.sparks.setMatrixAt(index, dummy.matrix);
  });
  visual.sparks.instanceMatrix.needsUpdate = true;

  const pulse = 1 + Math.sin(elapsed * 18) * 0.055 + Math.sin(elapsed * 31) * 0.025;
  visual.shell.scale.setScalar(pulse);
  visual.shell.rotation.set(elapsed * 0.7, elapsed * 1.1, elapsed * 0.45);
  visual.core.scale.setScalar(1 + Math.sin(elapsed * 21 + 0.4) * 0.07);
  visual.hotCore.scale.setScalar(1 + Math.sin(elapsed * 25 + 1.2) * 0.09);
  visual.outerGlow.material.opacity = 0.78 + (Math.sin(elapsed * 16) + 1) * 0.08;
  visual.innerGlow.material.opacity = 0.62 + (Math.sin(elapsed * 22 + 0.8) + 1) * 0.09;
  visual.light.intensity = 7.2 + (Math.sin(elapsed * 19) + 1) * 0.8;
}

export const FIREBALL_VISUAL_SPEC = Object.freeze({
  flameTongues: FLAME_COUNT,
  trailingFlames: TRAILING_FLAME_COUNT,
  innerFlames: INNER_FLAME_COUNT,
  emberSparks: SPARK_COUNT,
  hasHotCore: true,
  hasIncandescentShell: true,
  hasLayeredFlames: true,
  hasTrailingFlames: true,
  additiveFlameRendering: true,
  instancedAnimation: true,
  hasVolumetricFlame: true,
  volumetricRaymarchSteps: 18,
  proceduralTurbulenceLayers: 2
});
