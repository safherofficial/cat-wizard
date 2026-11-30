import * as THREE from 'three';

export const HILLS_WORLD_TARGET = Object.freeze({
  minX: -300,
  maxX: 300,
  minZ: -340,
  maxZ: 65,
  baseY: -16,
  height: 88
});

const SURFACE_GRID_STEP = 2.5;
export const HILLS_WIZARD_EYE_HEIGHT = 1.9;
export const HILLS_BATTLE_CAMERA = Object.freeze({
  fov: 78,
  targetLocalZ: -76,
  targetHeightOffset: 1.35
});
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finitePositive = value => Number.isFinite(value) && value > 1e-5;

/**
 * Fit the supplied world asset to the established metric battle footprint.
 * This only transforms the original GLB; it never creates replacement ground.
 */
export function fitHillsWorldAsset(source, target = HILLS_WORLD_TARGET) {
  if (!source?.isObject3D) {
    throw new TypeError('A Three.js Object3D is required for the hills world asset.');
  }

  source.updateWorldMatrix(true, true);
  const sourceBounds = new THREE.Box3().setFromObject(source);
  if (sourceBounds.isEmpty()) throw new Error('The hills world asset contains no measurable geometry.');

  const size = sourceBounds.getSize(new THREE.Vector3());
  if (!finitePositive(size.x) || !finitePositive(size.z)) {
    throw new Error('The hills world asset must have non-zero horizontal dimensions.');
  }

  const width = target.maxX - target.minX;
  const depth = target.maxZ - target.minZ;
  const height = target.height;
  if (![width, depth, height].every(finitePositive)) {
    throw new RangeError('The hills world target bounds are invalid.');
  }

  const center = sourceBounds.getCenter(new THREE.Vector3());
  const scaleX = width / size.x;
  const scaleZ = depth / size.z;
  const scaleY = finitePositive(size.y) ? height / size.y : Math.min(scaleX, scaleZ);
  const root = new THREE.Group();
  root.name = 'TheHills_OnlyWorldMap';
  root.add(source);
  root.scale.set(scaleX, scaleY, scaleZ);
  root.position.set(
    (target.minX + target.maxX) * .5 - center.x * scaleX,
    target.baseY - sourceBounds.min.y * scaleY,
    (target.minZ + target.maxZ) * .5 - center.z * scaleZ
  );

  root.traverse(node => {
    if (!node.isMesh) return;
    node.castShadow = false;
    node.receiveShadow = true;
    node.frustumCulled = true;
    node.userData.hillsWorldStatic = true;
  });
  root.userData.worldAsset = 'new-character/the_hills.glb';
  root.userData.worldRole = 'only-map-and-battlefield-landscape';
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

function worldBoundsForMesh(mesh) {
  mesh.geometry.computeBoundingBox();
  const bounds = new THREE.Box3().setFromObject(mesh);
  const size = bounds.getSize(new THREE.Vector3());
  return { mesh, bounds, size, area: size.x * size.z };
}

function worldVertex(position, index, matrix, target) {
  return target.fromBufferAttribute(position, index).applyMatrix4(matrix);
}

function rasterizeTriangle(heights, columns, rows, bounds, step, a, b, c) {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const acx = c.x - a.x;
  const acz = c.z - a.z;
  const normalY = abz * acx - abx * acz;
  const normalX = (b.y - a.y) * acz - abz * (c.y - a.y);
  const normalZ = abx * (c.y - a.y) - (b.y - a.y) * acx;
  const normalLength = Math.hypot(normalX, normalY, normalZ);

  // Exclude cliff walls and vertical props from the walkable surface.
  if (normalLength < 1e-8 || Math.abs(normalY) / normalLength < .055) return;

  const denominator = (b.z - c.z) * (a.x - c.x) +
    (c.x - b.x) * (a.z - c.z);
  if (Math.abs(denominator) < 1e-8) return;

  const minX = Math.min(a.x, b.x, c.x);
  const maxX = Math.max(a.x, b.x, c.x);
  const minZ = Math.min(a.z, b.z, c.z);
  const maxZ = Math.max(a.z, b.z, c.z);
  const columnMin = clamp(Math.ceil((minX - bounds.minX) / step - 1e-7), 0, columns - 1);
  const columnMax = clamp(Math.floor((maxX - bounds.minX) / step + 1e-7), 0, columns - 1);
  const rowMin = clamp(Math.ceil((minZ - bounds.minZ) / step - 1e-7), 0, rows - 1);
  const rowMax = clamp(Math.floor((maxZ - bounds.minZ) / step + 1e-7), 0, rows - 1);
  if (columnMin > columnMax || rowMin > rowMax) return;

  for (let row = rowMin; row <= rowMax; row++) {
    const z = bounds.minZ + row * step;
    for (let column = columnMin; column <= columnMax; column++) {
      const x = bounds.minX + column * step;
      const weightA = (
        (b.z - c.z) * (x - c.x) +
        (c.x - b.x) * (z - c.z)
      ) / denominator;
      const weightB = (
        (c.z - a.z) * (x - c.x) +
        (a.x - c.x) * (z - c.z)
      ) / denominator;
      const weightC = 1 - weightA - weightB;
      if (weightA < -1e-5 || weightB < -1e-5 || weightC < -1e-5) continue;

      const y = weightA * a.y + weightB * b.y + weightC * c.y;
      const index = row * columns + column;
      // The upper walkable face wins when a GLB contains overlapping terrain.
      if (!Number.isFinite(heights[index]) || y > heights[index]) heights[index] = y;
    }
  }
}

/**
 * Read a walkable heightfield from the original GLB triangles. It is a compact
 * gameplay query structure only: the rendered ground remains the GLB meshes.
 */
export function buildHillsWorldSurface(root, target = HILLS_WORLD_TARGET, step = SURFACE_GRID_STEP) {
  if (!root?.isObject3D) throw new TypeError('A fitted hills-world Object3D is required.');
  if (!finitePositive(step)) throw new RangeError('The hills surface grid step must be positive.');
  root.updateMatrixWorld(true);

  const entries = [];
  root.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes?.position) return;
    const entry = worldBoundsForMesh(node);
    if (entry.size.x > 0 && entry.size.z > 0) entries.push(entry);
  });
  if (!entries.length) throw new Error('The hills GLB has no usable landscape meshes.');

  const largestArea = Math.max(...entries.map(entry => entry.area));
  // Terrain is the broad continuous geometry. Small buildings, props and
  // decorative rocks are intentionally excluded from the walkable surface.
  let terrainEntries = entries.filter(entry =>
    entry.size.x >= 20 &&
    entry.size.z >= 20 &&
    entry.area >= Math.max(800, largestArea * .015)
  );
  if (!terrainEntries.length) {
    terrainEntries = entries
      .filter(entry => entry.area >= largestArea * .45)
      .sort((a, b) => b.area - a.area)
      .slice(0, 3);
  }
  if (!terrainEntries.length) throw new Error('The Hills GLB has no broad terrain mesh suitable for grounding troops.');

  // A non-rendered, double-sided copy lets gameplay query the exact original
  // GLB triangles. This prevents a camera or foot from dipping below a steep
  // ridge because of the coarser navigation heightfield interpolation.
  const exactQueryMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const exactQueryMeshes = terrainEntries.map(({ mesh }) => {
    const queryMesh = new THREE.Mesh(mesh.geometry, exactQueryMaterial);
    queryMesh.matrixAutoUpdate = false;
    queryMesh.matrix.copy(mesh.matrixWorld);
    queryMesh.matrixWorld.copy(mesh.matrixWorld);
    queryMesh.matrixWorldNeedsUpdate = false;
    return queryMesh;
  });
  const exactRaycaster = new THREE.Raycaster();
  const exactRayHits = [];
  const exactRayOriginHeight = target.baseY + target.height + 100;
  const exactRayDistance = target.height + 220;

  const bounds = {
    minX: target.minX, maxX: target.maxX,
    minZ: target.minZ, maxZ: target.maxZ
  };
  const columns = Math.floor((bounds.maxX - bounds.minX) / step) + 1;
  const rows = Math.floor((bounds.maxZ - bounds.minZ) / step) + 1;
  const heights = new Float32Array(columns * rows);
  heights.fill(Number.NaN);

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  let triangleCount = 0;

  for (const { mesh } of terrainEntries) {
    const geometry = mesh.geometry;
    const position = geometry.attributes.position;
    const index = geometry.index;
    const start = Math.max(0, geometry.drawRange.start || 0);
    const available = index ? index.count : position.count;
    const count = Number.isFinite(geometry.drawRange.count)
      ? Math.min(geometry.drawRange.count, available - start)
      : available - start;
    const end = start + count - (count % 3);

    for (let offset = start; offset < end; offset += 3) {
      const ia = index ? index.getX(offset) : offset;
      const ib = index ? index.getX(offset + 1) : offset + 1;
      const ic = index ? index.getX(offset + 2) : offset + 2;
      worldVertex(position, ia, mesh.matrixWorld, va);
      worldVertex(position, ib, mesh.matrixWorld, vb);
      worldVertex(position, ic, mesh.matrixWorld, vc);

      if (
        Math.max(va.x, vb.x, vc.x) < bounds.minX ||
        Math.min(va.x, vb.x, vc.x) > bounds.maxX ||
        Math.max(va.z, vb.z, vc.z) < bounds.minZ ||
        Math.min(va.z, vb.z, vc.z) > bounds.maxZ
      ) continue;

      rasterizeTriangle(heights, columns, rows, bounds, step, va, vb, vc);
      triangleCount++;
    }
  }

  const validSamples = heights.reduce(
    (count, value) => count + (Number.isFinite(value) ? 1 : 0), 0
  );
  if (!validSamples) throw new Error('No walkable ground triangles were found in the Hills GLB.');
  const coverage = validSamples / heights.length;
  if (coverage < .035) {
    throw new Error('The Hills GLB walkable terrain coverage is too sparse to ground a battlefield.');
  }

  const surface = {
    root,
    meshes: terrainEntries.map(entry => entry.mesh),
    bounds,
    step,
    columns,
    rows,
    heights,
    triangleCount,
    validSamples,
    coverage,
    sampleHeightAt(x, z) {
      if (!Number.isFinite(x) || !Number.isFinite(z) ||
          x < bounds.minX || x > bounds.maxX ||
          z < bounds.minZ || z > bounds.maxZ) return null;

      const gx = (x - bounds.minX) / step;
      const gz = (z - bounds.minZ) / step;
      const col0 = clamp(Math.floor(gx), 0, columns - 1);
      const row0 = clamp(Math.floor(gz), 0, rows - 1);
      const col1 = Math.min(columns - 1, col0 + 1);
      const row1 = Math.min(rows - 1, row0 + 1);
      const tx = clamp(gx - col0, 0, 1);
      const tz = clamp(gz - row0, 0, 1);
      const samples = [
        heights[row0 * columns + col0],
        heights[row0 * columns + col1],
        heights[row1 * columns + col0],
        heights[row1 * columns + col1]
      ];
      const weights = [
        (1 - tx) * (1 - tz),
        tx * (1 - tz),
        (1 - tx) * tz,
        tx * tz
      ];
      let sum = 0;
      let total = 0;
      for (let index = 0; index < samples.length; index++) {
        if (!Number.isFinite(samples[index])) continue;
        sum += samples[index] * weights[index];
        total += weights[index];
      }
      if (total > 1e-5) return sum / total;

      const nearestColumn = Math.round(gx);
      const nearestRow = Math.round(gz);
      for (let radius = 1; radius <= 3; radius++) {
        let best = null;
        let bestDistance = Infinity;
        for (let dz = -radius; dz <= radius; dz++) {
          for (let dx = -radius; dx <= radius; dx++) {
            const column = nearestColumn + dx;
            const row = nearestRow + dz;
            if (column < 0 || column >= columns || row < 0 || row >= rows) continue;
            const value = heights[row * columns + column];
            if (!Number.isFinite(value)) continue;
            const distance = dx * dx + dz * dz;
            if (distance < bestDistance) {
              best = value;
              bestDistance = distance;
            }
          }
        }
        if (best !== null) return best;
      }
      return null;
    },
    getExactHeightAt(x, z) {
      if (!Number.isFinite(x) || !Number.isFinite(z) ||
          x < bounds.minX || x > bounds.maxX ||
          z < bounds.minZ || z > bounds.maxZ) return null;
      exactRaycaster.ray.origin.set(x, exactRayOriginHeight, z);
      exactRaycaster.ray.direction.set(0, -1, 0);
      exactRaycaster.near = 0;
      exactRaycaster.far = exactRayDistance;
      exactRayHits.length = 0;
      exactRaycaster.intersectObjects(exactQueryMeshes, false, exactRayHits);
      return exactRayHits[0]?.point?.y ?? null;
    },
    getHeightAt(x, z) {
      return this.sampleHeightAt(x, z) ?? target.baseY;
    },
    getSlopeAt(x, z, radius = step) {
      const left = this.sampleHeightAt(x - radius, z);
      const right = this.sampleHeightAt(x + radius, z);
      const back = this.sampleHeightAt(x, z - radius);
      const front = this.sampleHeightAt(x, z + radius);
      if ([left, right, back, front].some(value => value === null)) return Infinity;
      return Math.hypot(
        (right - left) / (radius * 2),
        (front - back) / (radius * 2)
      );
    }
  };
  return surface;
}

