import * as THREE from 'three';
import { clone as cloneSkinnedHierarchy } from 'three/addons/utils/SkeletonUtils.js';

export const SOLDIER_MODEL_HEIGHT = 1.84;
export const SIEGE_DETAILED_SOLDIERS_PER_FACTION = 4;

export const FACTION_ARMOR_ACCENTS = Object.freeze({
  attacker: '#2879e8',
  defender: '#e44642'
});

function accentColor(THREE, faction) {
  const hex = FACTION_ARMOR_ACCENTS[faction];
  if (!hex) throw new RangeError('Unknown siege faction: ' + faction);
  return new THREE.Color(hex);
}

/**
 * Tint only the metallic parts of the soldier's shared texture atlas.
 * The supplied GLB uses a metallic/roughness texture whose blue channel marks
 * the metal plates; cloth, leather, skin and wood retain their original colors.
 */
export function applyFactionArmorAccent(THREE, material, faction) {
  if (!THREE?.Color || !material) {
    throw new TypeError('Three.js and a soldier material are required.');
  }

  const color = accentColor(THREE, faction);
  const glslColor = 'vec3(' + color.r.toFixed(4) + ', ' +
    color.g.toFixed(4) + ', ' + color.b.toFixed(4) + ')';

  material.onBeforeCompile = shader => {
    const metalnessChunk = '#include <metalnessmap_fragment>';
    if (!shader?.fragmentShader?.includes(metalnessChunk)) return;

    shader.fragmentShader = shader.fragmentShader.replace(
      metalnessChunk,
      metalnessChunk + '\n' +
      'float factionArmorMask = smoothstep(0.16, 0.42, metalnessFactor);\n' +
      'vec3 factionArmorTint = mix(vec3(1.0), ' + glslColor + ', 0.78);\n' +
      'diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * factionArmorTint, factionArmorMask);'
    );
  };
  material.customProgramCacheKey = () => 'siege-faction-armor-' + faction + '-v1';
  material.userData = material.userData || {};
  material.userData.siegeFactionArmorAccent = faction;
  material.needsUpdate = true;
  return material;
}

function canonicalSiegeBoneName(name) {
  return name.replace(/^(clavicle|upper_arm|forearm|hand|thigh|shin|foot)([LR])$/, '$1.$2');
}

function createFactionTemplate(THREE, source, faction) {
  const model = cloneSkinnedHierarchy(source);
  model.updateMatrixWorld(true);

  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.y) || size.y <= 0.01) {
    throw new Error('The soldier GLB has invalid world-space dimensions.');
  }

  const center = bounds.getCenter(new THREE.Vector3());
  const scale = SOLDIER_MODEL_HEIGHT / size.y;
  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  model.updateMatrixWorld(true);

  let meshCount = 0;
  model.traverse(node => {
    if (!node.isMesh) return;
    meshCount += 1;
    node.castShadow = true;
    node.receiveShadow = true;
    node.frustumCulled = !node.isSkinnedMesh;
    const sourceMaterials = Array.isArray(node.material) ? node.material : [node.material];
    const materials = sourceMaterials.map(sourceMaterial =>
      applyFactionArmorAccent(THREE, sourceMaterial.clone(), faction)
    );
    node.material = Array.isArray(node.material) ? materials : materials[0];
  });

  if (!meshCount) throw new Error('The soldier GLB contains no renderable meshes.');

  const template = new THREE.Group();
  template.name = faction === 'attacker' ? 'BlueArmySoldierTemplate' : 'RedArmySoldierTemplate';
  template.add(model);
  template.updateMatrixWorld(true);
  return template;
}

