import * as THREE from 'three';
import { SIEGE_RULES } from './siege-rules.js';
import { buildFallbackSiegeCrowd } from './siege-soldiers.js';
import { mergeStaticChildMeshes } from './static-mesh-batching.js';

export const SIEGE_CAMERA_FOV = 78;
export const SIEGE_CAMERA_PITCH = 1.05;
export const SIEGE_CAMERA_YAW = 0.232;
export const SIEGE_PLAYER_START = Object.freeze({ x: 20, z: -10 });
export const SIEGE_PLAYER_MOVEMENT_RADIUS = 4.2;

export function constrainWizardToOverlook(
  position,
  velocity = { x: 0, z: 0 },
  start = SIEGE_PLAYER_START
) {
  const dx = position.x - start.x;
  const dz = position.z - start.z;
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
    x: start.x + nx * SIEGE_PLAYER_MOVEMENT_RADIUS,
    z: start.z + nz * SIEGE_PLAYER_MOVEMENT_RADIUS,
    velocityX: outwardSpeed > 0 ? speedX - nx * outwardSpeed : speedX,
    velocityZ: outwardSpeed > 0 ? speedZ - nz * outwardSpeed : speedZ,
    constrained: true
  };
}

function createTroop(game, faction, role, index, x, z) {
  // A logical transform is retained for every soldier, but no individual
  // meshes are created here. The battlefield uses GPU-instanced crowd LOD.
  const group = new THREE.Group();
  group.name = faction + '_' + role + '_' + String(index + 1).padStart(3, '0');
  group.position.set(x, 0, z);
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

function formation(game, faction, role, count, columns, centerX, centerZ, spacingX, spacingZ, startIndex) {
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
  group.position.set(x, 0, z);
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
  mergeStaticChildMeshes(group, { name: 'DefenseBatch_' + id });
  // Only the primary timber silhouette casts into the sun shadow map; smaller
  // trim, cloth and dark hardware receive light without extra shadow draws.
  group.children.forEach(node => {
    if (!node.isMesh) return;
    node.castShadow = node.material === mats.wood;
    node.receiveShadow = true;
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
    physicsBounds: { minX: -58, maxX: 58, minZ: -130, maxZ: -78 }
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

function buildBallista(game, x = 0, z = -91.5) {
  return addDefenseAsset(
    game,
    'field-ballista',
    'Field ballista',
    9,
    x, z, 2.4, 3.2, 3.0,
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

function buildReinforcedGate(game, x = 0, z = -98) {
  return addDefenseAsset(
    game,
    'reinforced-barricade',
    'Reinforced barricade',
    6,
    x, z, 2.7, 2.8, 7.0,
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


export function buildSiegeArena(game) {
  if (!game?.scene || !Array.isArray(game.props) || !Array.isArray(game.obstacles)) {
    throw new TypeError('A scene, props array and obstacles array are required to build the siege forces.');
  }

  // The map is loaded exclusively from the supplied The Hills GLB. This
  // function creates only battle actors and siege structures, never ground,
  // hills, rocks, trees, banners or a substitute terrain mesh.
  game.scene.background = new THREE.Color('#b7c8c8');
  game.scene.fog = new THREE.Fog('#b7c8c8', 275, 510);

  // Keep the battlefield shadow volume wide enough for all formations and the
  // castle, even though no terrain mesh is generated by this module.
  if (game.sunLight) {
    game.sunLight.shadow.camera.left = -215;
    game.sunLight.shadow.camera.right = 215;
    game.sunLight.shadow.camera.top = 165;
    game.sunLight.shadow.camera.bottom = -165;
    game.sunLight.shadow.camera.far = 420;
    game.sunLight.shadow.mapSize.set(512, 512);
    game.sunLight.shadow.camera.updateProjectionMatrix();
  }

  const attackers = [];
  const defenders = [];

  // Keep the 160 allied troops against a compact 250-soldier red garrison.
  // Each battalion retains its own role and is laid out in a tight five-row block.
  attackers.push(...formation(game, 'attacker', 'infantry', 40, 10, -18, -50, 1.55, 1.38, 0));
  attackers.push(...formation(game, 'attacker', 'infantry', 40, 10, 18, -50, 1.55, 1.38, 40));
  attackers.push(...formation(game, 'attacker', 'spearman', 20, 5, -20, -59, 1.5, 1.38, 80));
  attackers.push(...formation(game, 'attacker', 'spearman', 20, 5, 20, -59, 1.5, 1.38, 100));
  attackers.push(...formation(game, 'attacker', 'archer', 20, 5, -20, -66, 1.55, 1.42, 120));
  attackers.push(...formation(game, 'attacker', 'archer', 20, 5, 20, -66, 1.55, 1.42, 140));

  const redBattalions = [
    { role: 'infantry', x: -28, count: 84 },
    { role: 'spearman', x: 0, count: 83 },
    { role: 'archer', x: 28, count: 83 }
  ];
  let defenderStartIndex = 0;
  for (const battalion of redBattalions) {
    defenders.push(...formation(
      game, 'defender', battalion.role, battalion.count, 17,
      battalion.x, -102, 1.1, 1.08, defenderStartIndex
    ));
    defenderStartIndex += battalion.count;
  }

  const defenseAssets = [
    buildArcherTower(game, -48, -94, 'left'),
    buildArcherTower(game, 48, -94, 'right'),
    buildBallista(game, -48, -121),
    buildReinforcedGate(game, 48, -121)
  ];

  game.siege = {
    attackers,
    defenders,
    units: [...attackers, ...defenders],
    defenseAssets,
    phase: 'observation',
    outcome: null,
    assaultTargetZ: -103,
    retreatTargetZ: 16,
    resultAge: 0
  };
  game.siege.fallbackCrowd = buildFallbackSiegeCrowd(
    THREE, game.scene, attackers, defenders
  );

  return {
    terrain: null,
    terrainGenerated: false,
    attackers,
    defenders,
    defenseAssets,
    overlook: { group: null, x: SIEGE_PLAYER_START.x, z: SIEGE_PLAYER_START.z, y: 0 },
    castleAnchor: { x: 0, z: -112, y: 0 },
    counts: {
      attackers: attackers.length,
      defenders: defenders.length,
      defenseValue: SIEGE_RULES.initialDefenseValue
    }
  };
}
