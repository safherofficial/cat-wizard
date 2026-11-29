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
