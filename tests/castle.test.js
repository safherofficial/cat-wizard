import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { CASTLE_PART_LAYOUT, buildDestructibleCastle } from '../src/castle.js';

test('the storybook castle has a stable, immutable modular layout', () => {
  assert.equal(CASTLE_PART_LAYOUT.length, 11);
  assert.ok(Object.isFrozen(CASTLE_PART_LAYOUT));
  assert.ok(CASTLE_PART_LAYOUT.every(part => Object.isFrozen(part)));
  assert.equal(CASTLE_PART_LAYOUT.filter(part => part.role === 'tower').length, 4);
  assert.equal(CASTLE_PART_LAYOUT.filter(part => part.role.endsWith('wall')).length, 5);
  assert.ok(CASTLE_PART_LAYOUT.some(part => part.role === 'gatehouse'));
  assert.ok(CASTLE_PART_LAYOUT.some(part => part.role === 'keep'));
});

test('the castle registers separately targetable and destructible sections', () => {
  const game = {
    scene: new THREE.Scene(),
    props: [],
    obstacles: []
  };
  const castle = buildDestructibleCastle(game);

  assert.equal(castle.parts.length, CASTLE_PART_LAYOUT.length);
  assert.equal(game.props.length, CASTLE_PART_LAYOUT.length);
  assert.ok(game.obstacles.length > castle.parts.length);
  assert.equal(castle.foundation.parent, game.scene);
  assert.ok(castle.foundation.children.length >= 9);
  const approachPavers = castle.foundation.children.filter(child =>
    child.isMesh && child.geometry?.type === 'BoxGeometry' &&
    Math.abs(child.position.z) > 7
  );
  assert.equal(approachPavers.length, 7,
    'the castle approach belongs to the castle foundation and follows its imported-map ground height');

  for (const part of castle.parts) {
    assert.equal(part.kind, 'castle');
    assert.ok(part.hp > 0 && part.initialHp >= part.hp);
    assert.ok(part.group.parent === game.scene);
    assert.ok(part.group.children.length >= 2);
    assert.ok(part.collisionEntries.length > 0);
    assert.ok(part.collisionEntries.every(entry =>
      entry.fixed &&
      entry.target === part &&
      Number.isFinite(entry.x) &&
      Number.isFinite(entry.z) &&
      Number.isFinite(entry.projectileCenterY) &&
      Number.isFinite(entry.radius) &&
      entry.playerCollision !== entry.projectileCollision
    ));
    assert.ok(part.collisionEntries.some(entry => entry.playerCollision));
    assert.ok(part.collisionEntries.some(entry => entry.projectileCollision));
  }
});

test('the castle footprint and all target colliders remain within the intended arena landmark zone', () => {
  const game = {
    scene: new THREE.Scene(),
    props: [],
    obstacles: []
  };
  const castle = buildDestructibleCastle(game);

  assert.ok(castle.center.z < -100);
  assert.ok(castle.width > 16 && castle.depth > 14);
  for (const part of castle.parts) {
    assert.ok(part.group.position.x >= -7 && part.group.position.x <= 7);
    assert.ok(part.group.position.z >= -118 && part.group.position.z <= -106);
  }
});
