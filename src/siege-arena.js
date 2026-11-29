import * as THREE from 'three';
import { SIEGE_RULES } from './siege-rules.js';

export const SIEGE_CAMERA_PITCH = 0.94;
export const SIEGE_PLAYER_START = Object.freeze({ x: 0, z: 30 });
export const SIEGE_PLAYER_MOVEMENT_RADIUS = 4.2;
export const SIEGE_OVERLOOK_FLOOR_HEIGHT = 1.67;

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
  const centralSlope = 52 * smoothstep(-82, 20, z) *
    (1 - 0.26 * smoothstep(25, 100, Math.abs(x)));
  const sideRidges = 26 * smoothstep(54, 145, Math.abs(x)) *
    (0.72 + 0.28 * smoothstep(-255, -130, z));
  const farRampart = 24 * Math.exp(-Math.pow((z + 247) / 25, 2)) *
    (0.45 + 0.55 * smoothstep(0, 90, Math.abs(x)));
  const valleyFloor = 0.55 +
    Math.sin(x * 0.036 + z * 0.022) * 0.34 +
    Math.sin(x * 0.071 - z * 0.041) * 0.18;
  return valleyFloor + centralSlope + sideRidges + farRampart;
}

function terrainMaterialGeometry() {
  const minX = -220, maxX = 220, minZ = -280, maxZ = 65;
  const segmentsX = 176, segmentsZ = 138;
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
      color.set('#78945d')
        .lerp(new THREE.Color('#a69b7a'), dryBlend)
        .lerp(new THREE.Color('#777c78'), rockBlend);
      const noise = Math.sin(x * 0.12 + z * 0.08) * 0.025;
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
    new THREE.CylinderGeometry(0.045, 0.06, 3.8, 6),
    new THREE.MeshStandardMaterial({ color: '#6f5138', roughness: 0.86 })
  );
  pole.position.y = 1.9;
  group.add(pole);
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.58),
    new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.92 })
  );
  cloth.position.set(0.43, 3.25, 0);
  group.add(cloth);
  group.userData.bannerLabel = label;
  scene.add(group);
  return group;
}

function createTroopMaterials(faction) {
  const allied = faction === 'attacker';
  return {
    cloth: new THREE.MeshStandardMaterial({ color: allied ? '#526f56' : '#873f3b', roughness: 0.96, flatShading: true }),
    armor: new THREE.MeshStandardMaterial({ color: allied ? '#b7a47c' : '#666c6b', roughness: 0.76, metalness: 0.12, flatShading: true }),
    skin: new THREE.MeshStandardMaterial({ color: '#c69d78', roughness: 0.95 }),
    wood: new THREE.MeshStandardMaterial({ color: allied ? '#82613e' : '#5c4336', roughness: 0.92 }),
    shield: new THREE.MeshStandardMaterial({ color: allied ? '#bdac82' : '#7b4843', roughness: 0.84, flatShading: true })
  };
}

