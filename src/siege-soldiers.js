import { clone as cloneSkinnedHierarchy } from 'three/addons/utils/SkeletonUtils.js';

export const SOLDIER_MODEL_HEIGHT = 1.84;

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
  const glslColor = `vec3(${color.r.toFixed(4)}, ${color.g.toFixed(4)}, ${color.b.toFixed(4)})`;

  material.onBeforeCompile = shader => {
    const metalnessChunk = '#include <metalnessmap_fragment>';
    if (!shader?.fragmentShader?.includes(metalnessChunk)) return;

    shader.fragmentShader = shader.fragmentShader.replace(
      metalnessChunk,
      `${metalnessChunk}
float factionArmorMask = smoothstep(0.16, 0.42, metalnessFactor);
vec3 factionArmorTint = mix(vec3(1.0), ${glslColor}, 0.78);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * factionArmorTint, factionArmorMask);`
    );
  };
  material.customProgramCacheKey = () => `siege-faction-armor-${faction}-v1`;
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
    // Bone motion can extend beyond bind-pose bounds; stale frustum bounds
    // would make flailing limbs pop in and out while the camera moves.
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
  return template;
}

/** Replace the temporary low-poly army figures with the supplied static GLB. */
export function replaceSiegeTroopsWithSoldierModel(THREE, source, attackers, defenders) {
  if (!THREE?.Group || !source?.isObject3D || !Array.isArray(attackers) || !Array.isArray(defenders)) {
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
  const oldGeometries = new Set();
  const oldMaterials = new Set();

  for (const { unit } of allUnits) {
    if (!unit?.group?.isObject3D) throw new TypeError('Every siege unit must have a Three.js group.');
    unit.group.traverse(node => {
      if (!node.isMesh) return;
      if (node.geometry) oldGeometries.add(node.geometry);
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => { if (material) oldMaterials.add(material); });
    });
  }

  const shadowGeometry = new THREE.CircleGeometry(0.5, 16);
  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: '#1b2823',
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    toneMapped: false
  });

  for (const { unit, faction } of allUnits) {
    unit.group.clear();

    const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
    shadow.name = 'SoldierGroundShadow';
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.018;
    shadow.scale.set(1.28, 0.82, 1);
    unit.group.add(shadow);

    const model = cloneSkinnedHierarchy(templates[faction]);
    model.name = faction === 'attacker' ? 'BlueFactionSoldierModel' : 'RedFactionSoldierModel';
    const visual = new THREE.Group();
    visual.name = faction === 'attacker' ? 'BlueFactionSoldier' : 'RedFactionSoldier';
    visual.position.y = SOLDIER_MODEL_HEIGHT * 0.5;
    visual.userData.siegePivotHeight = visual.position.y;
    model.position.y -= visual.position.y;
    visual.add(model);
    model.updateMatrixWorld(true);
    const modelSize = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    visual.userData.siegeHalfExtents = {
      x: modelSize.x * 0.5,
      y: modelSize.y * 0.5,
      z: modelSize.z * 0.5
    };
    unit.group.add(visual);
    const siegeBones = {};
    model.traverse(node => {
      if (node.isBone && node.name) siegeBones[canonicalSiegeBoneName(node.name)] = node;
    });
    visual.userData.siegeBones = siegeBones;
    visual.userData.siegeBoneCount = Object.keys(siegeBones).length;
    unit.visual = visual;
    unit.modelFaction = faction;
  }

  oldGeometries.forEach(geometry => geometry.dispose());
  oldMaterials.forEach(material => material.dispose());

  return {
    attackers: attackers.length,
    defenders: defenders.length,
    total: allUnits.length
  };
}
