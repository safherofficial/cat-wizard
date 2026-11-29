import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const assetPath = fileURLToPath(new URL('../public/assets/new-character.glb', import.meta.url));
const requiredAnimations = ['Cast', 'Hit', 'Idle', 'Run', 'Walk'];

function readGlb(path) {
  const bytes = readFileSync(path);
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF', 'asset must be a GLB container');
  assert.equal(bytes.readUInt32LE(4), 2, 'asset must use glTF 2.0');
  assert.equal(bytes.readUInt32LE(8), bytes.length, 'GLB total length must match the file size');

  let offset = 12;
  let json = null;
  let binaryOffset = -1;
  let binaryLength = 0;
  while (offset + 8 <= bytes.length) {
    const chunkLength = bytes.readUInt32LE(offset);
    const chunkType = bytes.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    assert.ok(chunkStart + chunkLength <= bytes.length, 'GLB chunk must fit inside the file');
    if (chunkType === 0x4e4f534a) {
      json = JSON.parse(bytes.toString('utf8', chunkStart, chunkStart + chunkLength).replace(/[\0\t\r\n ]+$/g, ''));
    } else if (chunkType === 0x004e4942) {
      binaryOffset = chunkStart;
      binaryLength = chunkLength;
    }
    offset = chunkStart + chunkLength;
  }
  assert.ok(json, 'GLB JSON chunk must exist');
  assert.ok(binaryOffset >= 0, 'GLB binary chunk must exist');
  return { bytes, json, binaryOffset, binaryLength };
}

function readFloatAccessor(glb, accessorIndex) {
  const accessor = glb.json.accessors[accessorIndex];
  assert.equal(accessor.componentType, 5126, 'animation rotation accessor must use FLOAT values');
  const components = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 })[accessor.type];
  assert.ok(components, 'accessor type must be supported');
  const view = glb.json.bufferViews[accessor.bufferView];
  const stride = view.byteStride || components * 4;
  const start = glb.binaryOffset + (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const values = [];
  for (let item = 0; item < accessor.count; item += 1) {
    const row = [];
    for (let component = 0; component < components; component += 1) {
      row.push(glb.bytes.readFloatLE(start + item * stride + component * 4));
    }
    values.push(row);
  }
  return values;
}

function readAccessor(glb, accessorIndex) {
  const accessor = glb.json.accessors[accessorIndex];
  const components = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 })[accessor.type];
  assert.ok(components, 'accessor type must be supported');
  const view = glb.json.bufferViews[accessor.bufferView];
  const componentBytes = ({ 5121: 1, 5123: 2, 5125: 4, 5126: 4 })[accessor.componentType];
  assert.ok(componentBytes, 'accessor component type must be supported');
  const stride = view.byteStride || components * componentBytes;
  const start = glb.binaryOffset + (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const values = [];

  for (let item = 0; item < accessor.count; item += 1) {
    const row = [];
    for (let component = 0; component < components; component += 1) {
      const offset = start + item * stride + component * componentBytes;
      let value;
      if (accessor.componentType === 5121) value = glb.bytes.readUInt8(offset);
      else if (accessor.componentType === 5123) value = glb.bytes.readUInt16LE(offset);
      else if (accessor.componentType === 5125) value = glb.bytes.readUInt32LE(offset);
      else value = glb.bytes.readFloatLE(offset);
      if (accessor.normalized && accessor.componentType === 5121) value /= 255;
      if (accessor.normalized && accessor.componentType === 5123) value /= 65535;
      row.push(value);
    }
    values.push(row);
  }
  return values;
}

function jsonGlbAccessorView(json) {
  // Animation accessors are decoded from the current GLB binary chunk below;
  // this helper is intentionally not used for structure-only assertions.
  return json;
}

function quaternionAngleDegrees(a, b) {
  const dot = Math.min(1, Math.abs(a.reduce((sum, value, index) => sum + value * b[index], 0)));
  return 2 * Math.acos(dot) * 180 / Math.PI;
}

