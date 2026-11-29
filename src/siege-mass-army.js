import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const MASS_ARMY_DEFAULTS = Object.freeze({
  count: 1_000_000,
  columns: 1_000,
  rows: 1_000,
  visualColumns: 250,
  visualRows: 200,
  minX: -150,
  maxX: 150,
  minZ: -275,
  maxZ: -90
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const ZERO_MATRIX = { elements: new Float32Array(16) };

function buildLowPolyRedSoldierGeometry(THREE) {
  const parts = [
    { geometry: new THREE.CapsuleGeometry(0.18, 0.62, 1, 6), position: [0, 0.55, 0] },
    { geometry: new THREE.SphereGeometry(0.135, 6, 5), position: [0, 1.08, 0] },
    { geometry: new THREE.ConeGeometry(0.17, 0.2, 5), position: [0, 1.25, 0] },
    { geometry: new THREE.BoxGeometry(0.25, 0.4, 0.075), position: [-0.22, 0.56, -0.12] },
    { geometry: new THREE.CylinderGeometry(0.012, 0.018, 0.94, 4), position: [0.24, 0.72, 0], rotation: [0, 0, -0.12] }
  ];
  const object = new (THREE.Object3D)();
  const geometries = [];

  for (const part of parts) {
    object.position.set(...part.position);
    object.rotation.set(...(part.rotation || [0, 0, 0]));
    object.scale.set(1, 1, 1);
    object.updateMatrix();
    part.geometry.applyMatrix4(object.matrix);
    geometries.push(part.geometry);
  }

  const merged = mergeGeometries(geometries, false);
  geometries.forEach(geometry => geometry.dispose());
  if (!merged) throw new Error('Could not combine the low-poly mass-army soldier geometry.');
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

function proxyIndexFor(row, column, rows, columns, visualRows, visualColumns) {
  const proxyRow = Math.min(visualRows - 1, Math.floor(row * visualRows / rows));
  const proxyColumn = Math.min(visualColumns - 1, Math.floor(column * visualColumns / columns));
  return proxyRow * visualColumns + proxyColumn;
}

/**
 * A million-soldier army represented by compact typed arrays and a single
 * low-poly InstancedMesh. No Three.js Object3D is allocated per soldier.
 * Each visible proxy stands for a small local cluster of logical soldiers.
 */
export function createMassSiegeArmy(
  THREE,
  scene,
  {
    count = MASS_ARMY_DEFAULTS.count,
    columns = MASS_ARMY_DEFAULTS.columns,
    rows = Math.ceil(count / columns),
    visualColumns = MASS_ARMY_DEFAULTS.visualColumns,
    visualRows = MASS_ARMY_DEFAULTS.visualRows,
    minX = MASS_ARMY_DEFAULTS.minX,
    maxX = MASS_ARMY_DEFAULTS.maxX,
    minZ = MASS_ARMY_DEFAULTS.minZ,
    maxZ = MASS_ARMY_DEFAULTS.maxZ,
    terrainHeightAt = () => 0
  } = {}
) {
  if (!THREE?.InstancedMesh || !scene?.isObject3D ||
      !Number.isInteger(count) || count < 1 ||
      !Number.isInteger(columns) || columns < 1 ||
      !Number.isInteger(rows) || rows < 1 ||
      !Number.isInteger(visualColumns) || visualColumns < 1 ||
      !Number.isInteger(visualRows) || visualRows < 1 ||
      ![minX, maxX, minZ, maxZ].every(Number.isFinite) ||
      maxX <= minX || maxZ <= minZ || typeof terrainHeightAt !== 'function') {
    throw new TypeError('A valid Three.js scene and mass-army grid configuration are required.');
  }

  const actualRows = Math.min(rows, Math.ceil(count / columns));
  const proxyCount = visualColumns * visualRows;
  const alive = new Uint8Array(count);
  alive.fill(1);
  const proxyAliveCounts = new Uint8Array(proxyCount);
  const stepX = (maxX - minX) / columns;
  const stepZ = (maxZ - minZ) / actualRows;
  const proxyStepX = (maxX - minX) / visualColumns;
  const proxyStepZ = (maxZ - minZ) / visualRows;

  // A single compact pass builds the proxy-to-population occupancy table.
  for (let index = 0; index < count; index++) {
    const row = Math.floor(index / columns);
    const column = index - row * columns;
    const proxyIndex = proxyIndexFor(
      row, column, actualRows, columns, visualRows, visualColumns
    );
    proxyAliveCounts[proxyIndex]++;
  }

  const geometry = buildLowPolyRedSoldierGeometry(THREE);
  const material = new THREE.MeshStandardMaterial({
    color: '#a8443d',
    roughness: 0.92,
    metalness: 0.08,
    flatShading: true
  });
  const mesh = new THREE.InstancedMesh(geometry, material, proxyCount);
  mesh.name = 'SiegeMassArmyRed';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

  const dummy = new THREE.Object3D();
  for (let row = 0; row < visualRows; row++) {
    const z = minZ + (row + 0.5) * proxyStepZ;
    for (let column = 0; column < visualColumns; column++) {
      const index = row * visualColumns + column;
      const x = minX + (column + 0.5) * proxyStepX;
      const terrainY = terrainHeightAt(x, z);
      const variation = Math.sin((index + 1) * 12.9898) * 0.035;
      dummy.position.set(x, terrainY, z);
      dummy.rotation.set(0, Math.PI + variation, 0);
      dummy.scale.set(2.05 + variation, 1.28, 1.62 + variation);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  scene.add(mesh);

  // This invisible volume lets the aiming ray pick the army without raycasting
  // tens of thousands of instances.
  const aimCollider = new THREE.Mesh(
    new THREE.BoxGeometry(maxX - minX, 70, maxZ - minZ),
    new THREE.MeshBasicMaterial({
      color: '#ffffff',
      colorWrite: false,
      transparent: true,
      opacity: 0,
      depthWrite: false
    })
  );
  aimCollider.name = 'SiegeMassArmyAimCollider';
  aimCollider.position.set((minX + maxX) * 0.5, 35, (minZ + maxZ) * 0.5);
  aimCollider.frustumCulled = false;
  aimCollider.userData.siegeMassArmy = null;
  scene.add(aimCollider);

  const army = {
    isMassArmy: true,
    faction: 'defender',
    length: count,
    aliveCount: count,
    alive,
    proxyAliveCounts,
    visualSampleCount: proxyCount,
    mesh,
    aimCollider,
    columns,
    rows: actualRows,
    visualColumns,
    visualRows,
    stepX,
    stepZ,
    bounds: { minX, maxX, minZ, maxZ },
    terrainHeightAt,
    lastBlastStats: { casualties: 0, proxiesRemoved: 0, aliveCount: count },
    applyBlast(point, radius, directTarget = null) {
      this.lastBlastStats = { casualties: 0, proxiesRemoved: 0, aliveCount: this.aliveCount };
      if (!point || ![point.x, point.y, point.z, radius].every(Number.isFinite) || radius <= 0) {
        return this.lastBlastStats;
      }

      const reach = radius + 0.24;
      const minColumn = clamp(Math.floor((point.x - reach - minX) / stepX), 0, columns - 1);
      const maxColumn = clamp(Math.floor((point.x + reach - minX) / stepX), 0, columns - 1);
      const minRow = clamp(Math.floor((point.z - reach - minZ) / stepZ), 0, actualRows - 1);
      const maxRow = clamp(Math.floor((point.z + reach - minZ) / stepZ), 0, actualRows - 1);
      const hidden = new (THREE.Matrix4)().makeScale(0, 0, 0);
      let changedProxies = false;

      for (let row = minRow; row <= maxRow; row++) {
        const z = minZ + (row + 0.5) * stepZ;
        const dz = z - point.z;
        for (let column = minColumn; column <= maxColumn; column++) {
          const index = row * columns + column;
          if (index >= count || this.alive[index] === 0) continue;
          const x = minX + (column + 0.5) * stepX;
          const dx = x - point.x;
          if (dx * dx + dz * dz > reach * reach) continue;

          const groundY = terrainHeightAt(x, z);
          const vertical = Math.max(0, Math.abs(groundY + 0.88 - point.y) - 0.65);
          const distance = Math.hypot(dx, dz, vertical * 0.72);
          if (distance > reach) continue;

          this.alive[index] = 0;
          this.aliveCount--;
          this.lastBlastStats.casualties++;
          const proxyIndex = proxyIndexFor(
            row, column, actualRows, columns, visualRows, visualColumns
          );
          if (this.proxyAliveCounts[proxyIndex] > 0) {
            this.proxyAliveCounts[proxyIndex]--;
            if (this.proxyAliveCounts[proxyIndex] === 0) {
              mesh.setMatrixAt(proxyIndex, hidden);
              this.lastBlastStats.proxiesRemoved++;
              changedProxies = true;
            }
          }
        }
      }

      if (changedProxies) {
        if (mesh.instanceMatrix.usage !== THREE.DynamicDrawUsage) {
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }
      this.lastBlastStats.aliveCount = this.aliveCount;
      this.lastBlastStats.directHit = directTarget === this;
      return this.lastBlastStats;
    },
    intersectSegment(start, end, projectileRadius = 0) {
      if (!start || !end) return null;
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const dz = end.z - start.z;
      let tMin = 0;
      let tMax = 1;

      for (const [origin, delta, min, max] of [
        [start.x, dx, minX - projectileRadius, maxX + projectileRadius],
        [start.z, dz, minZ - projectileRadius, maxZ + projectileRadius]
      ]) {
        if (Math.abs(delta) < 1e-8) {
          if (origin < min || origin > max) return null;
          continue;
        }
        let first = (min - origin) / delta;
        let last = (max - origin) / delta;
        if (first > last) [first, last] = [last, first];
        tMin = Math.max(tMin, first);
        tMax = Math.min(tMax, last);
        if (tMin > tMax) return null;
      }

      const segmentLength = Math.hypot(dx, dy, dz);
      const steps = Math.max(1, Math.min(64, Math.ceil((tMax - tMin) * segmentLength / 0.8)));
      for (let step = 0; step <= steps; step++) {
        const t = tMin + (tMax - tMin) * step / steps;
        const x = start.x + dx * t;
        const y = start.y + dy * t;
        const z = start.z + dz * t;
        const groundY = terrainHeightAt(x, z);
        if (y >= groundY - projectileRadius && y <= groundY + 1.84 + projectileRadius) {
          return {
            t,
            point: { x, y, z },
            collider: {
              target: this,
              center: { x, y: groundY + 0.92, z },
              radius: 0.92
            }
          };
        }
      }
      return null;
    },
    getSilhouetteSamples() {
      const samples = [];
      const sampleXs = [-0.28, 0, 0.28].map(ratio => (minX + maxX) * 0.5 + ratio * (maxX - minX));
      const sampleZs = [0.08, 0.46, 0.84].map(ratio => minZ + (maxZ - minZ) * ratio);
      for (const z of sampleZs) {
        for (const x of sampleXs) {
          samples.push({ x, y: terrainHeightAt(x, z) + 1.42, z });
        }
      }
      return samples;
    },
    dispose() {
      scene.remove(mesh);
      scene.remove(aimCollider);
      geometry.dispose();
      material.dispose();
      aimCollider.geometry.dispose();
      aimCollider.material.dispose();
      this.alive.fill(0);
      this.proxyAliveCounts.fill(0);
      this.aliveCount = 0;
    }
  };

  aimCollider.userData.siegeMassArmy = army;
  return army;
}