const SIEGE_SAMPLE_POINTS = Object.freeze({
  allies: Object.freeze([
    [-30, -50], [0, -50], [30, -50],
    [-20, -59], [20, -59], [-20, -66], [20, -66]
  ]),
  enemies: Object.freeze([
    [-36.8, -104.16], [-28, -104.16], [-19.2, -104.16],
    [-36.8, -102], [-28, -102], [-19.2, -102],
    [-36.8, -99.84], [-28, -99.84], [-19.2, -99.84],
    [-8.8, -104.16], [0, -104.16], [8.8, -104.16],
    [-8.8, -102], [0, -102], [8.8, -102],
    [-8.8, -99.84], [0, -99.84], [8.8, -99.84],
    [19.2, -104.16], [28, -104.16], [36.8, -104.16],
    [19.2, -102], [28, -102], [36.8, -102],
    [19.2, -99.84], [28, -99.84], [36.8, -99.84]
  ]),
  structures: Object.freeze([
    [-48, -94], [48, -94], [-48, -121], [48, -121], [0, -112]
  ])
});

/**
 * Search the actual GLB for a flat valley, a high natural overlook and a clear
 * view along the battlefield. All units, castle parts and the mage move as one
 * preserved scenario, so their established tactical spacing stays unchanged.
 */
