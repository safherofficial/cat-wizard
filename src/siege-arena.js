import * as THREE from 'three';
import { SIEGE_RULES } from './siege-rules.js';
import { buildFallbackSiegeCrowd } from './siege-soldiers.js';

export const SIEGE_CAMERA_FOV = 52;
export const SIEGE_CAMERA_PITCH = 0.94;
export const SIEGE_CAMERA_YAW = 0.18;
export const SIEGE_PLAYER_START = Object.freeze({ x: 20, z: -10 });
export const SIEGE_PLAYER_MOVEMENT_RADIUS = 4.2;
export const SIEGE_HERO_HILL = Object.freeze({ x: 20, z: 0, rise: 3.2, radiusX: 8, radiusZ: 12 });

export function constrainWizardToOverlook(position, velocity = { x: 0, z: 0 }) {
  const dx = position.x - SIEGE_PLAYER_START.x;
  const dz = position.z - SIEGE_PLAYER_START.z;
  const distance = Math.hypot(dx, dz);
  const speedX = Number.isFinite(velocity.x) ? velocity.x : 0;
  const speedZ = Number.isFinite(velocity.z) ? velocity.z : 0;

  if (distance <= SIEGE_PLAYER_MOVEMENT_RADIUS || distance < 1e-8) {
    return { x: position.x, z: position.z, velocityX: speedX, velocityZ: speedZ, constrained: false };
  }

  const nx = dx / distance;
  const nz = dz / distance;
  const outwardSpeed = speedX * nx + speedZ * nz;
  return {
    x: SIEGE_PLAYER_START.x + nx * SIEGE_PLAYER_MOVEMENT_RADIUS,
    z: SIEGE_PLAYER_START.z + nz * SIEGE_PLAYER_MOVEMENT_RADIUS,
    velocityX: outwardSpeed > 0 ? speedX - nx * outwardSpeed : speedX,
    velocityZ: outwardSpeed > 0 ? speedZ - nz * outwardSpeed : speedZ,
    constrained: true
  };
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smoothstep = (a, b, value) => {
  const t = clamp((value - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function siegeTerrainHeightAt(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
  const centralSlope = 52 * smoothstep(-92, 20, z) *
    (1 - 0.26 * smoothstep(105, 190, Math.abs(x)));
  const sideRidges = 30 * smoothstep(105, 225, Math.abs(x)) *
    (0.72 + 0.28 * smoothstep(-300, -175, z));
  const farRampart = 27 * Math.exp(-Math.pow((z + 302) / 34, 2)) *
    (0.45 + 0.55 * smoothstep(0, 130, Math.abs(x)));
  const valleyFloor = 0.55 +
    Math.sin(x * 0.026 + z * 0.018) * 0.34 +
    Math.sin(x * 0.052 - z * 0.034) * 0.18;
  const heroHill = SIEGE_HERO_HILL.rise * Math.exp(-0.5 * (
    Math.pow((x - SIEGE_HERO_HILL.x) / SIEGE_HERO_HILL.radiusX, 2) +
    Math.pow((z - SIEGE_HERO_HILL.z) / SIEGE_HERO_HILL.radiusZ, 2)
  ));
  return valleyFloor + centralSlope + sideRidges + farRampart + heroHill;
}

function terrainMaterialGeometry() {
  const minX = -300, maxX = 300, minZ = -340, maxZ = 65;
  const segmentsX = 220, segmentsZ = 150;
  const positions = new Float32Array((segmentsX + 1) * (segmentsZ + 1) * 3);
  const colors = new Float32Array(positions.length);
  const indices = [];
  const color = new THREE.Color();
  let pointer = 0;

  for (let row = 0; row <= segmentsZ; row++) {
    const z = minZ + (maxZ - minZ) * row / segmentsZ;
    for (let column = 0; column <= segmentsX; column++) {
      const x = minX + (maxX - minX) * column / segmentsX;
      const y = siegeTerrainHeightAt(x, z);
      positions[pointer] = x;
      positions[pointer + 1] = y;
      positions[pointer + 2] = z;

      const rockBlend = clamp((y - 11) / 31, 0, 0.82);
      const dryBlend = clamp((Math.abs(x) - 48) / 90, 0, 0.36);
      const battlefieldDepth = smoothstep(42, 54, -z) *
        (1 - smoothstep(130, 150, -z));
      const battlefieldWidth = 1 - smoothstep(76, 108, Math.abs(x));
      const battlefieldBlend = clamp(battlefieldDepth * battlefieldWidth * 0.9, 0, 0.9);
      color.set('#78945d')
        .lerp(new THREE.Color('#a69b7a'), dryBlend)
        .lerp(new THREE.Color('#777c78'), rockBlend)
        .lerp(new THREE.Color('#9c8868'), battlefieldBlend);
      const noise = Math.sin(x * 0.12 + z * 0.08) * 0.025 * (1 - battlefieldBlend * 0.55) +
        Math.sin(x * 0.19 - z * 0.13) * 0.012 * battlefieldBlend;
      colors[pointer] = clamp(color.r + noise, 0, 1);
      colors[pointer + 1] = clamp(color.g + noise, 0, 1);
      colors[pointer + 2] = clamp(color.b + noise, 0, 1);
      pointer += 3;
    }
  }

  for (let row = 0; row < segmentsZ; row++) {
    for (let column = 0; column < segmentsX; column++) {
      const a = row * (segmentsX + 1) + column;
      const b = a + 1;
      const c = a + segmentsX + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function addTree(scene, x, z, scale = 1, color = '#52734e') {
  const group = new THREE.Group();
  group.position.set(x, siegeTerrainHeightAt(x, z), z);
  group.scale.setScalar(scale);
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: '#76563c', roughness: 1 });
  const foliageMaterial = new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 2.5, 6), trunkMaterial);
  trunk.position.y = 1.25;
  group.add(trunk);
  for (let index = 0; index < 3; index++) {
    const crown = new THREE.Mesh(
      new THREE.ConeGeometry(1.25 - index * 0.16, 2.5, 7),
      foliageMaterial
    );
    crown.position.y = 2.35 + index * 1.05;
    crown.scale.set(1 + index * 0.12, 1, 0.88);
    group.add(crown);
  }
  group.traverse(node => { if (node.isMesh) node.castShadow = true; });
  scene.add(group);
  return group;
}

function addRock(scene, x, z, scale = 1) {
  const rock = new THREE.Mesh(
    new THREE.DodecahedronGeometry(scale, 0),
    new THREE.MeshStandardMaterial({ color: '#858879', roughness: 1, flatShading: true })
  );
  rock.position.set(x, siegeTerrainHeightAt(x, z) + scale * 0.42, z);
  rock.rotation.set(0.15, x * 0.07, 0.18);
  rock.scale.set(1.35, 0.72, 0.9);
  rock.castShadow = true;
  rock.receiveShadow = true;
  scene.add(rock);
  return rock;
}

function addBanner(scene, x, z, color, label) {
  const group = new THREE.Group();
  group.position.set(x, siegeTerrainHeightAt(x, z), z);
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.075, 5.8, 6),
    new THREE.MeshStandardMaterial({ color: '#6f5138', roughness: 0.86 })
  );
  pole.position.y = 2.9;
  group.add(pole);
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.08),
    new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.92 })
  );
  cloth.position.set(0.68, 4.85, 0);
  group.add(cloth);
  group.userData.bannerLabel = label;
  scene.add(group);
  return group;
}

