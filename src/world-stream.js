import * as THREE from 'three';
import { terrainRelief } from './meadow-art.js';

export const WORLD_RADIUS_METERS = 30000;
export const WORLD_VISIBLE_RADIUS_METERS = 32000;
export const WORLD_METERS_PER_UNIT = 1;
export const WORLD_CHUNK_SIZE = 512;
export const WORLD_CHUNK_SEGMENTS = 96;
export const WORLD_ACTIVE_CHUNK_RADIUS = 2;

const LEGACY_MEADOW_GAP = Object.freeze({
  minX: -230,
  maxX: 230,
  minZ: -300,
  maxZ: 85
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;

function smoothstep(a, b, value) {
  const t = clamp((value - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function hashGrid(x, z, seed) {
  let value = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263);
  value = (value + Math.imul(seed | 0, 1442695041)) | 0;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  value ^= value >>> 16;
  return (value >>> 0) / 4294967295 * 2 - 1;
}

function valueNoise(x, z, scale, seed) {
  const gx = x / scale;
  const gz = z / scale;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = smoothstep(0, 1, gx - ix);
  const fz = smoothstep(0, 1, gz - iz);
  const a = hashGrid(ix, iz, seed);
  const b = hashGrid(ix + 1, iz, seed);
  const c = hashGrid(ix, iz + 1, seed);
  const d = hashGrid(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
}

function rawWorldHeight(x, z) {
  const continental = valueNoise(x, z, 5200, 11) * 92;
  const hills = valueNoise(x, z, 1650, 23) * 31;
  const folds = valueNoise(x, z, 430, 37) * 8;
  return clamp(continental + hills + folds, -118, 142);
}

/**
 * World coordinates are metric: one Three.js world unit represents one metre.
 * The original enchanted clearing blends into the procedural open world so its
 * established floor and landmarks remain in place.
 */
export function worldHeightAt(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
  const distance = Math.hypot(x, z);
  const inCoreClearing = Math.abs(x) <= 20 && Math.abs(z) <= 15;
  if (distance <= 38) {
    return (inCoreClearing ? -.09 : -.12) + terrainRelief(x, z);
  }
  const rawHeight = rawWorldHeight(x, z);
  const transition = smoothstep(38, 220, distance);
  if (transition >= 1) return rawHeight;
  const legacySurface = -.12 + terrainRelief(x, z);
  return lerp(legacySurface, rawHeight, transition);
}

export function isInsideWorldRadius(x, z, radius = WORLD_RADIUS_METERS) {
  return Number.isFinite(x) && Number.isFinite(z) && Math.hypot(x, z) <= radius;
}

function chunkIntersectsVisibleWorld(chunkX, chunkZ) {
  const minX = chunkX * WORLD_CHUNK_SIZE;
  const minZ = chunkZ * WORLD_CHUNK_SIZE;
  const maxX = minX + WORLD_CHUNK_SIZE;
  const maxZ = minZ + WORLD_CHUNK_SIZE;
  const nearestX = clamp(0, minX, maxX);
  const nearestZ = clamp(0, minZ, maxZ);
  return Math.hypot(nearestX, nearestZ) <= WORLD_VISIBLE_RADIUS_METERS;
}

export function getActiveChunkCoordinates(x, z) {
  const centerX = Math.floor(x / WORLD_CHUNK_SIZE);
  const centerZ = Math.floor(z / WORLD_CHUNK_SIZE);
  const chunks = [];
  for (let dz = -WORLD_ACTIVE_CHUNK_RADIUS; dz <= WORLD_ACTIVE_CHUNK_RADIUS; dz++) {
    for (let dx = -WORLD_ACTIVE_CHUNK_RADIUS; dx <= WORLD_ACTIVE_CHUNK_RADIUS; dx++) {
      const chunkX = centerX + dx;
      const chunkZ = centerZ + dz;
      if (!chunkIntersectsVisibleWorld(chunkX, chunkZ)) continue;
      chunks.push({
        x: chunkX,
        z: chunkZ,
        key: chunkX + ':' + chunkZ
      });
    }
  }
  return chunks;
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function chunkSeed(x, z) {
  let value = Math.imul(x + 17011, 374761393);
  value = Math.imul(value ^ Math.imul(z + 9109, 668265263), 1274126177);
  return (value ^ (value >>> 16)) >>> 0;
}

function isLegacyMeadowArea(x, z) {
  return x > LEGACY_MEADOW_GAP.minX && x < LEGACY_MEADOW_GAP.maxX &&
    z > LEGACY_MEADOW_GAP.minZ && z < LEGACY_MEADOW_GAP.maxZ;
}

const TERRAIN_PALETTE = Object.freeze({
  meadow: new THREE.Color('#789c62'),
  lush: new THREE.Color('#527d4e'),
  dry: new THREE.Color('#b5a16b'),
  rocky: new THREE.Color('#8a8b7b')
});

function terrainColor(x, z, height, target) {
  const moisture = valueNoise(x + 813, z - 1297, 6200, 59);
  const warmth = valueNoise(x - 2391, z + 733, 3600, 83);
  const forestBlend = clamp((moisture + .45) * .55, 0, .64);
  target.copy(TERRAIN_PALETTE.meadow).lerp(TERRAIN_PALETTE.lush, forestBlend);
  target.lerp(TERRAIN_PALETTE.dry, clamp((-.28 - moisture) * .52 + warmth * .12, 0, .34));
  target.lerp(TERRAIN_PALETTE.rocky, clamp((height - 72) / 105, 0, .78));
  return target;
}

function buildTerrainGeometry(chunkX, chunkZ) {
  const segments = WORLD_CHUNK_SEGMENTS;
  const size = WORLD_CHUNK_SIZE;
  const step = size / segments;
  const originX = chunkX * size;
  const originZ = chunkZ * size;
  const vertexCount = (segments + 1) * (segments + 1);
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const color = new THREE.Color();

  for (let row = 0; row <= segments; row++) {
    const z = originZ + row * step;
    for (let column = 0; column <= segments; column++) {
      const x = originX + column * step;
      const index = (row * (segments + 1) + column) * 3;
      const height = worldHeightAt(x, z);
      positions[index] = x;
      positions[index + 1] = height;
      positions[index + 2] = z;
      terrainColor(x, z, height, color);
      colors[index] = color.r;
      colors[index + 1] = color.g;
      colors[index + 2] = color.b;
    }
  }

  const indices = [];
  for (let row = 0; row < segments; row++) {
    const z = originZ + (row + .5) * step;
    for (let column = 0; column < segments; column++) {
      const x = originX + (column + .5) * step;
      if (isLegacyMeadowArea(x, z)) continue;
      if (Math.hypot(x, z) > WORLD_VISIBLE_RADIUS_METERS + step) continue;
      const a = row * (segments + 1) + column;
      const b = a + 1;
      const c = a + segments + 1;
      const d = c + 1;
      // Winding is counter-clockwise when viewed from above.
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function makeTreeRecords(chunkX, chunkZ) {
  const random = seededRandom(chunkSeed(chunkX, chunkZ) ^ 0x4f1bbcdc);
  const originX = chunkX * WORLD_CHUNK_SIZE;
  const originZ = chunkZ * WORLD_CHUNK_SIZE;
  const trees = [];
  const colliders = [];
  const treePalette = ['#4f7e4c', '#628e54', '#769b5c', '#8ca765', '#426f49'];

  for (let i = 0; i < 96; i++) {
    const x = originX + 18 + random() * (WORLD_CHUNK_SIZE - 36);
    const z = originZ + 18 + random() * (WORLD_CHUNK_SIZE - 36);
    if (Math.hypot(x, z) > WORLD_VISIBLE_RADIUS_METERS - 12) continue;
    if (isLegacyMeadowArea(x, z)) continue;

    const moisture = valueNoise(x, z, 4300, 59);
    const woodland = valueNoise(x + 1700, z - 900, 1550, 101);
    const spawnChance = clamp(.37 + moisture * .2 + woodland * .17, .12, .76);
    if (random() > spawnChance) continue;

    const slopeX = (worldHeightAt(x + 8, z) - worldHeightAt(x - 8, z)) / 16;
    const slopeZ = (worldHeightAt(x, z + 8) - worldHeightAt(x, z - 8)) / 16;
    if (Math.hypot(slopeX, slopeZ) > .42) continue;

    const baseY = worldHeightAt(x, z);
    const trunkHeight = 3.1 + random() * 3.5;
    const crownHeight = 4.4 + random() * 5.8;
    const crownWidth = 2.1 + random() * 2.2;
    const broadleaf = random() < .46;
    trees.push({
      x, z, baseY, trunkHeight, crownHeight, crownWidth,
      broadleaf, rotation: random() * Math.PI * 2,
      trunkWidth: .2 + random() * .16,
      color: treePalette[Math.floor(random() * treePalette.length)]
    });
    colliders.push({ x, z, radius: .72 + crownWidth * .04, fixed: true });
  }
  return { trees, colliders };
}

function makeRockRecords(chunkX, chunkZ) {
  const random = seededRandom(chunkSeed(chunkX, chunkZ) ^ 0x6c8e9cf5);
  const originX = chunkX * WORLD_CHUNK_SIZE;
  const originZ = chunkZ * WORLD_CHUNK_SIZE;
  const rocks = [];
  const palette = ['#8d927f', '#a8a18b', '#c2b69a', '#777f73'];

  for (let i = 0; i < 30; i++) {
    const x = originX + 14 + random() * (WORLD_CHUNK_SIZE - 28);
    const z = originZ + 14 + random() * (WORLD_CHUNK_SIZE - 28);
    if (Math.hypot(x, z) > WORLD_VISIBLE_RADIUS_METERS - 8) continue;
    if (isLegacyMeadowArea(x, z)) continue;
    const size = .7 + random() * 2.3;
    rocks.push({
      x, z, y: worldHeightAt(x, z) + size * .2, size,
      rotation: random() * Math.PI * 2,
      color: palette[Math.floor(random() * palette.length)]
    });
  }
  return rocks;
}

export class WorldStreamer {
  constructor(scene) {
    this.scene = scene;
    this.chunks = new Map();
    this.centerKey = null;
    this.terrainMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: .98,
      metalness: 0
    });

    this.trunkGeometry = new THREE.CylinderGeometry(.28, .54, 1, 6);
    this.pineGeometry = new THREE.ConeGeometry(1, 1, 7);
    this.broadleafGeometry = new THREE.IcosahedronGeometry(1, 1);
    this.rockGeometry = new THREE.DodecahedronGeometry(1, 0);
    this.trunkMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .98, flatShading: true });
    this.pineMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .96, flatShading: true });
    this.broadleafMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .96, flatShading: true });
    this.rockMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .98, flatShading: true });

    this.trunks = new THREE.InstancedMesh(this.trunkGeometry, this.trunkMaterial, 2400);
    this.pines = new THREE.InstancedMesh(this.pineGeometry, this.pineMaterial, 2400);
    this.broadleaves = new THREE.InstancedMesh(this.broadleafGeometry, this.broadleafMaterial, 2400);
    this.rocks = new THREE.InstancedMesh(this.rockGeometry, this.rockMaterial, 1000);
    this.instances = [this.trunks, this.pines, this.broadleaves, this.rocks];
    this.instances.forEach(mesh => {
      mesh.count = 0;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      this.scene.add(mesh);
    });
  }

  buildChunk(chunkX, chunkZ) {
    const geometry = buildTerrainGeometry(chunkX, chunkZ);
    const terrain = new THREE.Mesh(geometry, this.terrainMaterial);
    terrain.name = 'WorldTerrain_' + chunkX + '_' + chunkZ;
    terrain.castShadow = false;
    terrain.receiveShadow = true;
    const population = makeTreeRecords(chunkX, chunkZ);
    const rocks = makeRockRecords(chunkX, chunkZ);
    const projectileColliders = [];
    for (const tree of population.trees) {
      projectileColliders.push({
        x: tree.x,
        z: tree.z,
        centerY: tree.baseY + tree.trunkHeight * 0.5,
        radius: Math.max(0.3, tree.trunkWidth * 1.3),
        kind: 'tree-trunk'
      });
      projectileColliders.push({
        x: tree.x,
        z: tree.z,
        centerY: tree.baseY + tree.trunkHeight + tree.crownHeight * 0.36,
        radius: Math.max(0.85, tree.crownWidth * 0.66),
        kind: 'tree-canopy'
      });
    }
    for (const rock of rocks) {
      projectileColliders.push({
        x: rock.x,
        z: rock.z,
        centerY: rock.y,
        radius: rock.size * 0.82,
        kind: 'rock'
      });
    }
    this.scene.add(terrain);
    return {
      terrain,
      trees: population.trees,
      colliders: population.colliders,
      projectileColliders,
      rocks
    };
  }

  removeChunk(key, chunk) {
    this.scene.remove(chunk.terrain);
    chunk.terrain.geometry.dispose();
    this.chunks.delete(key);
  }

  rebuildInstances() {
    let trunkIndex = 0;
    let pineIndex = 0;
    let broadleafIndex = 0;
    let rockIndex = 0;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (const chunk of this.chunks.values()) {
      for (const tree of chunk.trees) {
        if (trunkIndex >= this.trunks.instanceMatrix.count) break;
        dummy.position.set(tree.x, tree.baseY + tree.trunkHeight * .5, tree.z);
        dummy.scale.set(tree.trunkWidth, tree.trunkHeight, tree.trunkWidth);
        dummy.rotation.set(0, tree.rotation, 0);
        dummy.updateMatrix();
        this.trunks.setMatrixAt(trunkIndex, dummy.matrix);
        color.set('#fff');
        this.trunks.setColorAt(trunkIndex, color);
        trunkIndex++;

        if (tree.broadleaf && broadleafIndex < this.broadleaves.instanceMatrix.count) {
          const height = tree.crownHeight * .72;
          dummy.position.set(tree.x, tree.baseY + tree.trunkHeight + height * .37, tree.z);
          dummy.scale.set(tree.crownWidth, height, tree.crownWidth * .92);
          dummy.rotation.set(0, tree.rotation, 0);
          dummy.updateMatrix();
          this.broadleaves.setMatrixAt(broadleafIndex, dummy.matrix);
          color.set(tree.color);
          this.broadleaves.setColorAt(broadleafIndex, color);
          broadleafIndex++;
        } else if (pineIndex < this.pines.instanceMatrix.count) {
          dummy.position.set(tree.x, tree.baseY + tree.trunkHeight + tree.crownHeight * .5, tree.z);
          dummy.scale.set(tree.crownWidth * .82, tree.crownHeight, tree.crownWidth * .82);
          dummy.rotation.set(0, tree.rotation, 0);
          dummy.updateMatrix();
          this.pines.setMatrixAt(pineIndex, dummy.matrix);
          color.set(tree.color);
          this.pines.setColorAt(pineIndex, color);
          pineIndex++;
        }
      }

      for (const rock of chunk.rocks) {
        if (rockIndex >= this.rocks.instanceMatrix.count) break;
        dummy.position.set(rock.x, rock.y, rock.z);
        dummy.scale.set(rock.size, rock.size * .62, rock.size * .78);
        dummy.rotation.set(0, rock.rotation, 0);
        dummy.updateMatrix();
        this.rocks.setMatrixAt(rockIndex, dummy.matrix);
        color.set(rock.color);
        this.rocks.setColorAt(rockIndex, color);
        rockIndex++;
      }
    }

    this.trunks.count = trunkIndex;
    this.pines.count = pineIndex;
    this.broadleaves.count = broadleafIndex;
    this.rocks.count = rockIndex;
    for (const mesh of this.instances) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (mesh.count) mesh.computeBoundingSphere();
    }
  }

  update(x, z) {
    const centerX = Math.floor(x / WORLD_CHUNK_SIZE);
    const centerZ = Math.floor(z / WORLD_CHUNK_SIZE);
    const nextCenterKey = centerX + ':' + centerZ;
    if (nextCenterKey === this.centerKey) return false;

    const desired = getActiveChunkCoordinates(x, z);
    const desiredKeys = new Set(desired.map(chunk => chunk.key));
    for (const [key, chunk] of this.chunks) {
      if (!desiredKeys.has(key)) this.removeChunk(key, chunk);
    }
    for (const chunk of desired) {
      if (!this.chunks.has(chunk.key)) {
        this.chunks.set(chunk.key, this.buildChunk(chunk.x, chunk.z));
      }
    }
    this.centerKey = nextCenterKey;
    this.rebuildInstances();
    return true;
  }

  getTerrainMeshes() {
    return Array.from(this.chunks.values(), chunk => chunk.terrain);
  }

  getNearbyColliders(x, z, range = 18) {
    const minChunkX = Math.floor((x - range) / WORLD_CHUNK_SIZE);
    const maxChunkX = Math.floor((x + range) / WORLD_CHUNK_SIZE);
    const minChunkZ = Math.floor((z - range) / WORLD_CHUNK_SIZE);
    const maxChunkZ = Math.floor((z + range) / WORLD_CHUNK_SIZE);
    const nearby = [];
    for (let chunkZ = minChunkZ; chunkZ <= maxChunkZ; chunkZ++) {
      for (let chunkX = minChunkX; chunkX <= maxChunkX; chunkX++) {
        const chunk = this.chunks.get(chunkX + ':' + chunkZ);
        if (!chunk) continue;
        for (const collider of chunk.colliders) {
          if (Math.abs(collider.x - x) <= range + collider.radius &&
              Math.abs(collider.z - z) <= range + collider.radius) nearby.push(collider);
        }
      }
    }
    return nearby;
  }

  getNearbyProjectileColliders(x, z, range = 24) {
    const minChunkX = Math.floor((x - range) / WORLD_CHUNK_SIZE);
    const maxChunkX = Math.floor((x + range) / WORLD_CHUNK_SIZE);
    const minChunkZ = Math.floor((z - range) / WORLD_CHUNK_SIZE);
    const maxChunkZ = Math.floor((z + range) / WORLD_CHUNK_SIZE);
    const nearby = [];
    for (let chunkZ = minChunkZ; chunkZ <= maxChunkZ; chunkZ++) {
      for (let chunkX = minChunkX; chunkX <= maxChunkX; chunkX++) {
        const chunk = this.chunks.get(chunkX + ':' + chunkZ);
        if (!chunk) continue;
        for (const collider of chunk.projectileColliders) {
          if (
            Math.abs(collider.x - x) <= range + collider.radius &&
            Math.abs(collider.z - z) <= range + collider.radius
          ) nearby.push(collider);
        }
      }
    }
    return nearby;
  }

  getHeightAt(x, z) {
    return worldHeightAt(x, z);
  }

  get loadedChunkCount() {
    return this.chunks.size;
  }

  dispose() {
    for (const [key, chunk] of this.chunks) this.removeChunk(key, chunk);
    this.instances.forEach(mesh => this.scene.remove(mesh));
    this.trunkGeometry.dispose();
    this.pineGeometry.dispose();
    this.broadleafGeometry.dispose();
    this.rockGeometry.dispose();
    this.trunkMaterial.dispose();
    this.pineMaterial.dispose();
    this.broadleafMaterial.dispose();
    this.rockMaterial.dispose();
    this.terrainMaterial.dispose();
  }
}
