import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Merge a static structure's direct child meshes by material. Every source
 * mesh is baked into the parent-local coordinate space before merging, so
 * section-level transforms, health, projectile colliders and destruction stay
 * independent while a section costs only one draw call per material.
 *
 * This is intentionally limited to static structural groups. Animated rigs,
 * instanced armies and runtime debris never pass through this helper.
 */
export function mergeStaticChildMeshes(root, { name = 'MergedStaticGeometry' } = {}) {
  if (!root?.isObject3D || !Array.isArray(root.children)) {
    throw new TypeError('A Three.js Object3D is required for static mesh batching.');
  }

  const sourceMeshes = root.children.filter(node =>
    node.isMesh &&
    !node.isSkinnedMesh &&
    !node.isInstancedMesh &&
    node.geometry?.attributes?.position &&
    node.material &&
    !Array.isArray(node.material)
  );
  if (sourceMeshes.length < 2) return { sourceMeshes: sourceMeshes.length, batches: sourceMeshes.length };

  const byMaterial = new Map();
  for (const mesh of sourceMeshes) {
    if (!byMaterial.has(mesh.material)) byMaterial.set(mesh.material, []);
    byMaterial.get(mesh.material).push(mesh);
  }

  const replacements = [];
  for (const [material, meshes] of byMaterial) {
    if (meshes.length === 1) {
      replacements.push({ source: meshes, mesh: meshes[0] });
      continue;
    }

    const transformed = [];
    try {
      for (const mesh of meshes) {
        mesh.updateMatrix();
        const geometry = mesh.geometry.clone();
        geometry.applyMatrix4(mesh.matrix);
        geometry.clearGroups();
        transformed.push(geometry);
      }

      const merged = mergeGeometries(transformed, false);
      if (!merged) throw new Error('Static geometries do not share a compatible vertex layout.');
      merged.computeBoundingBox();
      merged.computeBoundingSphere();

      const batch = new meshes[0].constructor(merged, material);
      batch.name = name + '_' + replacements.length;
      batch.castShadow = meshes.some(mesh => mesh.castShadow);
      batch.receiveShadow = meshes.some(mesh => mesh.receiveShadow);
      batch.frustumCulled = true;
      replacements.push({ source: meshes, mesh: batch });
    } catch (error) {
      // A section that contains an unsupported vertex layout remains intact;
      // an optimization must never prevent the structure or collision setup.
      replacements.forEach(entry => {
        if (entry.source.length > 1) entry.mesh.geometry.dispose();
      });
      return {
        sourceMeshes: sourceMeshes.length,
        batches: sourceMeshes.length,
        mergeFailed: true,
        reason: error instanceof Error ? error.message : String(error)
      };
    } finally {
      transformed.forEach(geometry => geometry.dispose());
    }
  }

  // Build every merged batch before touching the original hierarchy. If a
  // geometry signature is incompatible, callers retain their original meshes.
  for (const mesh of sourceMeshes) root.remove(mesh);
  for (const entry of replacements) {
    if (entry.source.length > 1) {
      entry.source.forEach(mesh => mesh.geometry.dispose());
    }
    root.add(entry.mesh);
  }

  return {
    sourceMeshes: sourceMeshes.length,
    batches: replacements.length,
    reducedDrawCalls: sourceMeshes.length - replacements.length
  };
}
