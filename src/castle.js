import * as THREE from 'three';
import { mergeStaticChildMeshes } from './static-mesh-batching.js';

export const CASTLE_PART_LAYOUT = Object.freeze([
  Object.freeze({ id: 'front-left-tower', role: 'tower', x: -6.35, z: -106.65, yaw: 0, hp: 3.8 }),
  Object.freeze({ id: 'front-right-tower', role: 'tower', x: 6.35, z: -106.65, yaw: 0, hp: 3.8 }),
  Object.freeze({ id: 'rear-left-tower', role: 'tower', x: -6.35, z: -117.4, yaw: 0, hp: 3.8 }),
  Object.freeze({ id: 'rear-right-tower', role: 'tower', x: 6.35, z: -117.4, yaw: 0, hp: 3.8 }),
  Object.freeze({ id: 'front-left-wall', role: 'front-wall', x: -4.2, z: -106.65, yaw: 0, hp: 2.8 }),
  Object.freeze({ id: 'front-right-wall', role: 'front-wall', x: 4.2, z: -106.65, yaw: 0, hp: 2.8 }),
  Object.freeze({ id: 'left-curtain-wall', role: 'side-wall', x: -6.35, z: -112, yaw: Math.PI / 2, hp: 3.4 }),
  Object.freeze({ id: 'right-curtain-wall', role: 'side-wall', x: 6.35, z: -112, yaw: Math.PI / 2, hp: 3.4 }),
  Object.freeze({ id: 'rear-curtain-wall', role: 'rear-wall', x: 0, z: -117.4, yaw: 0, hp: 3.4 }),
  Object.freeze({ id: 'gatehouse', role: 'gatehouse', x: 0, z: -106.652, yaw: 0, hp: 3.2 }),
  Object.freeze({ id: 'keep', role: 'keep', x: 0, z: -112, yaw: 0, hp: 5.2 })
]);

const STONE = '#b9b19f';
const STONE_LIGHT = '#d4c9b0';
const STONE_DARK = '#887f70';
const ROOF = '#637b82';
const WOOD = '#76513d';
const GOLD = '#d8b36b';

// A siege Fireball should visibly tear down masonry, not merely scorch it.
export const CASTLE_BLAST_DAMAGE_MULTIPLIER = 2.8;

export function applyCastleBlastDamage(part, damage) {
  if (!part || part.kind !== 'castle' || part.destroyed ||
      !Number.isFinite(part.hp) || !Number.isFinite(damage) || damage <= 0) {
    return { changed: false, appliedDamage: 0, remainingHp: part?.hp ?? 0, shouldDestroy: false };
  }

  const appliedDamage = damage * CASTLE_BLAST_DAMAGE_MULTIPLIER;
  part.hp = Math.max(0, part.hp - appliedDamage);
  part.damageReceived = (part.damageReceived || 0) + appliedDamage;
  return {
    changed: true,
    appliedDamage,
    remainingHp: part.hp,
    damageRatio: 1 - part.hp / part.initialHp,
    shouldDestroy: part.hp <= 0
  };
}

function material(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: .92,
    flatShading: true,
    ...extra
  });
}

