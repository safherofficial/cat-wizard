import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { applyCastleBlastDamage, CASTLE_BLAST_DAMAGE_MULTIPLIER, CASTLE_PART_LAYOUT, buildDestructibleCastle } from '../src/castle.js';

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

  assert.equal(castle.parts.length, CASTLE_PART_LAYOUT.length + 1);
  assert.equal(castle.sections.length, CASTLE_PART_LAYOUT.length);
  assert.equal(game.props.length, CASTLE_PART_LAYOUT.length + 1);
  assert.equal(castle.foundationPart.group, castle.foundation);
  assert.equal(castle.foundationPart.kind, 'castle');
  assert.equal(castle.foundationPart.castlePartId, 'foundation');
  assert.equal(castle.foundationPart.projectileCollision, false);
  assert.ok(castle.foundationPart.hp > 0);
  assert.equal(castle.foundationPart.collisionEntries.length, 0);
  assert.ok(game.obstacles.length > castle.parts.length);
  assert.equal(castle.foundation.parent, game.scene);
  assert.ok(castle.foundation.children.length >= 9);
  const approachPavers = castle.foundation.children.filter(child =>
    child.isMesh && child.geometry?.type === 'BoxGeometry' &&
    Math.abs(child.position.z) > 7
  );
  assert.equal(approachPavers.length, 7,
    'the castle approach belongs to the castle foundation and follows its imported-map ground height');

  for (const part of castle.sections) {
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

test('three Fireballs can demolish every castle section and the foundation', () => {
  const game = {
    scene: new THREE.Scene(),
    props: [],
    obstacles: []
  };
  const castle = buildDestructibleCastle(game);
  const baseDamage = 1.25;

  assert.equal(CASTLE_BLAST_DAMAGE_MULTIPLIER, 2.8);
  for (let cast = 0; cast < 3; cast++) {
    for (const part of castle.parts) {
      if (part.destroyed) continue;
      const result = applyCastleBlastDamage(part, baseDamage);
      assert.equal(result.changed, true);
      assert.equal(result.appliedDamage, baseDamage * CASTLE_BLAST_DAMAGE_MULTIPLIER);
      if (result.shouldDestroy) part.destroyed = true;
    }
  }
  assert.ok(castle.parts.every(part => part.destroyed),
    'three well-placed siege blasts must be able to collapse the complete 12-part castle');
  assert.ok(castle.parts.every(part => part.hp === 0));
  assert.equal(applyCastleBlastDamage(castle.parts[0], baseDamage).changed, false,
    'destroyed sections cannot receive further damage');
});

test('a direct Fireball hit can destroy a tower in one impact', () => {
  const game = {
    scene: new THREE.Scene(),
    props: [],
    obstacles: []
  };
  const castle = buildDestructibleCastle(game);
  const tower = castle.sections.find(part => part.castlePartId === 'front-left-tower');
  const directHitDamage = 1.25 * 1.35;
  const result = applyCastleBlastDamage(tower, directHitDamage);

  assert.equal(result.shouldDestroy, true);
  assert.equal(result.remainingHp, 0);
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
