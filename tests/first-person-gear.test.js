import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { fitFirstPersonGearModel } from '../src/first-person-gear.js';

function inspectGlb(path) {
  const buffer = fs.readFileSync(path);
  assert.equal(buffer.toString('utf8', 0, 4), 'glTF', path + ' must be a GLB binary');
  assert.equal(buffer.readUInt32LE(4), 2, path + ' must use glTF 2.0');
  assert.equal(buffer.readUInt32LE(8), buffer.length, path + ' header length must match the file');
  const jsonLength = buffer.readUInt32LE(12);
  const jsonType = buffer.readUInt32LE(16);
  assert.equal(jsonType, 0x4e4f534a, path + ' must start with a JSON chunk');
  return JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength).trim());
}

test('the replacement golden staff and spellbook GLBs are valid scene assets', () => {
  const staff = inspectGlb('new-character/golden_daim_staff.glb');
  const book = inspectGlb('new-character/the_paladins_big_book_of_spells.glb');
  assert.ok(staff.scenes?.length && staff.meshes?.length, 'staff must contain a scene and meshes');
  assert.ok(book.scenes?.length && book.meshes?.length, 'book must contain a scene and meshes');
  assert.ok(staff.materials?.length, 'staff must retain its authored materials');
  assert.ok(book.materials?.length, 'book must retain its authored materials');
});

test('the staff fit keeps its ground pivot and produces the calibrated height', () => {
  const source = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 4, .5),
    new THREE.MeshStandardMaterial()
  );
  mesh.position.set(3, 5, -2);
  source.add(mesh);

  const fitted = fitFirstPersonGearModel(source, {
    axis: 'y', targetSize: 1.8, pivot: 'bottom', name: 'StaffTest'
  });
  const bounds = new THREE.Box3().setFromObject(fitted.root);
  assert.ok(Math.abs(bounds.min.y) < 1e-5);
  assert.ok(Math.abs(bounds.max.y - 1.8) < 1e-5);
  assert.ok(Math.abs(bounds.getCenter(new THREE.Vector3()).x) < 1e-5);
  assert.equal(fitted.root.name, 'StaffTest');
});

test('the spellbook fit centers the open book and calibrates its width', () => {
  const source = new THREE.Mesh(
    new THREE.BoxGeometry(4, 2.5, 1.5),
    new THREE.MeshStandardMaterial()
  );
  source.position.set(-8, 3, 5);
  const fitted = fitFirstPersonGearModel(source, {
    axis: 'x', targetSize: .9, pivot: 'center', name: 'BookTest'
  });
  const bounds = new THREE.Box3().setFromObject(fitted.root);
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  assert.ok(Math.abs(center.x) < 1e-5);
  assert.ok(Math.abs(center.y) < 1e-5);
  assert.ok(Math.abs(center.z) < 1e-5);
  assert.ok(Math.abs(size.x - .9) < 1e-5);
});

test('the gear fitter rejects scenes without measurable geometry', () => {
  assert.throws(() => fitFirstPersonGearModel(null), /Object3D/);
  assert.throws(() => fitFirstPersonGearModel(new THREE.Group()), /measurable geometry/);
  assert.throws(() => fitFirstPersonGearModel(
    new THREE.Mesh(new THREE.BoxGeometry(0, 1, 1), new THREE.MeshStandardMaterial()),
    { axis: 'x' }
  ), /fit axis/);
});
