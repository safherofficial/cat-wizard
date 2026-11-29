/**
 * Skinned meshes deform after their initial bounding volume is established.
 * Three.js may otherwise cull an animated accessory using stale bind-pose
 * bounds, making the hat disappear at specific camera angles.
 *
 * The character has very few skinned sub-meshes, so rendering them without
 * frustum culling is a safer trade-off than allowing visible parts to vanish.
 * Rigid bone-parented props keep their normal frustum-culling behavior.
 */
export function disableSkinnedMeshFrustumCulling(root) {
  if (!root || typeof root.traverse !== 'function') {
    throw new TypeError('A traversable character root is required.');
  }

  let disabledCount = 0;
  root.traverse(node => {
    if (!node?.isSkinnedMesh) return;
    node.frustumCulled = false;
    disabledCount += 1;
  });

  return disabledCount;
}

/**
 * The imported FBX material has no alpha channel, but its exported glTF
 * material is incorrectly marked BLEND. With depthWrite disabled, transparent
 * object sorting can draw the spherical Head over the Hat from some camera
 * angles. Force the character's genuinely opaque materials back to the depth
 * buffer so camera angle cannot change which surface wins.
 */
export function forceOpaqueCharacterMaterials(root) {
  if (!root || typeof root.traverse !== 'function') {
    throw new TypeError('A traversable character root is required.');
  }

  const materials = new Set();
  root.traverse(node => {
    if (!node?.isMesh || !node.material) return;
    const attached = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of attached) {
      if (material) materials.add(material);
    }
  });

  for (const material of materials) {
    material.transparent = false;
    material.opacity = 1;
    material.depthWrite = true;
    material.alphaTest = 0;
    material.needsUpdate = true;
  }

  return materials.size;
}