function createDetailedUnitVisual(THREE, template, unit, faction) {
  const model = cloneSkinnedHierarchy(template);
  model.name = faction === 'attacker' ? 'BlueFactionSoldierModel' : 'RedFactionSoldierModel';
  const visual = new THREE.Group();
  visual.name = faction === 'attacker' ? 'BlueFactionSoldier' : 'RedFactionSoldier';
  visual.position.y = SOLDIER_MODEL_HEIGHT * 0.5;
  visual.userData.siegePivotHeight = visual.position.y;
  model.position.y -= visual.position.y;
  visual.add(model);
  // Troops already receive one batched instanced ground-shadow pass per
  // faction. Avoid a second shadow draw for every close-up skinned soldier.
  model.traverse(node => {
    if (!node.isMesh) return;
    node.castShadow = false;
    node.receiveShadow = false;
  });
  model.updateMatrixWorld(true);

  const modelSize = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  visual.userData.siegeHalfExtents = {
    x: modelSize.x * 0.5,
    y: modelSize.y * 0.5,
    z: modelSize.z * 0.5
  };
  const siegeBones = {};
  model.traverse(node => {
    if (node.isBone && node.name) siegeBones[canonicalSiegeBoneName(node.name)] = node;
  });
  visual.userData.siegeBones = siegeBones;
  visual.userData.siegeBoneCount = Object.keys(siegeBones).length;
  unit.group.add(visual);
  unit.visual = visual;
  unit.ownsVisualResources = false;
  return visual;
}

function createFrozenCrowdGeometry(THREE, template, sourceMesh) {
  const source = sourceMesh.geometry;
  const sourcePositions = source.attributes.position;
  if (!sourcePositions) return null;

  const geometry = source.clone();
  const positions = new Float32Array(sourcePositions.count * 3);
  const point = new THREE.Vector3();
  for (let index = 0; index < sourcePositions.count; index++) {
    point.fromBufferAttribute(sourcePositions, index);
    if (sourceMesh.isSkinnedMesh) sourceMesh.applyBoneTransform(index, point);
    sourceMesh.localToWorld(point);
    template.worldToLocal(point);
    positions[index * 3] = point.x;
    positions[index * 3 + 1] = point.y;
    positions[index * 3 + 2] = point.z;
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.deleteAttribute('skinIndex');
  geometry.deleteAttribute('skinWeight');
  geometry.morphAttributes = {};
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function createInstancedCrowdForFaction(THREE, scene, template, units) {
  if (!units.length) return [];
  const meshes = [];
  template.updateMatrixWorld(true);

  template.traverse(sourceMesh => {
    if (!sourceMesh.isMesh || !sourceMesh.geometry?.attributes?.position) return;
    if (sourceMesh.isSkinnedMesh) sourceMesh.skeleton?.update();
    const geometry = createFrozenCrowdGeometry(THREE, template, sourceMesh);
    if (!geometry) return;

    const instanced = new THREE.InstancedMesh(geometry, sourceMesh.material, units.length);
    instanced.name = 'SiegeCrowdLOD_' + (units[0].faction === 'attacker' ? 'Blue' : 'Red');
    instanced.castShadow = false;
    instanced.receiveShadow = false;
    instanced.frustumCulled = false;
    instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(instanced);
    meshes.push(instanced);

    units.forEach((unit, index) => {
      unit.group.updateMatrix();
      instanced.setMatrixAt(index, unit.group.matrix);
      unit.crowdInstances ||= [];
      unit.crowdInstances.push({ mesh: instanced, index, localMatrix: new THREE.Matrix4() });
    });
    instanced.instanceMatrix.needsUpdate = true;
  });
  return meshes;
}

function createInstancedCrowdShadows(THREE, scene, units, faction) {
  if (!units.length) return null;
  const geometry = new THREE.CircleGeometry(0.5, 12);
  const material = new THREE.MeshBasicMaterial({
    color: '#11130f',
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    toneMapped: false
  });
  const shadows = new THREE.InstancedMesh(geometry, material, units.length);
  shadows.name = 'SiegeCrowdShadows_' + (faction === 'attacker' ? 'Blue' : 'Red');
  shadows.frustumCulled = false;
  shadows.renderOrder = 1;
  shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(shadows);
  const dummy = new THREE.Object3D();
  units.forEach((unit, index) => {
    dummy.position.copy(unit.group.position);
    dummy.position.y += 0.024;
    dummy.rotation.set(-Math.PI / 2, 0, unit.group.rotation.y);
    dummy.scale.set(0.76, 0.5, 1);
    dummy.updateMatrix();
    shadows.setMatrixAt(index, dummy.matrix);
    unit.crowdShadow = { mesh: shadows, index };
    unit._crowdShadowDummy = new THREE.Object3D();
  });
  shadows.instanceMatrix.needsUpdate = true;
  return shadows;
}

function createFactionFallbackMaterials(THREE, faction) {
  const allied = faction === 'attacker';
  return {
    cloth: new THREE.MeshStandardMaterial({
      color: allied ? '#526f56' : '#873f3b',
      roughness: 0.96,
      flatShading: true
    }),
    armor: new THREE.MeshStandardMaterial({
      color: allied ? '#b7a47c' : '#666c6b',
      roughness: 0.76,
      metalness: 0.12,
      flatShading: true
    }),
    skin: new THREE.MeshStandardMaterial({ color: '#c69d78', roughness: 0.95 }),
    wood: new THREE.MeshStandardMaterial({
      color: allied ? '#82613e' : '#5c4336',
      roughness: 0.92
    }),
    shield: new THREE.MeshStandardMaterial({
      color: allied ? '#bdac82' : '#7b4843',
      roughness: 0.84,
      flatShading: true
    })
  };
}

function composeCrowdPartMatrix(THREE, position, rotation, scale) {
  const local = new THREE.Object3D();
  local.position.set(position[0], position[1], position[2]);
  local.rotation.set(rotation[0], rotation[1], rotation[2]);
  local.scale.set(scale[0], scale[1], scale[2]);
  local.updateMatrix();
  return local.matrix.clone();
}

function createFallbackUnitDeathVisual(THREE, unit, materials) {
  if (unit.visual) return unit.visual;
  const visual = new THREE.Group();
  visual.name = 'FallbackSoldierDeathVisual';
  visual.position.y = SOLDIER_MODEL_HEIGHT * 0.5;
  visual.userData.siegePivotHeight = visual.position.y;
  const model = new THREE.Group();
  model.position.y = -visual.position.y;
  visual.add(model);

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.58, 3, 7), materials.cloth.clone());
  body.position.y = -0.09;
  body.castShadow = true;
  model.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 7), materials.skin.clone());
  head.position.y = 0.55;
  head.castShadow = true;
  model.add(head);
  const helmet = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.27, 6), materials.armor.clone());
  helmet.position.y = 0.74;
  model.add(helmet);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.53, 0.1), materials.shield.clone());
  shield.position.set(-0.31, -0.12, -0.22);
  model.add(shield);
  const weapon = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 1.55, 5), materials.wood.clone());
  weapon.position.set(0.33, 0.11, -0.04);
  weapon.rotation.z = -0.22;
  model.add(weapon);

  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  visual.userData.siegeHalfExtents = { x: size.x * 0.5, y: size.y * 0.5, z: size.z * 0.5 };
  unit.group.add(visual);
  unit.visual = visual;
  unit.ownsVisualResources = true;
  return visual;
}