export function findBestSiegePlacement(surface, {
  preferredOffset = { x: 0, z: 0 },
  searchStep = 12
} = {}) {
  if (!surface?.sampleHeightAt || !surface?.bounds) {
    throw new TypeError('A sampled Hills-world surface is required for siege placement.');
  }
  if (!finitePositive(searchStep)) throw new RangeError('The placement search step must be positive.');

  const bounds = surface.bounds;
  const samples = [
    ...SIEGE_SAMPLE_POINTS.allies.map(([x, z]) => ({ x, z, faction: 'allies' })),
    ...SIEGE_SAMPLE_POINTS.enemies.map(([x, z]) => ({ x, z, faction: 'enemies' })),
    ...SIEGE_SAMPLE_POINTS.structures.map(([x, z]) => ({ x, z, faction: 'structures' }))
  ];
  const minOffsetX = Math.ceil((bounds.minX + 64) / searchStep) * searchStep;
  const maxOffsetX = Math.floor((bounds.maxX - 64) / searchStep) * searchStep;
  const minOffsetZ = Math.ceil((bounds.minZ + 130) / searchStep) * searchStep;
  const maxOffsetZ = Math.floor((bounds.maxZ - 15) / searchStep) * searchStep;

  let best = null;
  for (let offsetZ = minOffsetZ; offsetZ <= maxOffsetZ; offsetZ += searchStep) {
    for (let offsetX = minOffsetX; offsetX <= maxOffsetX; offsetX += searchStep) {
      const values = { allies: [], enemies: [], structures: [] };
      let valid = true;
      for (const point of samples) {
        const height = surface.sampleHeightAt(point.x + offsetX, point.z + offsetZ);
        if (height === null || !Number.isFinite(height)) {
          valid = false;
          break;
        }
        values[point.faction].push({
          x: point.x + offsetX,
          z: point.z + offsetZ,
          height
        });
      }
      if (!valid) continue;

      const playerX = 20 + offsetX;
      const playerZ = -10 + offsetZ;
      const playerY = surface.sampleHeightAt(playerX, playerZ);
      if (playerY === null) continue;
      const allyMean = values.allies.reduce((sum, point) => sum + point.height, 0) / values.allies.length;
      const enemyMean = values.enemies.reduce((sum, point) => sum + point.height, 0) / values.enemies.length;
      const battlefieldMean = (allyMean + enemyMean) * .5;

      const slopePoints = [...values.allies, ...values.enemies];
      let slopeTotal = 0;
      let validSlopeCount = 0;
      for (const point of slopePoints) {
        const slope = surface.getSlopeAt(point.x, point.z, 3);
        if (!Number.isFinite(slope)) {
          valid = false;
          break;
        }
        slopeTotal += slope;
        validSlopeCount++;
      }
      if (!valid) continue;
      const averageSlope = slopeTotal / Math.max(1, validSlopeCount);

      let obstructionPenalty = 0;
      for (let index = 1; index <= 10; index++) {
        const t = index / 11;
        const x = playerX + (offsetX - playerX) * t;
        const z = playerZ + (-102 + offsetZ - playerZ) * t;
        const ground = surface.sampleHeightAt(x, z);
        if (ground === null) {
          valid = false;
          break;
        }
        const sightlineY = (playerY + 1.62) * (1 - t) + (enemyMean + 1.5) * t;
        obstructionPenalty += Math.max(0, 1 - (sightlineY - ground));
      }
      if (!valid) continue;

      const elevation = playerY - battlefieldMean;
      const distancePenalty = Math.hypot(
        offsetX - preferredOffset.x,
        offsetZ - preferredOffset.z
      ) * .004;
      const score = elevation * 1.35 -
        averageSlope * 34 -
        obstructionPenalty * 12 -
        distancePenalty;

      if (!best || score > best.score) {
        best = {
          offset: { x: offsetX, z: offsetZ },
          player: { x: playerX, y: playerY, z: playerZ },
          allyMeanHeight: allyMean,
          enemyMeanHeight: enemyMean,
          elevation,
          averageSlope,
          obstructionPenalty,
          score
        };
      }
    }
  }

  if (!best) {
    throw new Error('The Hills GLB does not contain a continuous, walkable valley with an elevated overlook for the siege.');
  }
  if (best.elevation < 1.25) {
    throw new Error('The Hills GLB does not provide a natural overlook sufficiently above the battlefield.');
  }
  return best;
}