test('replacement wizard ships as a compact embedded GLB asset', () => {
  const { bytes, json } = readGlb(assetPath);

  assert.ok(statSync(assetPath).size > 100_000);
  assert.ok(bytes.length < 8 * 1024 * 1024, 'runtime model should remain below 8 MB');
  assert.ok(Array.isArray(json.meshes) && json.meshes.length >= 1);
  assert.ok(Array.isArray(json.skins) && json.skins.length >= 1);
  assert.ok(json.skins[0].joints.length >= 50, 'humanoid rig should retain its joints');
  assert.ok(Array.isArray(json.images) && json.images.length >= 1, 'base-color texture must be embedded');
  assert.ok(json.images.some(image => image.mimeType === 'image/png' && Number.isInteger(image.bufferView)));
});

test('replacement wizard provides all five game animation clips', () => {
  const { json } = readGlb(assetPath);
  const animations = json.animations || [];
  const names = animations.map(animation => animation.name).sort();

  assert.deepEqual(names, requiredAnimations);
  for (const animation of animations) {
    assert.ok(animation.channels?.length > 0, animation.name + ' must animate at least one node');
    assert.ok(animation.samplers?.length > 0, animation.name + ' must contain animation samplers');
  }
});

test('staff is exported as a child of the hand bone, not as a floating root prop', () => {
  const { json } = readGlb(assetPath);
  const nodes = json.nodes || [];
  const staffIndex = nodes.findIndex(node => /^staff(?:\.|$)/i.test(node.name || ''));
  assert.ok(staffIndex >= 0, 'GLB must contain the supplied Staff mesh node');

  const parents = new Map();
  nodes.forEach((node, parentIndex) => {
    for (const childIndex of node.children || []) parents.set(childIndex, parentIndex);
  });
  const parentIndex = parents.get(staffIndex);
  assert.notEqual(parentIndex, undefined, 'Staff must have a parent node');
  assert.match(nodes[parentIndex].name || '', /^hand\.[LR]$/i, 'Staff must be bone-parented to a humanoid hand');
});

test('Hat is rigidly skinned to the head joint without stray arm or torso influences', () => {
  const glb = readGlb(assetPath);
  const nodes = glb.json.nodes || [];
  const hatIndex = nodes.findIndex(node => node.name === 'Hat');
  const headIndex = nodes.findIndex(node => node.name === 'spine.006');
  assert.ok(hatIndex >= 0, 'Hat mesh node must exist');
  assert.ok(headIndex >= 0, 'head joint spine.006 must exist');

  const hat = nodes[hatIndex];
  assert.ok(Number.isInteger(hat.skin), 'Hat must keep an armature skin');
  const skin = glb.json.skins[hat.skin];
  const headJointIndex = skin.joints.indexOf(headIndex);
  assert.ok(headJointIndex >= 0, 'Hat skin must include the head joint');

  const mesh = glb.json.meshes[hat.mesh];
  assert.ok(mesh?.primitives?.length > 0, 'Hat must have renderable geometry');
  for (const primitive of mesh.primitives) {
    const jointAccessor = primitive.attributes.JOINTS_0;
    const weightAccessor = primitive.attributes.WEIGHTS_0;
    assert.ok(Number.isInteger(jointAccessor), 'Hat vertices must have joint indices');
    assert.ok(Number.isInteger(weightAccessor), 'Hat vertices must have skin weights');

    const joints = readAccessor(glb, jointAccessor);
    const weights = readAccessor(glb, weightAccessor);
    assert.equal(joints.length, weights.length, 'Hat joint/weight vertex counts must match');
    for (let vertex = 0; vertex < joints.length; vertex += 1) {
      const strongest = weights[vertex].indexOf(Math.max(...weights[vertex]));
      assert.equal(
        joints[vertex][strongest],
        headJointIndex,
        'every Hat vertex must be influenced primarily by spine.006'
      );
      assert.ok(
        weights[vertex][strongest] >= 0.999,
        'Hat must be rigidly weighted to the head (no arm/breast deformation)'
      );
    }
  }
});


test('Hat and Head use opaque materials so transparent sorting cannot hide the hat', () => {
  const { json } = readGlb(assetPath);
  const nodes = json.nodes || [];
  const materials = json.materials || [];

  for (const meshName of ['Hat', 'Head']) {
    const node = nodes.find(item => item.name === meshName);
    assert.ok(node, meshName + ' mesh node must exist');
    const mesh = json.meshes[node.mesh];
    assert.ok(mesh?.primitives?.length > 0, meshName + ' must contain renderable geometry');

    for (const primitive of mesh.primitives) {
      assert.ok(Number.isInteger(primitive.material), meshName + ' primitive must have an explicit material');
      const material = materials[primitive.material];
      assert.ok(material, meshName + ' material must exist');
      assert.equal(
        material.alphaMode || 'OPAQUE',
        'OPAQUE',
        meshName + ' must use depth-tested opaque rendering, not camera-angle-dependent BLEND sorting'
      );
    }
  }
});