function createTroop(game, faction, role, index, x, z, materials) {
  const group = new THREE.Group();
  group.name = faction + '_' + role + '_' + String(index + 1).padStart(2, '0');
  group.position.set(x, siegeTerrainHeightAt(x, z), z);
  group.rotation.y = faction === 'attacker' ? 0 : Math.PI;

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.58, 3, 7), materials.cloth);
  body.position.y = 0.83;
  body.castShadow = true;
  group.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 7), materials.skin);
  head.position.y = 1.47;
  head.castShadow = true;
  group.add(head);

  const helmet = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.27, 6), materials.armor);
  helmet.position.y = 1.66;
  group.add(helmet);

  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.53, 0.1), materials.shield);
  shield.position.set(-0.31, 0.8, -0.22);
  group.add(shield);

  if (role === 'archer') {
    const bow = new THREE.Mesh(
      new THREE.TorusGeometry(0.25, 0.035, 5, 12, Math.PI),
      materials.wood
    );
    bow.position.set(0.35, 1.13, -0.18);
    bow.rotation.z = Math.PI / 2;
    group.add(bow);
    const quiver = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.12), materials.wood);
    quiver.position.set(0.25, 1.12, 0.19);
    group.add(quiver);
  } else {
    const spear = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.035, role === 'spearman' ? 1.95 : 1.45, 5),
      materials.wood
    );
    spear.position.set(0.33, role === 'spearman' ? 1.22 : 1.03, -0.04);
    spear.rotation.z = role === 'spearman' ? -0.08 : -0.22;
    group.add(spear);
    if (role === 'spearman') {
      const tip = new THREE.Mesh(
        new THREE.ConeGeometry(0.075, 0.22, 5),
        materials.armor
      );
      tip.position.set(0.47, 2.13, -0.04);
      tip.rotation.z = -0.08;
      group.add(tip);
    }
  }

  const stride = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.36, 0.23),
    materials.armor
  );
  stride.position.set(-0.12, 0.2, 0);
  group.add(stride);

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
    units.push(createTroop(game, faction, role, startIndex + index, x, z, materials));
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
    physicsBounds: { minX: -26, maxX: 26, minZ: -82, maxZ: -28 }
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
    2,
    x, z, 6.7, 1.65, 1.75,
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
    3,
    0, -89.5, 2.4, 1.65, 2.25,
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
    2,
    0, -96, 2.7, 1.65, 5.6,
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
  if (!game?.scene?.isObject3D) {
    throw new TypeError('A Three.js scene is required to build the wizard overlook.');
  }

  const baseHeight = siegeTerrainHeightAt(SIEGE_PLAYER_START.x, SIEGE_PLAYER_START.z);
  const group = new THREE.Group();
  group.name = 'WizardsHighCrownOverlook';
  group.position.set(SIEGE_PLAYER_START.x, baseHeight, SIEGE_PLAYER_START.z);

  const basalt = new THREE.MeshStandardMaterial({ color: '#555b60', roughness: 0.92, metalness: 0.12, flatShading: true });
  const darkStone = new THREE.MeshStandardMaterial({ color: '#343b43', roughness: 0.84, metalness: 0.16, flatShading: true });
  const gold = new THREE.MeshStandardMaterial({ color: '#c69a5c', roughness: 0.42, metalness: 0.72 });
  const rune = new THREE.MeshStandardMaterial({ color: '#79bfd0', emissive: '#347f9b', emissiveIntensity: 0.72, roughness: 0.3, metalness: 0.24 });
  const banner = new THREE.MeshStandardMaterial({ color: '#294c78', roughness: 0.9, side: THREE.DoubleSide });

  const addDisc = (radiusTop, radiusBottom, height, y, material, segments = 32) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), material);
    mesh.position.y = y;
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };

  // A three-tiered basalt crown sits proud of the ridge instead of blending into the path.
  addDisc(9.2, 10.1, 0.82, 0.41, darkStone, 16);
  addDisc(8.55, 9.2, 0.35, 0.995, basalt, 32);
  addDisc(7.85, 8.55, 0.5, 1.42, darkStone, 32);

  const addRing = (radius, thickness, y, material) => {
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, thickness, 8, 72), material);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.y = y;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
    return mesh;
  };
  addRing(9.0, 0.095, 0.87, gold);
  addRing(8.15, 0.07, 1.22, gold);
  addRing(6.6, 0.055, SIEGE_OVERLOOK_FLOOR_HEIGHT + 0.018, gold);
  addRing(4.95, 0.035, SIEGE_OVERLOOK_FLOOR_HEIGHT + 0.02, rune);

  // Two monumental ward-pillars frame the valley; the centre remains open for spell aiming.
  for (const side of [-1, 1]) {
    const pillar = new THREE.Group();
    pillar.position.set(side * 7.18, SIEGE_OVERLOOK_FLOOR_HEIGHT, -1.75);
    group.add(pillar);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.62, 6.6, 8), basalt);
    shaft.position.y = 3.3;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    pillar.add(shaft);

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.38, 1.55), darkStone);
    base.position.y = 0.19;
    base.castShadow = true;
    pillar.add(base);

    const capital = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.42, 1.2), gold);
    capital.position.y = 6.6;
    capital.castShadow = true;
    pillar.add(capital);

    const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), rune);
    crest.position.y = 7.15;
    crest.castShadow = true;
    pillar.add(crest);

    const sigil = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.45, 0.045), rune);
    sigil.position.set(0, 3.5, -0.405);
    pillar.add(sigil);

    const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 2.9, 6), gold);
    flagPole.position.set(side * 0.68, 6.45, 0.05);
    pillar.add(flagPole);

    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.85), banner);
    cloth.position.set(side * 1.22, 6.45, 0.05);
    cloth.rotation.y = side * -0.16;
    pillar.add(cloth);
  }

  // A small front-facing arcane compass marks the wizard's firing position.
  for (let index = 0; index < 8; index++) {
    const angle = index * Math.PI / 4;
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.34, 0.035), gold);
    marker.position.set(Math.sin(angle) * 5.75, SIEGE_OVERLOOK_FLOOR_HEIGHT + 0.025, Math.cos(angle) * 5.75);
    marker.rotation.y = angle;
    group.add(marker);
  }

  game.scene.add(group);
  game.siegeOverlook = group;
  game.siegeOverlookMaterials = { basalt, darkStone, gold, rune, banner };
  return { group, x: SIEGE_PLAYER_START.x, z: SIEGE_PLAYER_START.z, y: baseHeight + SIEGE_OVERLOOK_FLOOR_HEIGHT };
}

