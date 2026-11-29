import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const runtimeAssetPath = fileURLToPath(new URL('../public/assets/soldier-rigged.glb', import.meta.url));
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
  return { bytes, json, binaryOffset: findBinaryChunkOffset(bytes) };
}

function findBinaryChunkOffset(bytes) {
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkLength = bytes.readUInt32LE(offset);
    const chunkType = bytes.readUInt32LE(offset + 4);
    if (chunkType === 0x004e4942) return offset + 8;
    offset += 8 + chunkLength;
  }
  throw new Error('GLB binary chunk not found');
}

function readFloatVec4(glb, accessorIndex) {
  const accessor = glb.json.accessors[accessorIndex];
  assert.equal(accessor.componentType, 5126);
  assert.equal(accessor.type, 'VEC4');
  const view = glb.json.bufferViews[accessor.bufferView];
  const stride = view.byteStride || 16;
  const start = glb.binaryOffset + (view.byteOffset || 0) + (accessor.byteOffset || 0);
  return Array.from({ length: accessor.count }, (_, item) =>
    Array.from({ length: 4 }, (_, component) =>
      glb.bytes.readFloatLE(start + item * stride + component * 4)
    )
  );
}

test('the rigged runtime soldier remains compact and preserves the supplied source model', () => {
  assert.ok(statSync(runtimeAssetPath).size > 40_000);
  assert.ok(statSync(runtimeAssetPath).size < 160_000, 'rigged army model must remain lightweight');
  assert.ok(readFileSync(sourceAssetPath).length > 10_000, 'the untouched original source GLB remains available');
});

test('the rigged soldier provides textured metal surfaces and a complete weighted skeleton', () => {
  const glb = readGlb(runtimeAssetPath);
  const { json } = glb;
  assert.equal(json.asset?.version, '2.0');
  assert.equal(json.meshes?.length, 1);
  assert.equal(json.meshes[0].primitives?.length, 1);
  const primitive = json.meshes[0].primitives[0];
  assert.ok(Number.isInteger(primitive.attributes.POSITION));
  assert.ok(Number.isInteger(primitive.attributes.TEXCOORD_0));
  assert.ok(Number.isInteger(primitive.attributes.JOINTS_0), 'vertices must carry bone indices');
  assert.ok(Number.isInteger(primitive.attributes.WEIGHTS_0), 'vertices must carry skin weights');
  assert.ok(Number.isInteger(primitive.material));

  assert.equal(json.skins?.length, 1, 'runtime soldier must export one skin');
  const skin = json.skins[0];
  assert.equal(skin.joints.length, 20, 'the rig includes torso, head, both arms and both legs');
  const nodeNames = new Set(json.nodes.map(node => node.name).filter(Boolean));
  for (const required of ['root', 'pelvis', 'spine', 'chest', 'neck', 'head', 'upper_arm.L', 'forearm.L', 'hand.L', 'thigh.L', 'shin.L', 'foot.L', 'upper_arm.R', 'forearm.R', 'hand.R', 'thigh.R', 'shin.R', 'foot.R']) {
    assert.ok(nodeNames.has(required), 'missing required bone ' + required);
  }
  const weightAccessor = json.accessors[primitive.attributes.WEIGHTS_0];
  const jointAccessor = json.accessors[primitive.attributes.JOINTS_0];
  assert.equal(weightAccessor.count, json.accessors[primitive.attributes.POSITION].count);
  assert.equal(jointAccessor.count, weightAccessor.count);
  const weights = readFloatVec4(glb, primitive.attributes.WEIGHTS_0);
  for (const vertexWeights of weights) {
    assert.ok(vertexWeights.every(value => Number.isFinite(value) && value >= 0));
    assert.ok(Math.abs(vertexWeights.reduce((sum, value) => sum + value, 0) - 1) < 0.0001,
      'each vertex must have normalized skin weights');
  }

  const material = json.materials[primitive.material];
  const pbr = material?.pbrMetallicRoughness;
  assert.ok(Number.isInteger(pbr?.baseColorTexture?.index), 'base color texture must be embedded');
  assert.ok(Number.isInteger(pbr?.metallicRoughnessTexture?.index), 'metalness mask must be embedded');
  assert.equal(json.images?.length, 2);
  assert.ok(json.images.every(image => image.mimeType === 'image/png' && Number.isInteger(image.bufferView)));
  assert.equal(json.skins[0].joints.length, 20);
  assert.equal(json.animations?.length || 0, 0);
});