export const HILLS_WIZARD_VANTAGE_SEARCH = Object.freeze({
  radiusX: 80,
  radiusZ: 40,
  step: 5,
  minElevation: 22,
  maxSlope: .55,
  minDistance: 45,
  maxDistance: 150,
  minViewPitch: -42,
  maxViewPitch: -10,
  minLineClearance: 2.0,
  lineSamples: 20,
  exactCandidates: 100
});

/**
 * Find a natural point from which the actual battlefield is visible.
 *
 * The previous fixed player offset could land on the wrong side of a ridge:
 * high elevation alone is not useful when the original GLB blocks the view.
 * This searches a compact area around the intended overlook, first using the
 * navigation heightfield, then validating the best candidates against exact
 * vertical ray hits on the original GLB triangles.
 */
export function findBestHillsWizardVantage(surface, placement, {
  eyeHeight = HILLS_WIZARD_EYE_HEIGHT,
  search = HILLS_WIZARD_VANTAGE_SEARCH
} = {}) {
  if (!surface?.sampleHeightAt || !surface?.getSlopeAt || !surface?.bounds ||
      !placement?.player || !placement?.offset) {
    throw new TypeError('A fitted Hills terrain surface and siege placement are required for wizard vantage selection.');
  }

  const battlefieldMean = (
    (Number.isFinite(placement.allyMeanHeight) ? placement.allyMeanHeight : placement.player.y) +
    (Number.isFinite(placement.enemyMeanHeight) ? placement.enemyMeanHeight : placement.player.y)
  ) * .5;
  const target = {
    x: placement.offset.x,
    y: battlefieldMean + HILLS_BATTLE_CAMERA.targetHeightOffset,
    z: placement.offset.z + HILLS_BATTLE_CAMERA.targetLocalZ
  };
  const origin = placement.player;
  const exactHeightAt = surface.getExactHeightAt
    ? (x, z) => surface.getExactHeightAt(x, z)
    : (x, z) => surface.sampleHeightAt(x, z);
  const minX = Math.max(surface.bounds.minX + 8, origin.x - search.radiusX);
  const maxX = Math.min(surface.bounds.maxX - 8, origin.x + search.radiusX);
  const minZ = Math.max(surface.bounds.minZ + 8, origin.z - search.radiusZ);
  const maxZ = Math.min(surface.bounds.maxZ - 8, origin.z + search.radiusZ);
  const candidates = [];
  // Keep the search grid anchored to the previous spawn point; aligning it to
  // world zero can skip the exact ridge gaps that the camera needs to inspect.
  const firstX = origin.x + Math.ceil((minX - origin.x) / search.step) * search.step;
  const firstZ = origin.z + Math.ceil((minZ - origin.z) / search.step) * search.step;

  for (let z = firstZ; z <= maxZ; z += search.step) {
    for (let x = firstX; x <= maxX; x += search.step) {
      const height = surface.sampleHeightAt(x, z);
      if (!Number.isFinite(height)) continue;

      const slope = surface.getSlopeAt(x, z, 3);
      if (!Number.isFinite(slope) || slope > search.maxSlope) continue;

      const elevation = height - battlefieldMean;
      if (elevation < search.minElevation) continue;

      const dx = target.x - x;
      const dz = target.z - z;
      const distance = Math.hypot(dx, dz);
      if (distance < search.minDistance || distance > search.maxDistance) continue;

      const viewPitch = Math.atan2(target.y - (height + eyeHeight), distance);
      const viewPitchDegrees = THREE.MathUtils.radToDeg(viewPitch);
      if (viewPitchDegrees < search.minViewPitch || viewPitchDegrees > search.maxViewPitch) continue;

      // Quick line-of-sight rejection using the sampled source-triangle grid.
      const eyeY = height + eyeHeight;
      let minClearance = Infinity;
      let blocked = false;
      for (let index = 1; index <= search.lineSamples; index++) {
        const t = index / (search.lineSamples + 1);
        const xAt = x + dx * t;
        const zAt = z + dz * t;
        const ground = surface.sampleHeightAt(xAt, zAt);
        if (!Number.isFinite(ground)) {
          blocked = true;
          break;
        }
        const sightlineY = eyeY * (1 - t) + target.y * t;
        const clearance = sightlineY - ground;
        minClearance = Math.min(minClearance, clearance);
        if (clearance < search.minLineClearance) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const distanceFromStart = Math.hypot(x - origin.x, z - origin.z);
      const score =
        elevation * .55 -
        slope * 30 +
        Math.min(minClearance, 10) * 4 -
        distanceFromStart * .02 -
        distance * .008;

      candidates.push({
        x, z, height, elevation, slope, distance,
        viewPitch, minClearance, distanceFromStart, score
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  // The heightfield is only a navigation structure. Confirm the final
  // camera corridor, local footing slope and mage position on exact triangles.
  let bestExact = null;
  for (const candidate of candidates.slice(0, search.exactCandidates)) {
    const exactHeight = exactHeightAt(candidate.x, candidate.z);
    if (!Number.isFinite(exactHeight)) continue;

    const slopeRadius = 3;
    const left = exactHeightAt(candidate.x - slopeRadius, candidate.z);
    const right = exactHeightAt(candidate.x + slopeRadius, candidate.z);
    const back = exactHeightAt(candidate.x, candidate.z - slopeRadius);
    const front = exactHeightAt(candidate.x, candidate.z + slopeRadius);
    if ([left, right, back, front].some(value => !Number.isFinite(value))) continue;
    const exactSlope = Math.hypot(
      (right - left) / (slopeRadius * 2),
      (front - back) / (slopeRadius * 2)
    );
    if (exactSlope > search.maxSlope) continue;

    const eyeY = exactHeight + eyeHeight;
    let minExactClearance = Infinity;
    let clear = true;
    for (let index = 1; index <= search.lineSamples; index++) {
      const t = index / (search.lineSamples + 1);
      const xAt = candidate.x + (target.x - candidate.x) * t;
      const zAt = candidate.z + (target.z - candidate.z) * t;
      const ground = exactHeightAt(xAt, zAt);
      if (!Number.isFinite(ground)) {
        clear = false;
        break;
      }
      const sightlineY = eyeY * (1 - t) + target.y * t;
      const clearance = sightlineY - ground;
      minExactClearance = Math.min(minExactClearance, clearance);
      if (clearance < search.minLineClearance) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;

    const exactScore =
      (exactHeight - battlefieldMean) * .55 -
      exactSlope * 30 +
      Math.min(minExactClearance, 10) * 4 -
      candidate.distanceFromStart * .02 -
      candidate.distance * .008;
    const result = {
      x: candidate.x,
      y: exactHeight,
      z: candidate.z,
      elevationAboveBattlefield: exactHeight - battlefieldMean,
      averageSlope: exactSlope,
      horizontalDistanceToBattlefield: candidate.distance,
      viewPitch: Math.atan2(target.y - eyeY, candidate.distance),
      lineOfSightClearance: minExactClearance,
      distanceFromPreviousStart: candidate.distanceFromStart,
      score: exactScore,
      target
    };
    if (!bestExact || result.score > bestExact.score) bestExact = result;
  }

  if (bestExact) return bestExact;
  throw new Error('The Hills landscape has no nearby elevated point with a clear view of the battlefield. The wizard cannot be safely placed.');
}

/**
 * Frame the full allied/enemy formation from the natural overlook instead of
 * aiming only at the enemy centre. The pitch is derived from the real terrain
 * height difference, so the valley remains in view on different map layouts.
 */
export function findHillsBattleCamera(placement, {
  eyeHeight = HILLS_WIZARD_EYE_HEIGHT
} = {}) {
  if (!placement?.player || !placement?.offset) {
    throw new TypeError('A valid Hills-world siege placement is required for camera framing.');
  }

  const target = {
    x: placement.offset.x,
    y: (
      (Number.isFinite(placement.allyMeanHeight) ? placement.allyMeanHeight : placement.player.y) +
      (Number.isFinite(placement.enemyMeanHeight) ? placement.enemyMeanHeight : placement.player.y)
    ) * .5 + HILLS_BATTLE_CAMERA.targetHeightOffset,
    z: placement.offset.z + HILLS_BATTLE_CAMERA.targetLocalZ
  };
  const dx = target.x - placement.player.x;
  const dz = target.z - placement.player.z;
  const horizontalDistance = Math.max(1, Math.hypot(dx, dz));
  const eyeY = placement.player.y + eyeHeight;
  const viewPitch = Math.atan2(target.y - eyeY, horizontalDistance);
  const neutralPitch = Math.atan2(6.05, 10.25);
  const cameraPitch = clamp(
    neutralPitch - viewPitch - .085,
    0,
    THREE.MathUtils.degToRad(66)
  );

  return {
    yaw: Math.atan2(-dx, -dz),
    cameraPitch,
    viewPitch,
    eyeHeight,
    horizontalDistance,
    target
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
