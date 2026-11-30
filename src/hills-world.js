import * as THREE from 'three';

export const HILLS_WORLD_TARGET = Object.freeze({
  minX: -300,
  maxX: 300,
  minZ: -340,
  maxZ: 65,
  baseY: -16,
  height: 88
});

function finitePositive(value) {
  return Number.isFinite(value) && value > 1e-5;
}

/**
 * Fits the supplied landscape scene to the existing siege-map footprint.
 * The underlying procedural heightfield remains authoritative for gameplay
 * movement and collision until the imported terrain has been visually
 * validated against every formation and battlefield landmark.
 */
export function fitHillsWorldAsset(source, target = HILLS_WORLD_TARGET) {
  if (!source?.isObject3D) {
    throw new TypeError('A Three.js Object3D is required for the hills world asset.');
  }

  source.updateWorldMatrix(true, true);
  const sourceBounds = new THREE.Box3().setFromObject(source);
  if (sourceBounds.isEmpty()) {
    throw new Error('The hills world asset contains no measurable geometry.');
  }

  const size = sourceBounds.getSize(new THREE.Vector3());
  if (!finitePositive(size.x) || !finitePositive(size.z)) {
    throw new Error('The hills world asset must have non-zero horizontal dimensions.');
  }

  const width = target.maxX - target.minX;
  const depth = target.maxZ - target.minZ;
  const height = target.height;
  if (!finitePositive(width) || !finitePositive(depth) || !finitePositive(height)) {
    throw new RangeError('The hills world target bounds are invalid.');
  }

  const sourceCenter = sourceBounds.getCenter(new THREE.Vector3());
  const scaleX = width / size.x;
  const scaleZ = depth / size.z;
  const scaleY = finitePositive(size.y) ? height / size.y : Math.min(scaleX, scaleZ);
  const centerX = (target.minX + target.maxX) * 0.5;
  const centerZ = (target.minZ + target.maxZ) * 0.5;

  const root = new THREE.Group();
  root.name = 'HillsWorldMapAndBattlefield';
  root.add(source);
  root.scale.set(scaleX, scaleY, scaleZ);
  root.position.set(
    centerX - sourceCenter.x * scaleX,
    target.baseY - sourceBounds.min.y * scaleY,
    centerZ - sourceCenter.z * scaleZ
  );

  root.traverse(node => {
    if (!node.isMesh) return;
    node.castShadow = false;
    node.receiveShadow = true;
    node.frustumCulled = true;
    node.userData.hillsWorldStatic = true;
  });
  root.userData.worldAsset = 'new-character/the_hills.glb';
  root.userData.worldRole = 'map-and-battlefield-landscape';
  root.updateMatrixWorld(true);

  return {
    root,
    metrics: {
      sourceSize: { x: size.x, y: size.y, z: size.z },
      appliedScale: { x: scaleX, y: scaleY, z: scaleZ },
      targetBounds: {
        minX: target.minX, maxX: target.maxX,
        minZ: target.minZ, maxZ: target.maxZ,
        baseY: target.baseY, height: target.height
      }
    }
  };
}

export function mountHillsWorldAsset(scene, source, target = HILLS_WORLD_TARGET) {
  if (!scene?.isObject3D) {
    throw new TypeError('A Three.js scene is required to mount the hills world asset.');
  }
  const fitted = fitHillsWorldAsset(source, target);
  scene.add(fitted.root);
  return fitted;
}
