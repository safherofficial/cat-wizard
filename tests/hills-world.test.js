import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import {
  buildHillsWorldSurface,
  findBestSiegePlacement,
  findBestHillsWizardVantage,
  findHillsBattleCamera,
  fitHillsWorldAsset,
  HILLS_WORLD_TARGET,
  mountHillsWorldAsset
} from '../src/hills-world.js';

const closeTo = (actual, expected, tolerance = 1e-4) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${actual} to be close to ${expected}`);

function loadSourceGlbScene(buffer) {
  let offset = 12;
  let document = null;
  let binary = null;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32LE(offset);
    const type = buffer.readUInt32LE(offset + 4);
    offset += 8;
    const chunk = buffer.subarray(offset, offset + length);
    if (type === 0x4e4f534a) document = JSON.parse(chunk.toString('utf8').trim());
    if (type === 0x004e4942) binary = chunk;
    offset += length;
  }
  assert.ok(document && binary, 'the source GLB must contain JSON and binary chunks');

  const componentInfo = {
    5121: { bytes: 1, read: (view, at) => view.getUint8(at) },
    5123: { bytes: 2, read: (view, at) => view.getUint16(at, true) },
    5125: { bytes: 4, read: (view, at) => view.getUint32(at, true) },
    5126: { bytes: 4, read: (view, at) => view.getFloat32(at, true) }
  };
  const componentCount = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

  function readAccessor(index) {
    const accessor = document.accessors[index];
    const bufferView = document.bufferViews[accessor.bufferView];
    const component = componentInfo[accessor.componentType];
    const components = componentCount[accessor.type];
    assert.ok(component && components, "test loader supports the GLB's vertex/index accessor types");
    const stride = bufferView.byteStride || component.bytes * components;
    const base = (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
    const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
    const values = new Array(accessor.count * components);
    for (let item = 0; item < accessor.count; item++) {
      for (let axis = 0; axis < components; axis++) {
        values[item * components + axis] = component.read(
          view, base + item * stride + axis * component.bytes
        );
      }
    }
    return { values, components, componentType: accessor.componentType };
  }

  function makeGeometry(primitive) {
    const geometry = new THREE.BufferGeometry();
    const positions = readAccessor(primitive.attributes.POSITION);
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions.values, positions.components)
    );
    if (primitive.indices !== undefined) {
      const indices = readAccessor(primitive.indices);
      geometry.setIndex(indices.values);
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    return geometry;
  }

  function makeNode(index) {
    const definition = document.nodes[index];
    const node = new THREE.Group();
    node.name = definition.name || 'GLB_Node_' + index;
    if (definition.matrix) {
      node.matrix.fromArray(definition.matrix);
      node.matrixAutoUpdate = false;
    } else {
      if (definition.translation) node.position.fromArray(definition.translation);
      if (definition.rotation) node.quaternion.fromArray(definition.rotation);
      if (definition.scale) node.scale.fromArray(definition.scale);
    }

    if (definition.mesh !== undefined) {
      const meshDefinition = document.meshes[definition.mesh];
      for (const primitive of meshDefinition.primitives || []) {
        node.add(new THREE.Mesh(
          makeGeometry(primitive),
          new THREE.MeshStandardMaterial({ color: '#78906b', roughness: .96 })
        ));
      }
    }
    for (const child of definition.children || []) node.add(makeNode(child));
    return node;
  }

  const sceneDefinition = document.scenes[document.scene || 0];
  const scene = new THREE.Group();
  scene.name = 'TheHillsSourceGLBScene';
  for (const rootNode of sceneDefinition.nodes || []) scene.add(makeNode(rootNode));
  scene.updateMatrixWorld(true);
  return scene;
}

function makeSlopedLandscape(target) {
  const segments = 10;
  const positions = [];
  const indices = [];
  for (let row = 0; row <= segments; row++) {
    for (let column = 0; column <= segments; column++) {
      const x = target.minX + (target.maxX - target.minX) * column / segments;
      const z = target.minZ + (target.maxZ - target.minZ) * row / segments;
      positions.push(x, .1 * x + .05 * z, z);
    }
  }
  for (let row = 0; row < segments; row++) {
    for (let column = 0; column < segments; column++) {
      const a = row * (segments + 1) + column;
      const b = a + 1;
      const c = a + segments + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
}

test('the repository Hills GLB is a valid glTF 2.0 binary with scene geometry', () => {
  const buffer = fs.readFileSync('new-character/the_hills.glb');
  assert.equal(buffer.toString('utf8', 0, 4), 'glTF');
  assert.equal(buffer.readUInt32LE(4), 2);
  assert.equal(buffer.readUInt32LE(8), buffer.length);
  const jsonLength = buffer.readUInt32LE(12);
  assert.equal(buffer.readUInt32LE(16), 0x4e4f534a);
  const document = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength).trim());
  assert.ok(document.scenes?.length, 'the source GLB must contain a scene');
  assert.ok(document.meshes?.length, 'the source GLB must contain mesh geometry');
  assert.ok(document.nodes?.length, 'the source GLB must contain scene nodes');

  const nodeNames = document.nodes.map((node, index) => ({
    index, name: node.name || null, mesh: node.mesh ?? null
  }));
  const meshManifest = document.meshes.map((mesh, meshIndex) => {
    const node = nodeNames.find(entry => entry.mesh === meshIndex);
    const primitive = mesh.primitives?.[0];
    const accessor = document.accessors?.[primitive?.attributes?.POSITION];
    const min = accessor?.min || [0, 0, 0];
    const max = accessor?.max || [0, 0, 0];
    return {
      node: node?.name || null,
      mesh: mesh.name || null,
      vertices: accessor?.count || 0,
      size: max.map((value, axis) => value - min[axis])
    };
  }).sort((a, b) => b.size[0] * b.size[2] - a.size[0] * a.size[2]);
  console.log('THE_HILLS_MESH_MANIFEST ' + JSON.stringify({
    nodes: nodeNames.map(({ index, name, mesh }) => ({
      index, name, mesh,
      matrix: document.nodes[index].matrix || null,
      translation: document.nodes[index].translation || null,
      rotation: document.nodes[index].rotation || null,
      scale: document.nodes[index].scale || null,
      children: document.nodes[index].children || []
    })),
    meshCount: document.meshes.length,
    meshes: meshManifest.slice(0, 24)
  }));
});

test('the real Hills GLB produces a walkable surface and a valid mage/battlefield placement', () => {
  const source = loadSourceGlbScene(fs.readFileSync('new-character/the_hills.glb'));
  const fitted = fitHillsWorldAsset(source);
  const surface = buildHillsWorldSurface(fitted.root);
  const placement = findBestSiegePlacement(surface);
  console.log('THE_HILLS_SIEGE_PLACEMENT ' + JSON.stringify({
    mapCoverage: surface.coverage,
    sampledTriangles: surface.triangleCount,
    offset: placement.offset,
    wizardStart: placement.player,
    elevationAboveBattlefield: placement.elevation,
    averageFormationSlope: placement.averageSlope,
    lineOfSightPenalty: placement.obstructionPenalty,
    score: placement.score
  }));

  assert.ok(surface.coverage > .5, 'the imported terrain should cover most of its map footprint');
  assert.ok(surface.triangleCount > 1_000, 'the surface should be sampled from real GLB triangles');
  assert.ok(placement.elevation > 25, 'the mage must remain clearly elevated above both armies');
  assert.ok(placement.player.y > 10, 'the selected overlook must sit on natural high ground');
  assert.ok(placement.averageSlope < .25, 'army formations must occupy relatively level terrain');
  assert.ok(placement.obstructionPenalty < 2, 'the mage must retain a clear view over the valley');
  assert.ok(placement.player.x >= HILLS_WORLD_TARGET.minX);
  assert.ok(placement.player.x <= HILLS_WORLD_TARGET.maxX);
  assert.ok(placement.player.z >= HILLS_WORLD_TARGET.minZ);
  assert.ok(placement.player.z <= HILLS_WORLD_TARGET.maxZ);

  const vantage = findBestHillsWizardVantage(surface, placement);
  assert.ok(Number.isFinite(vantage.y), 'the wizard must be grounded against an exact source triangle');
  assert.ok(vantage.elevationAboveBattlefield > 25, 'the wizard must remain visibly above the armies');
  assert.ok(vantage.averageSlope < .55, 'the selected wizard position must avoid a steep exposed ridge');
  assert.ok(vantage.lineOfSightClearance > 1.15, 'the original GLB must not obstruct the camera corridor');
  assert.ok(vantage.distanceFromPreviousStart > 20, 'the wizard must move away from the visually obstructed starting point');
  assert.ok(vantage.horizontalDistanceToBattlefield < 150, 'the entire battlefield must remain comfortably within Fireball range');
  assert.ok(vantage.x >= HILLS_WORLD_TARGET.minX && vantage.x <= HILLS_WORLD_TARGET.maxX);
  assert.ok(vantage.z >= HILLS_WORLD_TARGET.minZ && vantage.z <= HILLS_WORLD_TARGET.maxZ);
  const camera = findHillsBattleCamera({ ...placement, player: vantage });
  assert.ok(camera.viewPitch < THREE.MathUtils.degToRad(-12), 'the view must look down toward the valley');
  assert.ok(camera.viewPitch > THREE.MathUtils.degToRad(-30), 'the view must retain enough forward horizon to read the formations');
  assert.equal(camera.target.x, placement.offset.x);
  assert.equal(camera.target.z, placement.offset.z - 76);
  assert.ok(camera.horizontalDistance > 50);
  console.log('THE_HILLS_WIZARD_VANTAGE ' + JSON.stringify({
    position: { x: vantage.x, y: vantage.y, z: vantage.z },
    elevationAboveBattlefield: vantage.elevationAboveBattlefield,
    slope: vantage.averageSlope,
    lineOfSightClearance: vantage.lineOfSightClearance,
    distanceFromPreviousStart: vantage.distanceFromPreviousStart,
    viewPitchDegrees: THREE.MathUtils.radToDeg(camera.viewPitch)
  }));
});

test('the supplied landscape is fitted to the intended map and battlefield footprint', () => {
  const source = new THREE.Group();
  const terrain = new THREE.Mesh(
    new THREE.BoxGeometry(120, 12, 100),
    new THREE.MeshStandardMaterial()
  );
  terrain.position.set(13, 9, -7);
  source.add(terrain);

  const fitted = fitHillsWorldAsset(source);
  const bounds = new THREE.Box3().setFromObject(fitted.root);
  closeTo(bounds.min.x, HILLS_WORLD_TARGET.minX);
  closeTo(bounds.max.x, HILLS_WORLD_TARGET.maxX);
  closeTo(bounds.min.z, HILLS_WORLD_TARGET.minZ);
  closeTo(bounds.max.z, HILLS_WORLD_TARGET.maxZ);
  closeTo(bounds.min.y, HILLS_WORLD_TARGET.baseY);
  closeTo(bounds.max.y, HILLS_WORLD_TARGET.baseY + HILLS_WORLD_TARGET.height);
  assert.equal(fitted.root.name, 'TheHills_OnlyWorldMap');
  assert.equal(terrain.castShadow, false);
  assert.equal(terrain.receiveShadow, true);
  assert.equal(terrain.userData.hillsWorldStatic, true);
});

test('the Hills surface samples walkable height and slope from source mesh triangles', () => {
  const target = {
    minX: 0, maxX: 10,
    minZ: 0, maxZ: 10,
    baseY: 0, height: 10
  };
  const root = new THREE.Group();
  const terrain = makeSlopedLandscape(target);
  root.add(terrain);
  root.updateMatrixWorld(true);

  const surface = buildHillsWorldSurface(root, target, 1);
  closeTo(surface.getHeightAt(5, 5), .75, .015);
  closeTo(surface.getExactHeightAt(5, 5), .75, .015);
  closeTo(surface.getSlopeAt(5, 5, 1), Math.hypot(.1, .05), .02);
  assert.equal(surface.meshes.length, 1);
  assert.ok(surface.coverage > .98);
  assert.ok(surface.triangleCount >= 200);
});

test('the battlefield placement solver selects a raised natural overlook above a flatter valley', () => {
  const bounds = {
    minX: HILLS_WORLD_TARGET.minX,
    maxX: HILLS_WORLD_TARGET.maxX,
    minZ: HILLS_WORLD_TARGET.minZ,
    maxZ: HILLS_WORLD_TARGET.maxZ
  };
  const heightAt = (x, z) => {
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) return null;
    const dx = (x - 20) / 30;
    const dz = (z + 10) / 15;
    return 48 * Math.exp(-.5 * (dx * dx + dz * dz));
  };
  const surface = {
    bounds,
    sampleHeightAt: heightAt,
    getSlopeAt(x, z, radius = 3) {
      const left = heightAt(x - radius, z);
      const right = heightAt(x + radius, z);
      const back = heightAt(x, z - radius);
      const front = heightAt(x, z + radius);
      if ([left, right, back, front].some(value => value === null)) return Infinity;
      return Math.hypot(
        (right - left) / (radius * 2),
        (front - back) / (radius * 2)
      );
    }
  };

  const placement = findBestSiegePlacement(surface);
  assert.ok(placement.elevation > 10);
  assert.ok(placement.averageSlope < .25);
  assert.ok(Number.isFinite(placement.score));
  assert.ok(heightAt(placement.player.x, placement.player.z) > 15);
  assert.ok(placement.offset.x >= bounds.minX + 64);
  assert.ok(placement.offset.x <= bounds.maxX - 64);
  assert.ok(placement.offset.z >= bounds.minZ + 130);
  assert.ok(placement.offset.z <= bounds.maxZ - 15);
});

test('the placement solver rejects a map with no continuous, walkable battlefield', () => {
  const surface = {
    bounds: {
      minX: HILLS_WORLD_TARGET.minX,
      maxX: HILLS_WORLD_TARGET.maxX,
      minZ: HILLS_WORLD_TARGET.minZ,
      maxZ: HILLS_WORLD_TARGET.maxZ
    },
    sampleHeightAt: () => null,
    getSlopeAt: () => Infinity
  };
  assert.throws(() => findBestSiegePlacement(surface), /continuous, walkable valley/);
});

test('the fitted Hills scene can be mounted once into the Three.js world scene', () => {
  const scene = new THREE.Scene();
  const source = new THREE.Mesh(
    new THREE.BoxGeometry(32, 8, 24),
    new THREE.MeshStandardMaterial()
  );

  const mounted = mountHillsWorldAsset(scene, source);
  assert.equal(mounted.root.parent, scene);
  assert.equal(scene.getObjectByName('TheHills_OnlyWorldMap'), mounted.root);
  assert.ok(mounted.metrics.appliedScale.x > 0);
  assert.ok(mounted.metrics.appliedScale.y > 0);
  assert.ok(mounted.metrics.appliedScale.z > 0);
});

test('the Hills fitter rejects missing or dimensionless scene geometry', () => {
  assert.throws(() => fitHillsWorldAsset(null), /Object3D/);
  assert.throws(() => fitHillsWorldAsset(new THREE.Group()), /measurable geometry/);

  const flatLine = new THREE.Mesh(
    new THREE.BoxGeometry(0, 4, 12),
    new THREE.MeshStandardMaterial()
  );
  assert.throws(() => fitHillsWorldAsset(flatLine), /non-zero horizontal dimensions/);
});