/**
 * Fallback crowd used while the soldier GLB is loading or if it is unavailable.
 * It remains instanced, so even the fallback can populate the full-scale valley.
 */
export function buildFallbackSiegeCrowd(THREE, scene, attackers, defenders) {
  if (!THREE?.InstancedMesh || !scene?.isObject3D ||
      !Array.isArray(attackers) || !Array.isArray(defenders)) {
    throw new TypeError('Three.js, scene and both army arrays are required for fallback crowd rendering.');
  }

  const root = new THREE.Group();
  root.name = 'SiegeFallbackInstancedCrowd';
  const factions = [
    { faction: 'attacker', units: attackers },
    { faction: 'defender', units: defenders }
  ];

  for (const { faction, units } of factions) {
    if (!units.length) continue;
    const materials = createFactionFallbackMaterials(THREE, faction);
    const parts = [
      {
        name: 'Bodies', geometry: new THREE.CapsuleGeometry(0.22, 0.58, 3, 7),
        material: materials.cloth, position: [0, 0.83, 0], rotation: [0, 0, 0], scale: [1, 1, 1]
      },
      {
        name: 'Heads', geometry: new THREE.SphereGeometry(0.17, 8, 7),
        material: materials.skin, position: [0, 1.47, 0], rotation: [0, 0, 0], scale: [1, 1, 1]
      },
      {
        name: 'Helmets', geometry: new THREE.ConeGeometry(0.2, 0.27, 6),
        material: materials.armor, position: [0, 1.66, 0], rotation: [0, 0, 0], scale: [1, 1, 1]
      },
      {
        name: 'Shields', geometry: new THREE.BoxGeometry(0.4, 0.53, 0.1),
        material: materials.shield, position: [-0.31, 0.8, -0.22], rotation: [0, 0, 0], scale: [1, 1, 1]
      },
      {
        name: 'Weapons', geometry: new THREE.CylinderGeometry(0.025, 0.035, 1.55, 5),
        material: materials.wood, position: [0.33, 1.03, -0.04], rotation: [0, 0, -0.22], scale: [1, 1, 1]
      }
    ];

    for (const part of parts) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, units.length);
      mesh.name = 'SiegeFallback' + part.name + (faction === 'attacker' ? 'Blue' : 'Red');
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      root.add(mesh);
      units.forEach((unit, index) => {
        unit.crowdInstances ||= [];
        const localMatrix = composeCrowdPartMatrix(THREE, part.position, part.rotation, part.scale);
        unit.group.updateMatrix();
        mesh.setMatrixAt(index, unit.group.matrix.clone().multiply(localMatrix));
        unit.crowdInstances.push({ mesh, index, localMatrix });
      });
    }

    createInstancedCrowdShadows(THREE, root, units, faction);
    units.forEach(unit => {
      unit.createDeathVisual = () => createFallbackUnitDeathVisual(THREE, unit, materials);
    });
  }

  scene.add(root);
  return root;
}