function addMesh(parent, geometry, mat, position, rotation = null) {
  const mesh = new THREE.Mesh(geometry, mat);
  if (position) mesh.position.set(...position);
  if (rotation) mesh.rotation.set(...rotation);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function rotateOffset(x, z, yaw) {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return { x: cos * x + sin * z, z: -sin * x + cos * z };
}

function addPartState(game, layout, baseY, config, build) {
  const group = new THREE.Group();
  group.name = 'DestructibleCastle_' + layout.id;
  group.position.set(layout.x, baseY, layout.z);
  group.rotation.y = layout.yaw;
  group.userData.castlePartId = layout.id;

  const masonry = material(STONE);
  build(group, masonry);
  mergeStaticChildMeshes(group, { name: 'CastleBatch_' + layout.id });
  // The main masonry body casts the useful silhouette shadow. Decorative trim,
  // merlons and tiny details still receive shadows but don't submit a second
  // shadow-map draw for every material batch.
  group.children.forEach(mesh => {
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.material === masonry;
    mesh.receiveShadow = true;
  });

  const state = {
    group,
    body: group.children.find(child => child.isMesh) || null,
    mat: masonry,
    type: 'stone',
    kind: 'castle',
    castlePartId: layout.id,
    baseColor: STONE,
    height: config.height,
    hp: layout.hp,
    initialHp: layout.hp,
    radius: config.blastRadius,
    velocity: new THREE.Vector2(),
    spin: 0,
    burning: null,
    burnVisuals: [],
    destroyed: false,
    collisionEntries: [],
    physicsBounds: { minX: -9.5, maxX: 9.5, minZ: -120, maxZ: -102 },
    fragmentSpanX: config.fragmentSpanX,
    fragmentSpanZ: config.fragmentSpanZ
  };

  const addCollider = (localX, localY, localZ, projectileRadius, playerRadius, {
    playerCollision = true,
    projectileCollision = true
  } = {}) => {
    const offset = rotateOffset(localX, localZ, layout.yaw);
    const entry = {
      x: layout.x + offset.x,
      z: layout.z + offset.z,
      radius: playerCollision ? playerRadius : 0,
      playerRadius: playerCollision ? playerRadius : 0,
      playerCollision,
      projectileCollision,
      fixed: true,
      projectileCenterY: baseY + localY,
      projectileRadius,
      localX,
      localY,
      localZ,
      parentPart: state,
      target: state,
      destroyed: false
    };
    state.collisionEntries.push(entry);
    game.obstacles.push(entry);
  };

  config.playerColliders.forEach(([x, z, radius]) => {
    addCollider(x, .85, z, 0, radius, { playerCollision: true, projectileCollision: false });
  });
  config.projectileColliders.forEach(([x, y, z, radius]) => {
    addCollider(x, y, z, radius, 0, { playerCollision: false, projectileCollision: true });
  });

  game.scene.add(group);
  game.props.push(state);
  game.castleParts.push(state);
  return state;
}

function buildWall(game, layout, baseY) {
  const isFront = layout.role === 'front-wall';
  const isRear = layout.role === 'rear-wall';
  const length = isFront ? 4.3 : isRear ? 10.8 : 10.75;
  const height = isFront ? 4.55 : 4.9;
  const thickness = .9;
  const playerColliderCount = Math.ceil(length / 1.15) + 1;
  const projectileColliderCount = Math.ceil(length / 1.35) + 1;

  return addPartState(game, layout, baseY, {
    height,
    blastRadius: isFront ? 2.35 : 2.8,
    fragmentSpanX: length,
    fragmentSpanZ: thickness,
    playerColliders: Array.from({ length: playerColliderCount }, (_, index) => {
      const x = -length / 2 + length * index / (playerColliderCount - 1);
      return [x, 0, .88];
    }),
    projectileColliders: Array.from({ length: projectileColliderCount }, (_, index) => {
      const x = -length / 2 + length * index / (projectileColliderCount - 1);
      return [[x, 1.25, 0, 1.12], [x, 3.55, 0, 1.08]];
    }).flat()
  }, (group, masonry) => {
    addMesh(group, new THREE.BoxGeometry(length, height, thickness), masonry, [0, height / 2, 0]);
    const trim = material(STONE_LIGHT);
    addMesh(group, new THREE.BoxGeometry(length + .18, .28, thickness + .18), trim, [0, height - .1, 0]);
    const course = material(STONE_DARK);
    addMesh(group, new THREE.BoxGeometry(length + .08, .13, thickness + .1), course, [0, .42, 0]);
    const merlonCount = Math.max(4, Math.floor(length / .78));
    for (let index = 0; index < merlonCount; index++) {
      const x = -length / 2 + .28 + index * (length - .56) / Math.max(1, merlonCount - 1);
      addMesh(group, new THREE.BoxGeometry(.46, .52, thickness + .12), trim, [x, height + .19, 0]);
    }
    for (const x of [-length / 2 + .48, length / 2 - .48]) {
      addMesh(group, new THREE.BoxGeometry(.48, height - .28, 1.06), course, [x, (height - .28) / 2, 0]);
    }
  });
}

function buildTower(game, layout, baseY) {
  const height = 8.6;
  const radius = 1.28;
  return addPartState(game, layout, baseY, {
    height,
    blastRadius: 2.0,
    fragmentSpanX: 2.9,
    fragmentSpanZ: 2.9,
    playerColliders: [[0, 0, 1.34]],
    projectileColliders: [
      [0, 1.7, 0, 1.38],
      [0, 4.05, 0, 1.32],
      [0, 6.55, 0, 1.27],
      [0, 8.15, 0, 1.2]
    ]
  }, (group, masonry) => {
    const trim = material(STONE_LIGHT);
    const dark = material(STONE_DARK);
    addMesh(group, new THREE.CylinderGeometry(radius, radius + .18, .72, 10), dark, [0, .36, 0]);
    addMesh(group, new THREE.CylinderGeometry(radius * .92, radius, 6.9, 10), masonry, [0, 3.8, 0]);
    addMesh(group, new THREE.CylinderGeometry(radius + .12, radius + .12, .28, 10), trim, [0, 7.28, 0]);
    addMesh(group, new THREE.CylinderGeometry(radius + .24, radius + .24, .24, 10), dark, [0, 7.55, 0]);
    addMesh(group, new THREE.CylinderGeometry(radius + .06, radius + .06, .16, 10), trim, [0, 7.75, 0]);

    for (let index = 0; index < 10; index++) {
      const angle = index * Math.PI * 2 / 10;
      const merlon = addMesh(
        group,
        new THREE.BoxGeometry(.42, .62, .52),
        trim,
        [Math.cos(angle) * (radius + .02), 8.06, Math.sin(angle) * (radius + .02)]
      );
      merlon.rotation.y = -angle;
    }

    const slit = material('#35484b', { roughness: .68, emissive: '#d58c4d', emissiveIntensity: .12 });
    for (const y of [2.4, 4.65, 6.25]) {
      const window = addMesh(group, new THREE.BoxGeometry(.2, .72, .055), slit, [0, y, radius * .94]);
      window.rotation.z = .04;
    }

    const pole = addMesh(group, new THREE.CylinderGeometry(.035, .045, 1.55, 6), material(GOLD), [.05, 9.0, 0]);
    pole.castShadow = false;
    const banner = addMesh(
      group,
      new THREE.PlaneGeometry(.92, .58),
      material('#718d9e', { side: THREE.DoubleSide, roughness: .85 }),
      [.49, 9.08, .015]
    );
    banner.rotation.y = -.08;
    banner.castShadow = false;
  });
}

function buildGatehouse(game, layout, baseY) {
  const height = 4.9;
  return addPartState(game, layout, baseY, {
    height,
    blastRadius: 2.35,
    fragmentSpanX: 4.2,
    fragmentSpanZ: 1.2,
    playerColliders: [[-1.62, 0, .72], [1.62, 0, .72]],
    projectileColliders: [
      [-1.62, 1.7, 0, .92], [-1.62, 3.5, 0, .92],
      [1.62, 1.7, 0, .92], [1.62, 3.5, 0, .92],
      [0, 4.45, 0, 1.4]
    ]
  }, (group, masonry) => {
    const trim = material(STONE_LIGHT);
    const dark = material(STONE_DARK);
    for (const side of [-1, 1]) {
      addMesh(group, new THREE.BoxGeometry(.72, 4.25, 1.05), masonry, [side * 1.62, 2.125, 0]);
      addMesh(group, new THREE.BoxGeometry(.98, .36, 1.25), trim, [side * 1.62, .28, 0]);
    }
    addMesh(group, new THREE.BoxGeometry(4.05, .72, 1.22), masonry, [0, 4.38, 0]);
    addMesh(group, new THREE.BoxGeometry(4.28, .22, 1.42), trim, [0, 4.78, 0]);
    const arch = addMesh(group, new THREE.TorusGeometry(1.48, .19, 8, 18, Math.PI), trim, [0, 3.0, .46]);
    arch.rotation.z = Math.PI;
    const gate = material('#443d3c', { roughness: .82 });
    for (let index = 0; index < 7; index++) {
      const x = -.9 + index * .3;
      addMesh(group, new THREE.BoxGeometry(.075, 3.0, .09), gate, [x, 1.55, .28]);
    }
    for (const y of [.42, 2.72]) addMesh(group, new THREE.BoxGeometry(2.0, .09, .11), dark, [0, y, .28]);
    addMesh(group, new THREE.BoxGeometry(.45, .16, .12), material(GOLD), [0, 4.98, .05]);
  });
}

function buildKeep(game, layout, baseY) {
  const width = 5.8;
  const depth = 6.15;
  const height = 8.4;
  const perimeterPlayer = [];
  for (const x of [-2.55, -1.25, 0, 1.25, 2.55]) {
    perimeterPlayer.push([x, -2.72, .42], [x, 2.72, .42]);
  }
  for (const z of [-1.4, 0, 1.4]) perimeterPlayer.push([-2.65, z, .42], [2.65, z, .42]);

  const projectile = [];
  for (const y of [1.55, 4.25, 7.0]) {
    for (const x of [-1.75, 0, 1.75]) {
      projectile.push([x, y, -depth / 2 + .12, 1.18], [x, y, depth / 2 - .12, 1.18]);
    }
    for (const z of [-1.8, 0, 1.8]) {
      projectile.push([-width / 2 + .12, y, z, 1.18], [width / 2 - .12, y, z, 1.18]);
    }
  }

  return addPartState(game, layout, baseY, {
    height,
    blastRadius: 3.1,
    fragmentSpanX: width,
    fragmentSpanZ: depth,
    playerColliders: perimeterPlayer,
    projectileColliders: projectile
  }, (group, masonry) => {
    const trim = material(STONE_LIGHT);
    const roof = material(ROOF);
    const dark = material('#35484a', { roughness: .68, emissive: '#d18b4e', emissiveIntensity: .16 });
    addMesh(group, new THREE.BoxGeometry(width, height, depth), masonry, [0, height / 2, 0]);
    addMesh(group, new THREE.BoxGeometry(width + .36, .34, depth + .36), trim, [0, .38, 0]);
    addMesh(group, new THREE.BoxGeometry(width + .5, .32, depth + .5), trim, [0, height - .12, 0]);
    addMesh(group, new THREE.BoxGeometry(width + .72, .2, depth + .72), roof, [0, height + .16, 0]);

    for (const x of [-width / 2 + .32, width / 2 - .32]) {
      for (const z of [-depth / 2 + .32, depth / 2 - .32]) {
        addMesh(group, new THREE.CylinderGeometry(.48, .54, 1.05, 8), trim, [x, height + .68, z]);
        addMesh(group, new THREE.ConeGeometry(.52, .9, 8), roof, [x, height + 1.55, z]);
      }
    }

    for (const side of [-1, 1]) {
      for (let y of [2.15, 4.75, 6.85]) {
        const window = addMesh(group, new THREE.BoxGeometry(.46, .82, .06), dark, [side * 1.82, y, depth / 2 + .035]);
        window.rotation.z = .035;
      }
    }

    const frontDoor = addMesh(group, new THREE.BoxGeometry(1.2, 2.1, .1), material(WOOD), [0, 1.1, depth / 2 + .075]);
    frontDoor.castShadow = false;
    addMesh(group, new THREE.BoxGeometry(1.3, .15, .12), material(GOLD), [0, 2.22, depth / 2 + .09]);
    for (let index = 0; index < 7; index++) {
      const merlon = addMesh(group, new THREE.BoxGeometry(.48, .54, .58), trim, [
        -width / 2 + .48 + index * (width - .96) / 6,
        height + .52,
        0
      ]);
      merlon.rotation.y = index % 2 ? .04 : -.04;
    }
  });
}

export function buildDestructibleCastle(game) {
  if (!game?.scene || !Array.isArray(game.props) || !Array.isArray(game.obstacles)) {
    throw new TypeError('A scene, props array and obstacles array are required to build the castle.');
  }

  const centerX = 0;
  const centerZ = -112;
  const baseY = game.getGroundHeightAt?.(centerX, centerZ) ?? 0;
  game.castleParts = [];
  game.castleDestroyedParts = 0;

  const foundation = new THREE.Group();
  foundation.name = 'StorybookCastleFoundation';
  foundation.position.set(centerX, baseY, centerZ);
  const foundationStone = material('#9e9888');
  const foundationTrim = material('#c6baa1');
  addMesh(foundation, new THREE.BoxGeometry(17.2, .42, 14.15), foundationStone, [0, -.2, 0]);
  addMesh(foundation, new THREE.BoxGeometry(17.45, .16, 14.35), foundationTrim, [0, .02, 0]);
  game.scene.add(foundation);
  const paverMaterials = [material('#d0c3aa'), material('#bcb29f')];

  for (let index = 0; index < 7; index++) {
    const paver = addMesh(
      foundation,
      new THREE.BoxGeometry(1.05, .12, .78),
      paverMaterials[index % 2],
      [(index % 2 ? .16 : -.16), .015, -104.6 + index * .78 - centerZ],
      [0, index % 2 ? .06 : -.04, 0]
    );
    paver.castShadow = false;
  }
  foundation.userData.approachPaverCount = 7;
  mergeStaticChildMeshes(foundation, { name: 'CastleBatch_foundation' });
  foundation.children.forEach(mesh => { if (mesh.isMesh) mesh.castShadow = false; });

  // The foundation and approach pavers are a blast-damage-only castle part.
  // It is intentionally excluded from direct projectile collision so a broad
  // base collider cannot intercept shots aimed at individual towers or walls.
  const foundationPart = {
    group: foundation,
    body: foundation.children.find(child => child.isMesh) || null,
    mat: foundationStone,
    type: 'stone',
    kind: 'castle',
    castlePartId: 'foundation',
    baseColor: '#9e9888',
    height: .42,
    hp: 8.5,
    initialHp: 8.5,
    radius: 8.8,
    velocity: new THREE.Vector2(),
    spin: 0,
    burning: null,
    burnVisuals: [],
    destroyed: false,
    collisionEntries: [],
    projectileCollision: false,
    physicsBounds: { minX: -12, maxX: 12, minZ: -122, maxZ: -102 },
    fragmentSpanX: 17.2,
    fragmentSpanZ: 14.15
  };
  game.props.push(foundationPart);
  game.castleParts.push(foundationPart);

  for (const layout of CASTLE_PART_LAYOUT) {
    if (layout.role === 'tower') buildTower(game, layout, baseY);
    else if (layout.role === 'front-wall' || layout.role === 'side-wall' || layout.role === 'rear-wall') {
      buildWall(game, layout, baseY);
    } else if (layout.role === 'gatehouse') buildGatehouse(game, layout, baseY);
    else if (layout.role === 'keep') buildKeep(game, layout, baseY);
  }

  return {
    foundation,
    foundationPart,
    parts: [...game.castleParts],
    sections: game.castleParts.filter(part => part !== foundationPart),
    center: { x: centerX, y: baseY, z: centerZ },
    width: 17.45,
    depth: 14.35
  };
}