function createTroop(game, faction, role, index, x, z) {
  // A logical transform is retained for every soldier, but no individual
  // meshes are created here. The battlefield uses GPU-instanced crowd LOD.
  const group = new THREE.Group();
  group.name = faction + '_' + role + '_' + String(index + 1).padStart(3, '0');
  group.position.set(x, siegeTerrainHeightAt(x, z), z);
  group.rotation.y = faction === 'attacker' ? 0 : Math.PI;
  game.scene.add(group);
  return {
    id: group.name,
    faction,
    role,
    alive: true,
    group,
    position: group.position,
    initialX: x,
    initialZ: z,
    initialY: group.position.y,
    visual: null,
    animationPhase: (index * 2.399963229728653) % (Math.PI * 2)
  };
}

function formation(game, faction, role, count, columns, centerX, centerZ, spacingX, spacingZ, materials, startIndex) {
  const units = [];
  const rows = Math.ceil(count / columns);
  for (let index = 0; index < count; index++) {
    const row = Math.floor(index / columns);
    const column = index % columns;
    const x = centerX + (column - (Math.min(columns, count - row * columns) - 1) / 2) * spacingX + (row % 2) * 0.14;
    const z = centerZ + (row - (rows - 1) / 2) * spacingZ;
    units.push(createTroop(game, faction, role, startIndex + index, x, z));
  }
  return units;
}

