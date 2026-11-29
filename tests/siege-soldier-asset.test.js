import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const runtimeAssetPath = fileURLToPath(new URL('../public/assets/soldier.glb', import.meta.url));
const sourceAssetPath = fileURLToPath(new URL('../new-character/soldier.glb', import.meta.url));

function readGlb(path) {
  const bytes = readFileSync(path);
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF', 'asset must use the GLB container');
  assert.equal(bytes.readUInt32LE(4), 2, 'asset must use glTF 2.0');
  assert.equal(bytes.readUInt32LE(8), bytes.length, 'declared GLB size must match the file');

  let offset = 12;
  let json = null;
  while (offset + 8 <= bytes.length) {
    const chunkLength = bytes.readUInt32LE(offset);
    const chunkType = bytes.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    assert.ok(chunkStart + chunkLength <= bytes.length, 'GLB chunk must fit inside the asset');
    if (chunkType === 0x4e4f534a) {
      json = JSON.parse(bytes.toString('utf8', chunkStart, chunkStart + chunkLength).replace(/[\0\t\r\n ]+$/g, ''));
    }
    offset = chunkStart + chunkLength;
  }
  assert.ok(json, 'GLB must contain a JSON document');
  return { bytes, json };
}

test('the runtime army model is an exact copy of the supplied compact soldier GLB', () => {
  assert.ok(statSync(runtimeAssetPath).size > 10_000);
  assert.ok(statSync(runtimeAssetPath).size < 200_000, 'army model must remain lightweight');
  assert.deepEqual(readFileSync(runtimeAssetPath), readFileSync(sourceAssetPath));
});

test('the soldier provides textured metal surfaces for faction-specific armor tinting', () => {
  const { json } = readGlb(runtimeAssetPath);
  assert.equal(json.asset?.version, '2.0');
  assert.equal(json.meshes?.length, 1);
  assert.equal(json.meshes[0].primitives?.length, 1);
  const primitive = json.meshes[0].primitives[0];
  assert.ok(Number.isInteger(primitive.attributes.POSITION));
  assert.ok(Number.isInteger(primitive.attributes.TEXCOORD_0));
  assert.ok(Number.isInteger(primitive.material));

  const material = json.materials[primitive.material];
  const pbr = material?.pbrMetallicRoughness;
  assert.ok(Number.isInteger(pbr?.baseColorTexture?.index), 'base color texture must be embedded');
  assert.ok(Number.isInteger(pbr?.metallicRoughnessTexture?.index), 'metalness mask must be embedded');
  assert.equal(json.images?.length, 2);
  assert.ok(json.images.every(image => image.mimeType === 'image/png' && Number.isInteger(image.bufferView)));
  assert.equal(json.skins?.length || 0, 0, 'the source is a static soldier and does not require skeletal animation');
  assert.equal(json.animations?.length || 0, 0);
});
