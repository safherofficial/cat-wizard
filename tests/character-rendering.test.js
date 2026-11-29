import assert from 'node:assert/strict';
import test from 'node:test';
import { disableSkinnedMeshFrustumCulling } from '../src/character-rendering.js';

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