/** Synchronize only GPU instance matrices; logical unit transforms remain authoritative. */
const CROWD_MATRIX = new THREE.Matrix4();
export function syncSiegeCrowdUnits(units = []) {
  const dirty = new Set();
  for (const unit of units) {
    if (!unit.alive || unit.crowdHidden) continue;
    if (unit.crowdInstances?.length) {
      unit.group.updateMatrix();
      for (const ref of unit.crowdInstances) {
        const matrix = ref.localMatrix
          ? CROWD_MATRIX.multiplyMatrices(unit.group.matrix, ref.localMatrix)
          : unit.group.matrix;
        ref.mesh.setMatrixAt(ref.index, matrix);
        dirty.add(ref.mesh);
      }
    }
    const shadow = unit.crowdShadow;
    if (shadow && unit._crowdShadowDummy) {
      const dummy = unit._crowdShadowDummy;
      dummy.position.copy(unit.group.position);
      dummy.position.y += 0.024;
      dummy.rotation.set(-Math.PI / 2, 0, unit.group.rotation.y);
      dummy.scale.set(0.76, 0.5, 1);
      dummy.updateMatrix();
      shadow.mesh.setMatrixAt(shadow.index, dummy.matrix);
      dirty.add(shadow.mesh);
    }
  }
  for (const mesh of dirty) mesh.instanceMatrix.needsUpdate = true;
}
/** Hide multiple crowd LOD instances and upload each changed instance buffer once. */
export function hideSiegeCrowdUnits(units = []) {
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const dirty = new Set();
  let hiddenUnits = 0;

  for (const unit of units) {
    if (!unit) continue;
    const refs = [...(unit.crowdInstances || [])];
    if (unit.crowdShadow) refs.push(unit.crowdShadow);
    if (!refs.length) {
      unit.crowdHidden = true;
      continue;
    }
    for (const ref of refs) {
      ref.mesh.setMatrixAt(ref.index, hidden);
      dirty.add(ref.mesh);
    }
    unit.crowdHidden = true;
    hiddenUnits++;
  }

  for (const mesh of dirty) mesh.instanceMatrix.needsUpdate = true;
  return hiddenUnits;
}

/** Hide one crowd LOD instance when its logical soldier becomes a casualty. */
export function hideSiegeCrowdUnit(unit) {
  return hideSiegeCrowdUnits(unit ? [unit] : []) > 0;
}

/** Materialize the high-detail rig only at the instant a crowd soldier dies. */
export function materializeSiegeSoldierForDeath(unit) {
  if (unit?.visual) return unit.visual;
  if (typeof unit?.createDeathVisual !== 'function') return null;
  return unit.createDeathVisual();
}

