import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { mergeStaticChildMeshes } from '../src/static-mesh-batching.js';

function triangle(material, x) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  mesh.position.x = x;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

test('static section meshes merge by material without changing their local world-space placement', () => {
  const root = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ color: '#b9b19f' });
  const trim = new THREE.MeshStandardMaterial({ color: '#d4c9b0' });
  root.add(triangle(stone, -2));
  root.add(triangle(stone, 2));
  root.add(triangle(trim, 0));

  const result = mergeStaticChildMeshes(root, { name: 'CastleSectionBatch' });
  assert.deepEqual(result, { sourceMeshes: 3, batches: 2, reducedDrawCalls: 1 });
  assert.equal(root.children.length, 2);
  assert.ok(root.children.every(mesh => mesh.isMesh));
  assert.ok(root.children.every(mesh => mesh.castShadow && mesh.receiveShadow));

  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  assert.ok(Math.abs(bounds.min.x + 2.5) < 1e-6);
  assert.ok(Math.abs(bounds.max.x - 2.5) < 1e-6);
  assert.ok(root.children.some(mesh => mesh.material === stone));
  assert.ok(root.children.some(mesh => mesh.material === trim));

  root.traverse(node => node.geometry?.dispose());
  stone.dispose();
  trim.dispose();
});


test('incompatible vertex layouts fall back to their original meshes without losing the structure', () => {
  const root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial();
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, 1, 0, 0, 0, 1, 0
  ], 3));
  const triangle = new THREE.Mesh(geometry, material);
  root.add(box, triangle);

  const result = mergeStaticChildMeshes(root);
  assert.equal(result.mergeFailed, true);
  assert.equal(root.children.length, 2);
  assert.equal(root.children[0], box);
  assert.equal(root.children[1], triangle);

  box.geometry.dispose();
  triangle.geometry.dispose();
  material.dispose();
});

test('single meshes and non-static animated/instanced objects are left untouched', () => {
  const root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial();
  const one = triangle(material, 0);
  const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 2);
  root.add(one, instanced);
  const result = mergeStaticChildMeshes(root);
  assert.deepEqual(result, { sourceMeshes: 1, batches: 1 });
  assert.equal(root.children[0], one);
  assert.equal(root.children[1], instanced);
  one.geometry.dispose();
  instanced.geometry.dispose();
  material.dispose();
});
