const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const LIGHT_LAYOUT = Object.freeze([
  { id: 'core', parts: ['head', 'torso'] },
  { id: 'arms', parts: ['upper-arm.L', 'forearm.L', 'upper-arm.R', 'forearm.R'] },
  { id: 'legs', parts: ['thigh.L', 'lower-leg.L', 'thigh.R', 'lower-leg.R'] }
]);

const MEDIUM_LAYOUT = Object.freeze([
  { id: 'head', parts: ['head'] },
  { id: 'torso', parts: ['torso'] },
  { id: 'left-arm', parts: ['upper-arm.L', 'forearm.L'] },
  { id: 'right-arm', parts: ['upper-arm.R', 'forearm.R'] },
  { id: 'left-leg', parts: ['thigh.L', 'lower-leg.L'] },
  { id: 'right-leg', parts: ['thigh.R', 'lower-leg.R'] }
]);

const HEAVY_LAYOUT = Object.freeze([
  { id: 'head', parts: ['head'] },
  { id: 'torso', parts: ['torso'] },
  { id: 'upper-arm.L', parts: ['upper-arm.L'] },
  { id: 'forearm.L', parts: ['forearm.L'] },
  { id: 'upper-arm.R', parts: ['upper-arm.R'] },
  { id: 'forearm.R', parts: ['forearm.R'] },
  { id: 'thigh.L', parts: ['thigh.L'] },
  { id: 'lower-leg.L', parts: ['lower-leg.L'] },
  { id: 'thigh.R', parts: ['thigh.R'] },
  { id: 'lower-leg.R', parts: ['lower-leg.R'] }
]);

/** Select how finely a soldier breaks apart from the actual blast damage. */
export function getSoldierDismembermentLayout(severity) {
  const value = clamp(Number.isFinite(severity) ? severity : 0, 0, 1);
  if (value < 0.46) return { tier: 'light', chunks: LIGHT_LAYOUT };
  if (value < 0.78) return { tier: 'medium', chunks: MEDIUM_LAYOUT };
  return { tier: 'heavy', chunks: HEAVY_LAYOUT };
}

/** Resolve each rig bone to a body section while preserving left/right identity. */
export function soldierFragmentPartForBone(name) {
  const canonical = String(name || '').replace(
    /^(clavicle|upper_arm|forearm|hand|thigh|shin|foot)([LR])$/,
    '$1.$2'
  );
  const sideMatch = canonical.match(/\.([LR])$/);
  const side = sideMatch?.[1] || null;
  const base = canonical.replace(/\.[LR]$/, '');

  if (base === 'head' || base === 'neck') return 'head';
  if (base === 'pelvis' || base === 'spine' || base === 'chest') return 'torso';
  if (base === 'clavicle' || base === 'upper_arm') return side ? 'upper-arm.' + side : 'torso';
  if (base === 'forearm' || base === 'hand') return side ? 'forearm.' + side : 'torso';
  if (base === 'thigh') return side ? 'thigh.' + side : 'torso';
  if (base === 'shin' || base === 'foot') return side ? 'lower-leg.' + side : 'torso';
  return 'torso';
}

function faceMaterialIndex(geometry, elementOffset) {
  for (const group of geometry.groups || []) {
    if (elementOffset >= group.start && elementOffset < group.start + group.count) {
      return group.materialIndex || 0;
    }
  }
  return 0;
}

function deterministicRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function getSeverity(damage) {
  if (Number.isFinite(damage)) return clamp(damage, 0, 1);
  if (Number.isFinite(damage?.severity)) return clamp(damage.severity, 0, 1);
  if (Number.isFinite(damage?.amount)) return clamp(damage.amount / 138, 0, 1);
  return 0.5;
}

/**
 * Freeze the current skinned pose into anatomical chunks and return ballistic
 * debris records. The source soldier is left untouched; the caller swaps it
 * out only after a valid set of fragments has been built.
 */
