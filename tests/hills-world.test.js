import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  fitHillsWorldAsset,
  HILLS_WORLD_TARGET,
  mountHillsWorldAsset
} from '../src/hills-world.js';

const closeTo = (actual, expected, tolerance = 1e-4) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${actual} to be close to ${expected}`);

test('the hills GLB is fitted to the full siege map and battlefield footprint', () => {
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
  assert.equal(fitted.root.name, 'HillsWorldMapAndBattlefield');
  assert.equal(terrain.castShadow, false);
  assert.equal(terrain.receiveShadow, true);
  assert.equal(terrain.userData.hillsWorldStatic, true);
});

test('the fitted hills asset can be mounted once into the Three.js world scene', () => {
  const scene = new THREE.Scene();
  const source = new THREE.Mesh(
    new THREE.BoxGeometry(32, 8, 24),
    new THREE.MeshStandardMaterial()
  );

  const mounted = mountHillsWorldAsset(scene, source);
  assert.equal(mounted.root.parent, scene);
  assert.equal(scene.getObjectByName('HillsWorldMapAndBattlefield'), mounted.root);
  assert.ok(mounted.metrics.appliedScale.x > 0);
  assert.ok(mounted.metrics.appliedScale.y > 0);
  assert.ok(mounted.metrics.appliedScale.z > 0);
});

test('the hills fitter rejects missing or dimensionless scene geometry', () => {
  assert.throws(() => fitHillsWorldAsset(null), /Object3D/);
  assert.throws(() => fitHillsWorldAsset(new THREE.Group()), /measurable geometry/);

  const flatLine = new THREE.Mesh(
    new THREE.BoxGeometry(0, 4, 12),
    new THREE.MeshStandardMaterial()
  );
  assert.throws(() => fitHillsWorldAsset(flatLine), /non-zero horizontal dimensions/);
});