export function buildSiegeArena(game) {
  if (!game?.scene || !Array.isArray(game.props) || !Array.isArray(game.obstacles)) {
    throw new TypeError('A scene, props array and obstacles array are required to build the siege arena.');
  }

  game.scene.background = new THREE.Color('#b7c8c8');
  game.scene.fog = new THREE.Fog('#b7c8c8', 220, 390);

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
    game.sunLight.shadow.camera.left = -175;
    game.sunLight.shadow.camera.right = 175;
    game.sunLight.shadow.camera.top = 130;
    game.sunLight.shadow.camera.bottom = -130;
    game.sunLight.shadow.camera.far = 360;
    game.sunLight.shadow.mapSize.set(1024, 1024);
    game.sunLight.shadow.camera.updateProjectionMatrix();
  }

  for (const [x, z, scale, color] of [
    [-40, -95, 1.5, '#526f4d'], [42, -105, 1.7, '#5e7950'],
    [-56, -145, 1.9, '#4d6c4a'], [57, -162, 1.8, '#5b754c'],
    [-88, -185, 2.5, '#526b4c'], [93, -195, 2.35, '#4e6948'],
    [-72, -220, 2.0, '#5a7650'], [75, -224, 2.2, '#4e6d4a'],
    [-28, -250, 1.8, '#536d51'], [32, -252, 1.7, '#58764f']
  ]) addTree(game.scene, x, z, scale, color);

  for (const [x, z, scale] of [
    [-21, 6, 3.4], [23, 2, 3.1], [-33, -26, 2.6], [36, -34, 3.4],
    [-28, -82, 2.8], [31, -88, 3.1], [-61, -124, 4.8], [62, -133, 4.5]
  ]) addRock(game.scene, x, z, scale);

  addBanner(game.scene, -4.5, -48, '#587a5b', 'ALLIED STANDARD');
  addBanner(game.scene, 4.5, -76, '#8a4440', 'DEFENDER STANDARD');

  const attackers = [];
  const defenders = [];
  const alliedMats = createTroopMaterials('attacker');
  const enemyMats = createTroopMaterials('defender');

  attackers.push(...formation(game, 'attacker', 'infantry', 12, 4, -2.2, -50, 1.35, 1.35, alliedMats, 0));
  attackers.push(...formation(game, 'attacker', 'spearman', 6, 3, 7.5, -53, 1.35, 1.45, alliedMats, 12));
  attackers.push(...formation(game, 'attacker', 'archer', 4, 2, -10.0, -54, 1.35, 1.5, alliedMats, 18));

  defenders.push(...formation(game, 'defender', 'infantry', 18, 6, 0, -75, 1.8, 1.6, enemyMats, 0));
  defenders.push(...formation(game, 'defender', 'spearman', 6, 3, -12.0, -79, 1.35, 1.55, enemyMats, 18));
  defenders.push(...formation(game, 'defender', 'archer', 8, 4, 12.5, -81, 1.45, 1.55, enemyMats, 24));

  const defenseAssets = [
    buildArcherTower(game, -18.2, -75.5, 'left'),
    buildArcherTower(game, 18.2, -75.5, 'right'),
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
}