test('Book is attached directly to the hand opposite the Staff', () => {
  const { json } = readGlb(assetPath);
  const nodes = json.nodes || [];
  const bookIndex = nodes.findIndex(node => node.name === 'Book');
  const staffIndex = nodes.findIndex(node => /^staff(?:\\.|$)/i.test(node.name || ''));
  assert.ok(bookIndex >= 0, 'Book mesh node must exist');
  assert.ok(staffIndex >= 0, 'Staff mesh node must exist');

  const parents = new Map();
  nodes.forEach((node, parentIndex) => {
    for (const childIndex of node.children || []) parents.set(childIndex, parentIndex);
  });
  const staffParentName = nodes[parents.get(staffIndex)]?.name || '';
  const staffSide = staffParentName.match(/^hand\\.([LR])$/i)?.[1];
  assert.ok(staffSide, 'Staff must be attached to a valid hand bone');

  const freeSide = staffSide === 'L' ? 'R' : 'L';
  const expectedHandIndex = nodes.findIndex(node => node.name === 'hand.' + freeSide);
  assert.ok(expectedHandIndex >= 0, 'free hand bone must exist');
  assert.equal(
    parents.get(bookIndex),
    expectedHandIndex,
    'Book must be held by the hand opposite the Staff, not attached to the torso'
  );
  assert.equal(nodes[bookIndex].skin, undefined, 'Book should remain a rigid bone-parented prop');
});

test('Book hand fingers keep a curled grip in all five animation clips', () => {
  const { json } = readGlb(assetPath);
  const nodes = json.nodes || [];
  const parents = new Map();
  nodes.forEach((node, parentIndex) => {
    for (const childIndex of node.children || []) parents.set(childIndex, parentIndex);
  });

  const staffIndex = nodes.findIndex(node => /^staff(?:\\.|$)/i.test(node.name || ''));
  const staffSide = (nodes[parents.get(staffIndex)]?.name || '').match(/^hand\\.([LR])$/i)?.[1];
  assert.ok(staffSide, 'Staff hand side must be identifiable');
  const bookSide = staffSide === 'L' ? 'R' : 'L';
  const fingerNames = ['001', '003', '005', '007'];

  for (const clipName of requiredAnimations) {
    const animation = json.animations.find(item => item.name === clipName);
    assert.ok(animation, clipName + ' clip must exist');
    let curledCount = 0;

    for (const suffix of fingerNames) {
      const fingerName = 'hand.' + bookSide + '.' + suffix;
      const fingerIndex = nodes.findIndex(node => node.name === fingerName);
      assert.ok(fingerIndex >= 0, fingerName + ' joint must exist');
      const channel = animation.channels.find(item =>
        item.target.node === fingerIndex && item.target.path === 'rotation'
      );
      assert.ok(channel, fingerName + ' must have an animated book-grip track in ' + clipName);

      const rotations = readFloatAccessor(jsonGlbAccessorView(json), animation.samplers[channel.sampler].output);
      const restRotation = nodes[fingerIndex].rotation || [0, 0, 0, 1];
      const deviation = Math.max(...rotations.map(rotation =>
        quaternionAngleDegrees(rotation, restRotation)
      ));
      if (deviation > 10) curledCount += 1;
    }

    assert.ok(
      curledCount >= 4,
      clipName + ' must keep at least four book-hand fingers curled (got ' + curledCount + ')'
    );
  }
});

test('Hat and Book transforms remain finite and non-degenerate', () => {
  const { json } = readGlb(assetPath);
  for (const name of ['Hat', 'Book', 'Staff']) {
    const node = json.nodes.find(item => item.name === name);
    assert.ok(node, name + ' node must exist');
    for (const component of [...(node.translation || [0, 0, 0]), ...(node.rotation || [0, 0, 0, 1]), ...(node.scale || [1, 1, 1])]) {
      assert.ok(Number.isFinite(component), name + ' transform components must be finite');
    }
    for (const scale of node.scale || [1, 1, 1]) {
      assert.ok(Math.abs(scale) > 1e-6, name + ' scale must not collapse any axis');
    }
  }
});

