import assert from 'node:assert/strict';
import test from 'node:test';
import { disableSkinnedMeshFrustumCulling, forceOpaqueCharacterMaterials } from '../src/character-rendering.js';

function makeCharacterRoot(nodes) {
  return {
    traverse(visitor) {
      visitor(this);
      nodes.forEach(visitor);
    }
  };
}

test('animated skinned meshes cannot disappear because of stale bind-pose bounds', () => {
  const hat = { name: 'Hat', isSkinnedMesh: true, frustumCulled: true };
  const body = { name: 'Body', isSkinnedMesh: true, frustumCulled: true };
  const book = { name: 'Book', isMesh: true, frustumCulled: true };
  const staff = { name: 'Staff', isMesh: true, frustumCulled: true };
  const root = makeCharacterRoot([hat, body, book, staff]);

  const changed = disableSkinnedMeshFrustumCulling(root);

  assert.equal(changed, 2, 'only skinned meshes should have culling disabled');
  assert.equal(hat.frustumCulled, false, 'Hat must remain visible while orbiting the camera');
  assert.equal(body.frustumCulled, false, 'animated body mesh must not rely on stale pose bounds');
  assert.equal(book.frustumCulled, true, 'rigid book keeps normal frustum culling');
  assert.equal(staff.frustumCulled, true, 'rigid staff keeps normal frustum culling');
});

test('character culling helper rejects an invalid root', () => {
  assert.throws(
    () => disableSkinnedMeshFrustumCulling(null),
    { name: 'TypeError' }
  );
});

test('opaque wizard materials use depth testing instead of transparent object sorting', () => {
  const sharedHatHeadMaterial = {
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    alphaTest: 0.5,
    needsUpdate: false
  };
  const hat = { name: 'Hat', isMesh: true, material: sharedHatHeadMaterial };
  const head = { name: 'Head', isMesh: true, material: sharedHatHeadMaterial };
  const bookMaterial = {
    transparent: false,
    opacity: 1,
    depthWrite: true,
    alphaTest: 0,
    needsUpdate: false
  };
  const book = { name: 'Book', isMesh: true, material: bookMaterial };
  const root = makeCharacterRoot([hat, head, book]);

  const normalized = forceOpaqueCharacterMaterials(root);

  assert.equal(normalized, 2, 'shared hat/head material should only be normalized once');
  assert.equal(sharedHatHeadMaterial.transparent, false);
  assert.equal(sharedHatHeadMaterial.opacity, 1);
  assert.equal(sharedHatHeadMaterial.depthWrite, true);
  assert.equal(sharedHatHeadMaterial.alphaTest, 0);
  assert.equal(sharedHatHeadMaterial.needsUpdate, true);
  assert.equal(bookMaterial.transparent, false, 'already opaque book material stays opaque');
});

test('opaque material helper rejects an invalid root', () => {
  assert.throws(
    () => forceOpaqueCharacterMaterials(null),
    { name: 'TypeError' }
  );
});
