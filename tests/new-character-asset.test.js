import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const assetPath = fileURLToPath(new URL('../public/assets/new-character.glb', import.meta.url));
const requiredAnimations = ['Cast', 'Hit', 'Idle', 'Run', 'Walk'];

function readGlbJson(path) {
  const bytes = readFileSync(path);
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF', 'asset must be a GLB container');
  assert.equal(bytes.readUInt32LE(4), 2, 'asset must use glTF 2.0');
  assert.equal(bytes.readUInt32LE(8), bytes.length, 'GLB total length must match the file size');

  const jsonChunkLength = bytes.readUInt32LE(12);
  const jsonChunkType = bytes.readUInt32LE(16);
  assert.equal(jsonChunkType, 0x4e4f534a, 'first GLB chunk must contain JSON');

  const json = JSON.parse(bytes.toString('utf8', 20, 20 + jsonChunkLength).replace(/[\\0\\t\\r\\n ]+$/g, ''));
  return { bytes, json };
}

test('replacement wizard ships as a compact embedded GLB asset', () => {
  const { bytes, json } = readGlbJson(assetPath);

  assert.ok(bytes.length > 100_000);
  assert.ok(bytes.length < 8 * 1024 * 1024, 'runtime model should remain below 8 MB');
  assert.ok(Array.isArray(json.meshes) && json.meshes.length >= 1);
  assert.ok(Array.isArray(json.skins) && json.skins.length >= 1);
  assert.ok(json.skins[0].joints.length >= 50, 'humanoid rig should retain its joints');
  assert.ok(Array.isArray(json.images) && json.images.length >= 1, 'base-color texture must be embedded');
  assert.ok(json.images.some(image => image.mimeType === 'image/png' && Number.isInteger(image.bufferView)));
});

test('replacement wizard provides all five game animation clips', () => {
  const { json } = readGlbJson(assetPath);
  const animations = json.animations || [];
  const names = animations.map(animation => animation.name).sort();

  assert.deepEqual(names, requiredAnimations);
  for (const animation of animations) {
    assert.ok(animation.channels?.length > 0, animation.name + ' must animate at least one node');
    assert.ok(animation.samplers?.length > 0, animation.name + ' must contain animation samplers');
  }
});