test('Idle has a clearly relaxed shoulder/upper-arm pose on both sides', () => {
  const glb = readGlb(assetPath);
  const nodes = glb.json.nodes || [];
  const idle = (glb.json.animations || []).find(animation => animation.name === 'Idle');
  assert.ok(idle, 'Idle animation must exist');

  for (const boneName of ['upper_arm.L', 'upper_arm.R']) {
    const nodeIndex = nodes.findIndex(node => node.name === boneName);
    assert.ok(nodeIndex >= 0, boneName + ' joint must exist');
    const channel = idle.channels.find(item =>
      item.target.node === nodeIndex && item.target.path === 'rotation'
    );
    assert.ok(channel, boneName + ' must have an animated rotation track');

    const sampler = idle.samplers[channel.sampler];
    const rotations = readFloatAccessor(glb, sampler.output);
    const restRotation = nodes[nodeIndex].rotation || [0, 0, 0, 1];
    const maxDeviation = Math.max(...rotations.map(rotation =>
      quaternionAngleDegrees(rotation, restRotation)
    ));
    assert.ok(
      maxDeviation > 31,
      boneName + ' Idle rotation must be clearly separated from the source T-pose (got ' +
        maxDeviation.toFixed(1) + ' degrees)'
    );
  }

  const staffIndex = nodes.findIndex(node => /^staff(?:\.|$)/i.test(node.name || ''));
  const parentMap = new Map();
  nodes.forEach((node, parentIndex) => {
    for (const childIndex of node.children || []) parentMap.set(childIndex, parentIndex);
  });
  const staffParentName = nodes[parentMap.get(staffIndex)]?.name || '';
  const staffSide = staffParentName.match(/^hand\.([LR])$/i)?.[1];
  assert.ok(staffSide, 'Staff must be attached directly to a hand joint');

  const forearmName = 'forearm.' + staffSide;
  const forearmIndex = nodes.findIndex(node => node.name === forearmName);
  assert.ok(forearmIndex >= 0, forearmName + ' joint must exist');
  const elbowChannel = idle.channels.find(item =>
    item.target.node === forearmIndex && item.target.path === 'rotation'
  );
  assert.ok(elbowChannel, forearmName + ' must have an Idle elbow-bend track');
  const elbowRotations = readFloatAccessor(glb, idle.samplers[elbowChannel.sampler].output);
  const elbowRest = nodes[forearmIndex].rotation || [0, 0, 0, 1];
  const elbowDeviation = Math.max(...elbowRotations.map(rotation =>
    quaternionAngleDegrees(rotation, elbowRest)
  ));
  assert.ok(
    elbowDeviation > 30,
    forearmName + ' must bend the staff arm in Idle (got ' +
      elbowDeviation.toFixed(1) + ' degrees)'
  );

  const fingerNames = ['001', '003', '005', '007'];
  let curledFingerCount = 0;
  for (const suffix of fingerNames) {
    const fingerName = 'hand.' + staffSide + '.' + suffix;
    const fingerIndex = nodes.findIndex(node => node.name === fingerName);
    assert.ok(fingerIndex >= 0, fingerName + ' joint must exist');
    const fingerChannel = idle.channels.find(item =>
      item.target.node === fingerIndex && item.target.path === 'rotation'
    );
    assert.ok(fingerChannel, fingerName + ' must have an animated grip rotation');
    const fingerRotations = readFloatAccessor(glb, idle.samplers[fingerChannel.sampler].output);
    const fingerRest = nodes[fingerIndex].rotation || [0, 0, 0, 1];
    const fingerDeviation = Math.max(...fingerRotations.map(rotation =>
      quaternionAngleDegrees(rotation, fingerRest)
    ));
    if (fingerDeviation > 10) curledFingerCount += 1;
  }
  assert.ok(
    curledFingerCount >= 4,
    'at least four fingers must curl toward the Staff in Idle (curled: ' +
      curledFingerCount + ')'
  );
});