function addDefenseAsset(game, id, label, value, x, z, height, hp, radius, build) {
  const group = new THREE.Group();
  group.name = 'EnemyDefense_' + id;
  group.position.set(x, siegeTerrainHeightAt(x, z), z);
  const mats = {
    wood: new THREE.MeshStandardMaterial({ color: '#76533c', roughness: 0.94, flatShading: true }),
    dark: new THREE.MeshStandardMaterial({ color: '#493b34', roughness: 0.9, flatShading: true }),
    trim: new THREE.MeshStandardMaterial({ color: '#ae8a5d', roughness: 0.8, flatShading: true }),
    cloth: new THREE.MeshStandardMaterial({ color: '#8a4440', side: THREE.DoubleSide, roughness: 0.95 })
  };
  build(group, mats);
  group.traverse(node => {
    if (node.isMesh) {
      node.castShadow = true;
      node.receiveShadow = true;
    }
  });
  game.scene.add(group);

  const body = group.children.find(child => child.isMesh) || null;
  const prop = {
    group,
    body,
    mat: mats.wood,
    type: 'stone',
    kind: 'siege-defense',
    defenseAssetId: id,
    defenseLabel: label,
    defenseValue: value,
    baseColor: '#76533c',
    height,
    hp,
    initialHp: hp,
    radius,
    velocity: new THREE.Vector2(),
    spin: 0,
    burning: null,
    burnVisuals: [],
    destroyed: false,
    collisionEntries: [],
    physicsBounds: { minX: -62, maxX: 62, minZ: -108, maxZ: -64 }
  };

  const collider = {
    x, z, radius: radius * 0.76,
    playerRadius: 0,
    playerCollision: false,
    projectileCollision: true,
    fixed: true,
    projectileCenterY: prop.group.position.y + height * 0.5,
    projectileRadius: radius,
    localX: 0,
    localY: height * 0.5,
    localZ: 0,
    parentPart: prop,
    target: prop,
    destroyed: false
  };
  prop.collisionEntries.push(collider);
  game.obstacles.push(collider);
  game.props.push(prop);
  return prop;
}

function buildArcherTower(game, x, z, side) {
  return addDefenseAsset(
    game,
    side + '-archer-tower',
    side === 'left' ? 'Left archer tower' : 'Right archer tower',
    6,
    x, z, 6.7, 2.8, 2.4,
    (group, mats) => {
      for (const offset of [-0.88, 0.88]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.9, 0.22), mats.wood);
        post.position.set(offset, 2.45, 0);
        group.add(post);
        const brace = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.16, 0.18), mats.dark);
        brace.position.set(0, 1.4, 0);
        brace.rotation.z = offset * 0.16;
        group.add(brace);
      }
      const platform = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.32, 2.15), mats.trim);
      platform.position.y = 4.9;
      group.add(platform);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.72, 0.18), mats.wood);
      rail.position.set(0, 5.34, -0.86);
      group.add(rail);
      const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.55, 1.25, 4), mats.dark);
      canopy.position.y = 6.2;
      canopy.rotation.y = Math.PI / 4;
      canopy.scale.set(1, 0.65, 0.9);
      group.add(canopy);
      const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.1, 5), mats.trim);
      flagPole.position.set(0.8, 6.95, 0);
      group.add(flagPole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.42), mats.cloth);
      flag.position.set(1.14, 7.12, 0);
      group.add(flag);
    }
  );
}

function buildBallista(game) {
  return addDefenseAsset(
    game,
    'field-ballista',
    'Field ballista',
    9,
    0, -91.5, 2.4, 3.2, 3.0,
    (group, mats) => {
      const bed = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.38, 1.5), mats.wood);
      bed.position.y = 0.92;
      group.add(bed);
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.2, 8), mats.dark);
      axle.rotation.z = Math.PI / 2;
      axle.position.y = 0.42;
      group.add(axle);
      for (const side of [-1, 1]) {
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.12, 7, 14), mats.dark);
        wheel.position.set(side * 1.15, 0.58, 0.24);
        group.add(wheel);
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.45, 0.22), mats.trim);
        brace.position.set(side * 0.85, 1.45, -0.05);
        brace.rotation.z = side * -0.16;
        group.add(brace);
      }
      const arm = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 0.22), mats.trim);
      arm.position.set(0, 1.8, -0.28);
      group.add(arm);
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 2.4, 5), mats.dark);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(0, 1.92, -0.6);
      group.add(bolt);
    }
  );
}

