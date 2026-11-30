import * as THREE from 'three';

const VALID_AXES = new Set(['x', 'y', 'z']);
const VALID_PIVOTS = new Set(['center', 'bottom']);

function isPositiveFinite(value) {
  return Number.isFinite(value) && value > 1e-6;
}

/**
 * Normalize a static GLB prop to a predictable first-person display size.
 * The staff uses a bottom pivot so its grip/base remains at the mount point;
 * the open spellbook uses a centered pivot to keep its pages around the hand.
 */
export function fitFirstPersonGearModel(source, {
  axis = 'y',
  targetSize = 1,
  pivot = 'center',
  name = 'FirstPersonGearModel'
} = {}) {
  if (!source?.isObject3D) {
    throw new TypeError('A Three.js Object3D is required for a first-person gear model.');
  }
  if (!VALID_AXES.has(axis)) throw new RangeError('The gear fit axis must be x, y or z.');
  if (!VALID_PIVOTS.has(pivot)) throw new RangeError('The gear pivot must be center or bottom.');
  if (!isPositiveFinite(targetSize)) throw new RangeError('The target gear size must be a positive finite number.');

  source.updateWorldMatrix(true, true);
  const sourceBounds = new THREE.Box3().setFromObject(source);
  if (sourceBounds.isEmpty()) throw new Error('The gear model contains no measurable geometry.');

  const size = sourceBounds.getSize(new THREE.Vector3());
  const axisSize = size[axis];
  if (!isPositiveFinite(axisSize)) {
    throw new Error('The gear model has no measurable extent along its fit axis.');
  }

  const scale = targetSize / axisSize;
  const center = sourceBounds.getCenter(new THREE.Vector3());
  const root = new THREE.Group();
  root.name = name;
  root.add(source);
  root.scale.setScalar(scale);

  root.position.set(
    -center.x * scale,
    (pivot === 'bottom' ? -sourceBounds.min.y : -center.y) * scale,
    -center.z * scale
  );

  root.traverse(node => {
    if (!node.isMesh) return;
    node.castShadow = false;
    node.receiveShadow = false;
    node.frustumCulled = true;
    node.userData.firstPersonGear = true;
    if (node.geometry && !node.geometry.boundingSphere) node.geometry.computeBoundingSphere();
  });
  root.userData.firstPersonGear = true;
  root.updateMatrixWorld(true);

  const normalizedBounds = new THREE.Box3().setFromObject(root);
  return {
    root,
    metrics: {
      sourceSize: { x: size.x, y: size.y, z: size.z },
      fitAxis: axis,
      targetSize,
      appliedScale: scale,
      pivot,
      normalizedSize: normalizedBounds.getSize(new THREE.Vector3()).toArray(),
      normalizedBounds: {
        min: normalizedBounds.min.toArray(),
        max: normalizedBounds.max.toArray()
      }
    }
  };
}