export function createSiegeSoldierFragments(THREE, unit, damage, impact) {
  const root = unit?.visual || unit?.group;
  if (!THREE?.Group || !THREE?.Vector3 || !root || !impact ||
      ![impact.x, impact.y, impact.z].every(Number.isFinite)) return null;

  const severity = getSeverity(damage);
  const layout = getSoldierDismembermentLayout(severity);
  const partToChunk = new Map();
  for (const chunk of layout.chunks) {
    for (const part of chunk.parts) partToChunk.set(part, chunk.id);
  }

  // Refresh the complete hierarchy first: updating only the visual child can
  // leave a stale parent matrix when the soldier group moved earlier this frame.
  unit.group?.updateMatrixWorld?.(true);
  root.updateMatrixWorld(true);
  const chunks = new Map(layout.chunks.map(chunk => [chunk.id, {
    entries: [],
    allPositions: []
  }]));
  let sourceTriangleCount = 0;

  root.traverse(mesh => {
    if (!mesh.isSkinnedMesh || !mesh.geometry?.attributes?.position ||
        !mesh.geometry.attributes.skinIndex || !mesh.geometry.attributes.skinWeight ||
        typeof mesh.applyBoneTransform !== 'function') return;

    mesh.skeleton?.update();
    const geometry = mesh.geometry;
    const positions = geometry.attributes.position;
    const skinIndices = geometry.attributes.skinIndex;
    const skinWeights = geometry.attributes.skinWeight;
    const index = geometry.index;
    const uv = geometry.attributes.uv;
    const uv1 = geometry.attributes.uv1;
    const color = geometry.attributes.color;
    const elementCount = index ? index.count : positions.count;
    const triangleCount = Math.floor(elementCount / 3);
    const buckets = new Map();

    for (let face = 0; face < triangleCount; face++) {
      const vertexIndices = [];
      const partWeights = new Map();
      for (let corner = 0; corner < 3; corner++) {
        const element = face * 3 + corner;
        const vertexIndex = index ? index.getX(element) : element;
        vertexIndices.push(vertexIndex);
        for (let influence = 0; influence < 4; influence++) {
          const weight = skinWeights.getComponent(vertexIndex, influence);
          if (weight <= 0.0001) continue;
          const boneIndex = skinIndices.getComponent(vertexIndex, influence);
          const boneName = mesh.skeleton?.bones?.[boneIndex]?.name;
          const part = soldierFragmentPartForBone(boneName);
          partWeights.set(part, (partWeights.get(part) || 0) + weight);
        }
      }

      let dominantPart = 'torso';
      let dominantWeight = -1;
      for (const [part, weight] of partWeights) {
        if (weight > dominantWeight) {
          dominantPart = part;
          dominantWeight = weight;
        }
      }
      const chunkId = partToChunk.get(dominantPart) || partToChunk.get('torso') || layout.chunks[0].id;
      const materialIndex = faceMaterialIndex(geometry, face * 3);
      let bucket = buckets.get(chunkId + ':' + materialIndex);
      if (!bucket) {
        const sourceMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        bucket = {
          chunkId,
          material: sourceMaterials[materialIndex] || sourceMaterials[0],
          positions: [],
          vertexMap: new Map(),
          indices: [],
          uv: [],
          uv1: [],
          color: []
        };
        buckets.set(chunkId + ':' + materialIndex, bucket);
      }

      for (const vertexIndex of vertexIndices) {
        let outputIndex = bucket.vertexMap.get(vertexIndex);
        if (outputIndex === undefined) {
          outputIndex = bucket.positions.length / 3;
          bucket.vertexMap.set(vertexIndex, outputIndex);
          const worldPosition = new THREE.Vector3().fromBufferAttribute(positions, vertexIndex);
          mesh.applyBoneTransform(vertexIndex, worldPosition);
          mesh.localToWorld(worldPosition);
          bucket.positions.push(worldPosition.x, worldPosition.y, worldPosition.z);
          chunks.get(chunkId).allPositions.push(worldPosition.x, worldPosition.y, worldPosition.z);

          if (uv) bucket.uv.push(uv.getX(vertexIndex), uv.getY(vertexIndex));
          if (uv1) bucket.uv1.push(uv1.getX(vertexIndex), uv1.getY(vertexIndex));
          if (color) {
            for (let component = 0; component < color.itemSize; component++) {
              bucket.color.push(color.getComponent(vertexIndex, component));
            }
          }
        }
        bucket.indices.push(outputIndex);
      }
      sourceTriangleCount++;
    }

    for (const bucket of buckets.values()) {
      chunks.get(bucket.chunkId).entries.push(bucket);
    }
  });

  if (sourceTriangleCount < 12) return null;

  const seedText = String(unit.id || unit.group?.name || 'soldier');
  let seed = 2166136261;
  for (let index = 0; index < seedText.length; index++) {
    seed ^= seedText.charCodeAt(index);
    seed = Math.imul(seed, 16777619);
  }
  const random = deterministicRandom(seed);
  const fragments = [];

  for (const chunk of layout.chunks) {
    const data = chunks.get(chunk.id);
    if (!data?.entries.length || data.allPositions.length < 9) continue;

    const center = new THREE.Vector3();
    const vertexCount = data.allPositions.length / 3;
    for (let index = 0; index < data.allPositions.length; index += 3) {
      center.x += data.allPositions[index];
      center.y += data.allPositions[index + 1];
      center.z += data.allPositions[index + 2];
    }
    center.multiplyScalar(1 / vertexCount);

    const object = new THREE.Group();
    object.name = 'FireballSoldierFragment_' + chunk.id;
    object.position.copy(center);
    object.userData.siegeFragment = true;

    for (const entry of data.entries) {
      const fragmentGeometry = new THREE.BufferGeometry();
      const localPositions = entry.positions.slice();
      for (let index = 0; index < localPositions.length; index += 3) {
        localPositions[index] -= center.x;
        localPositions[index + 1] -= center.y;
        localPositions[index + 2] -= center.z;
      }
      fragmentGeometry.setAttribute('position', new THREE.Float32BufferAttribute(localPositions, 3));
      fragmentGeometry.setIndex(entry.indices);
      if (entry.uv.length) fragmentGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(entry.uv, 2));
      if (entry.uv1.length) fragmentGeometry.setAttribute('uv1', new THREE.Float32BufferAttribute(entry.uv1, 2));
      if (entry.color.length) {
        const itemSize = entry.color.length / (entry.positions.length / 3);
        fragmentGeometry.setAttribute('color', new THREE.Float32BufferAttribute(entry.color, itemSize));
      }
      fragmentGeometry.computeVertexNormals();
      fragmentGeometry.computeBoundingSphere();

      const material = entry.material?.clone?.() || new THREE.MeshStandardMaterial({
        color: '#b6a58e',
        roughness: 0.92,
        flatShading: true
      });
      const mesh = new THREE.Mesh(fragmentGeometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      object.add(mesh);
    }

    const dx = center.x - impact.x;
    const dz = center.z - impact.z;
    const distance = Math.hypot(dx, dz);
    const angle = distance > 0.001 ? Math.atan2(dz, dx) : random() * Math.PI * 2;
    const nx = Math.cos(angle);
    const nz = Math.sin(angle);
    const tangent = random() * 2 - 1;
    const radialSpeed = 2.8 + severity * 6.8;
    const outwardJitter = 0.84 + random() * 0.32;
    const velocity = new THREE.Vector3(
      (nx * radialSpeed - nz * tangent * 2.2) * outwardJitter,
      12.2 + severity * 2.5 + random() * 0.9,
      (nz * radialSpeed + nx * tangent * 2.2) * outwardJitter
    );
    fragments.push({
      object,
      v: velocity,
      spin: new THREE.Vector3(
        (random() - 0.5) * (5 + severity * 8),
        (random() - 0.5) * (4 + severity * 7),
        (random() - 0.5) * (5 + severity * 8)
      ),
      age: 0,
      duration: 2.4 + severity * 0.9 + random() * 0.35,
      gravity: 17.5,
      groundRadius: 0.12,
      bounces: 0,
      siegeFragment: true
    });
  }

  if (fragments.length < Math.min(2, layout.chunks.length)) {
    fragments.forEach(fragment => {
      fragment.object.traverse(node => {
        node.geometry?.dispose();
        node.material?.dispose?.();
      });
    });
    return null;
  }

  return { tier: layout.tier, severity, fragments };
}