function buildReinforcedGate(game) {
  return addDefenseAsset(
    game,
    'reinforced-barricade',
    'Reinforced barricade',
    6,
    0, -98, 2.7, 2.8, 7.0,
    (group, mats) => {
      for (let index = 0; index < 7; index++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 10.5, 7), mats.wood);
        log.rotation.z = Math.PI / 2;
        log.position.set(0, 0.48 + index * 0.31, (index % 2) * 0.06);
        group.add(log);
      }
      for (const x of [-4.7, 4.7]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, 3.2, 7), mats.dark);
        post.position.set(x, 1.35, 0.12);
        group.add(post);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.48, 6), mats.trim);
        cap.position.set(x, 3.12, 0.12);
        group.add(cap);
      }
    }
  );
}

export function buildWizardOverlook(game) {
  if (!game?.scene?.isObject3D) throw new TypeError('A Three.js scene is required to build the wizard overlook.');
  const baseHeight = siegeTerrainHeightAt(SIEGE_PLAYER_START.x, SIEGE_PLAYER_START.z);
  const group = new THREE.Group();
  group.name = 'HighGroundWizardRidge';
  group.position.set(SIEGE_PLAYER_START.x, baseHeight, SIEGE_PLAYER_START.z);

  const rockMaterial = new THREE.MeshStandardMaterial({ color: '#666c68', roughness: 0.96, metalness: 0.06, flatShading: true });
  const darkRockMaterial = new THREE.MeshStandardMaterial({ color: '#484f4c', roughness: 0.94, metalness: 0.08, flatShading: true });
  const runeMaterial = new THREE.MeshStandardMaterial({ color: '#7bbccc', emissive: '#347f91', emissiveIntensity: 0.38, roughness: 0.48, metalness: 0.18 });

  const boulders = [
    [-7.8, 5.2, 2.35, 1.35, 0.78], [7.6, 5.8, 2.6, 1.45, 0.82],
    [-9.0, -0.8, 1.65, 1.3, 0.72], [9.2, -0.4, 1.9, 1.4, 0.76],
    [0.2, 9.0, 2.75, 1.55, 0.82], [-4.3, 10.1, 1.6, 1.4, 0.68]
  ];
  boulders.forEach(([ox, oz, scale, stretchX, stretchY], index) => {
    const worldX = SIEGE_PLAYER_START.x + ox;
    const worldZ = SIEGE_PLAYER_START.z + oz;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(scale, 0), index % 2 ? rockMaterial : darkRockMaterial);
    rock.position.set(ox, siegeTerrainHeightAt(worldX, worldZ) - baseHeight + scale * stretchY, oz);
    rock.scale.set(stretchX, stretchY, 1.12);
    rock.rotation.set(0.12 + index * 0.035, index * 0.71, 0.18 - index * 0.04);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  });

  for (const side of [-1, 1]) {
    const ox = side * 6.6, oz = 3.1;
    const worldX = SIEGE_PLAYER_START.x + ox, worldZ = SIEGE_PLAYER_START.z + oz;
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.48, 2.05, 5), darkRockMaterial);
    shard.position.set(ox, siegeTerrainHeightAt(worldX, worldZ) - baseHeight + 0.88, oz);
    shard.rotation.set(0.08, side * 0.25, side * -0.12);
    shard.castShadow = true;
    group.add(shard);
    const inlay = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.85, 0.045), runeMaterial);
    inlay.position.set(ox, shard.position.y + 0.2, oz - 0.39);
    inlay.rotation.z = side * 0.08;
    group.add(inlay);
  }

  game.scene.add(group);
  game.siegeOverlook = group;
  game.siegeOverlookMaterials = { rockMaterial, darkRockMaterial, runeMaterial };
  return { group, x: SIEGE_PLAYER_START.x, z: SIEGE_PLAYER_START.z, y: baseHeight };
}
export function buildSiegeArena(game) {
  if (!game?.scene || !Array.isArray(game.props) || !Array.isArray(game.obstacles)) {
    throw new TypeError('A scene, props array and obstacles array are required to build the siege arena.');
  }

  game.scene.background = new THREE.Color('#b7c8c8');
  game.scene.fog = new THREE.Fog('#b7c8c8', 275, 510);

  const terrain = new THREE.Mesh(
    terrainMaterialGeometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 })
  );
  terrain.name = 'SiegeValleyTerrain';
  terrain.receiveShadow = true;
  game.scene.add(terrain);
  game.meadowTerrainMeshes = [terrain];
  const overlook = buildWizardOverlook(game);

  if (game.sunLight) {
    game.sunLight.position.set(-78, 118, 52);
    game.sunLight.target.position.set(0, 0, -72);
    game.sunLight.target.updateMatrixWorld(true);
    game.sunLight.shadow.camera.left = -215;
    game.sunLight.shadow.camera.right = 215;
    game.sunLight.shadow.camera.top = 165;
    game.sunLight.shadow.camera.bottom = -165;
    game.sunLight.shadow.camera.far = 420;
    game.sunLight.shadow.mapSize.set(1024, 1024);
    game.sunLight.shadow.camera.updateProjectionMatrix();
  }

  for (const [x, z, scale, color] of [
    [-46, -135, 1.6, '#526f4d'], [48, -142, 1.8, '#5e7950'],
    [-82, -178, 2.0, '#4d6c4a'], [86, -186, 1.9, '#5b754c'],
    [-124, -208, 2.6, '#526b4c'], [128, -216, 2.45, '#4e6948'],
    [-164, -245, 2.3, '#5a7650'], [168, -252, 2.5, '#4e6d4a'],
    [-214, -285, 2.6, '#536d51'], [218, -292, 2.4, '#58764f'],
    [-138, -305, 2.2, '#526f4d'], [145, -312, 2.0, '#5e7950']
  ]) addTree(game.scene, x, z, scale, color);

  for (const [x, z, scale] of [
    [-25, 6, 3.4], [26, 2, 3.1], [-42, -27, 2.8], [43, -34, 3.5],
    [-72, -92, 3.0], [75, -97, 3.2], [-86, -145, 4.4], [88, -152, 4.6],
    [-116, -190, 5.2], [118, -198, 4.8], [-172, -258, 5.8], [174, -266, 5.5]
  ]) addRock(game.scene, x, z, scale);

  addBanner(game.scene, -34, -49, '#2879e8', 'ALLIED STANDARD');
  addBanner(game.scene, -43, -78, '#e44642', 'DEFENDER STANDARD');

  const attackers = [];
  const defenders = [];

  // The blue force is deliberately half the size of the defending army.
  // Three broad battalion lines make the numerical disadvantage readable
  // from the overlook without filling the valley with individual draw calls.
  attackers.push(...formation(game, 'attacker', 'infantry', 40, 10, -22, -50, 1.55, 1.38, null, 0));
  attackers.push(...formation(game, 'attacker', 'infantry', 40, 10, 22, -50, 1.55, 1.38, null, 40));
  attackers.push(...formation(game, 'attacker', 'spearman', 20, 5, -29, -59, 1.5, 1.38, null, 80));
  attackers.push(...formation(game, 'attacker', 'spearman', 20, 5, 29, -59, 1.5, 1.38, null, 100));
  attackers.push(...formation(game, 'attacker', 'archer', 20, 5, -29, -66, 1.55, 1.42, null, 120));
  attackers.push(...formation(game, 'attacker', 'archer', 20, 5, 29, -66, 1.55, 1.55, null, 140));

  defenders.push(...formation(game, 'defender', 'infantry', 40, 10, -36, -77, 1.5, 1.35, null, 0));
  defenders.push(...formation(game, 'defender', 'infantry', 40, 10, -12, -77, 1.5, 1.35, null, 40));
  defenders.push(...formation(game, 'defender', 'infantry', 40, 10, 12, -77, 1.5, 1.35, null, 80));
  defenders.push(...formation(game, 'defender', 'infantry', 40, 10, 36, -77, 1.5, 1.35, null, 120));
  defenders.push(...formation(game, 'defender', 'spearman', 40, 10, -25, -87, 1.5, 1.38, null, 160));
  defenders.push(...formation(game, 'defender', 'spearman', 40, 10, 25, -87, 1.5, 1.38, null, 200));
  defenders.push(...formation(game, 'defender', 'archer', 40, 10, -25, -96, 1.55, 1.42, null, 240));
  defenders.push(...formation(game, 'defender', 'archer', 40, 10, 25, -96, 1.55, 1.42, null, 280));

  const defenseAssets = [
    buildArcherTower(game, -49, -77.5, 'left'),
    buildArcherTower(game, 49, -77.5, 'right'),
    buildBallista(game),
    buildReinforcedGate(game)
  ];

  game.siege = {
    attackers,
    defenders,
    defenseAssets,
    phase: 'observation',
    outcome: null,
    assaultTargetZ: -103,
    retreatTargetZ: 16,
    resultAge: 0
  };

  return {
    terrain,
    attackers,
    defenders,
    defenseAssets,
    overlook,
    castleAnchor: { x: 0, z: -112, y: siegeTerrainHeightAt(0, -112) },
    counts: { attackers: attackers.length, defenders: defenders.length, defenseValue: SIEGE_RULES.initialDefenseValue }
  };
  game.siege.fallbackCrowd = buildFallbackSiegeCrowd(THREE, game.scene, attackers, defenders);
}