/** Replace the fallback crowd with a small hero LOD plus GPU-instanced mass ranks. */
export function replaceSiegeTroopsWithSoldierModel(
  THREE, source, attackers, defenders, fallbackCrowd = null,
  detailCenter = { x: 20, z: -10 }
) {
  if (!THREE?.Group || !source?.isObject3D ||
      !Array.isArray(attackers) || !Array.isArray(defenders)) {
    throw new TypeError('Three.js, a loaded soldier scene and both army arrays are required.');
  }

  const templates = {
    attacker: createFactionTemplate(THREE, source, 'attacker'),
    defender: createFactionTemplate(THREE, source, 'defender')
  };
  const allUnits = [
    ...attackers.map(unit => ({ unit, faction: 'attacker' })),
    ...defenders.map(unit => ({ unit, faction: 'defender' }))
  ];
  const livingByFaction = {
    attacker: attackers.filter(unit => unit.alive),
    defender: defenders.filter(unit => unit.alive)
  };
  const livingUnits = [
    ...livingByFaction.attacker.map(unit => ({ unit, faction: 'attacker' })),
    ...livingByFaction.defender.map(unit => ({ unit, faction: 'defender' }))
  ];
  const scene = livingUnits.find(({ unit }) => unit.group?.parent)?.unit.group.parent || null;
  const oldGeometries = new Set();
  const oldMaterials = new Set();

  for (const { unit } of livingUnits) {
    if (!unit?.group?.isObject3D) throw new TypeError('Every living siege unit must have a Three.js group.');
    unit.group.traverse(node => {
      if (!node.isMesh) return;
      if (node.geometry) oldGeometries.add(node.geometry);
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => { if (material) oldMaterials.add(material); });
    });
  }

  for (const { unit, faction } of allUnits) {
    unit.modelFaction = faction;
    if (!unit.alive) {
      // Keep any already-active fallback ragdoll intact if the GLB arrives
      // after the first Fireball has been cast.
      unit.crowdInstances = [];
      unit.crowdShadow = null;
      unit._crowdShadowDummy = null;
      unit.crowdHidden = true;
      unit.createDeathVisual = null;
      continue;
    }
    unit.group.clear();
    unit.visual = null;
    unit.ownsVisualResources = false;
    unit.crowdInstances = [];
    unit.crowdShadow = null;
    unit._crowdShadowDummy = null;
    unit.crowdHidden = false;
    unit.createDeathVisual = null;
  }

  const detailedByFaction = {};
  const crowdByFaction = {};
  for (const faction of ['attacker', 'defender']) {
    const factionUnits = livingByFaction[faction];
    const centerX = Number.isFinite(detailCenter?.x) ? detailCenter.x : 20;
    const centerZ = Number.isFinite(detailCenter?.z) ? detailCenter.z : -10;
    const detailed = [...factionUnits]
      .sort((a, b) => {
        const da = Math.hypot(a.group.position.x - centerX, a.group.position.z - centerZ);
        const db = Math.hypot(b.group.position.x - centerX, b.group.position.z - centerZ);
        return da - db;
      })
      .slice(0, Math.min(SIEGE_DETAILED_SOLDIERS_PER_FACTION, factionUnits.length));
    const detailedSet = new Set(detailed);
    const crowd = factionUnits.filter(unit => !detailedSet.has(unit));
    detailed.forEach(unit => createDetailedUnitVisual(THREE, templates[faction], unit, faction));
    crowd.forEach(unit => {
      unit.createDeathVisual = () => createDetailedUnitVisual(THREE, templates[faction], unit, faction);
    });
    detailedByFaction[faction] = detailed.length;
    crowdByFaction[faction] = crowd.length;
    if (scene) {
      createInstancedCrowdForFaction(THREE, scene, templates[faction], crowd);
      createInstancedCrowdShadows(THREE, scene, factionUnits, faction);
    }
  }

  if (fallbackCrowd?.parent) {
    fallbackCrowd.parent.remove(fallbackCrowd);
    fallbackCrowd.traverse(node => {
      node.geometry?.dispose();
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => material?.dispose?.());
    });
  }
  oldGeometries.forEach(geometry => geometry.dispose());
  oldMaterials.forEach(material => material.dispose());

  return {
    attackers: attackers.length,
    defenders: defenders.length,
    total: allUnits.length,
    detailed: detailedByFaction.attacker + detailedByFaction.defender,
    instanced: crowdByFaction.attacker + crowdByFaction.defender
  };
}
