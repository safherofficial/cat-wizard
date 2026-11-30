import fs from 'node:fs';
import path from 'node:path';

function readGlb(file) {
  const buffer = fs.readFileSync(file);
  if (buffer.toString('utf8', 0, 4) !== 'glTF') throw new Error(file + ' is not a GLB');
  const version = buffer.readUInt32LE(4);
  const declaredLength = buffer.readUInt32LE(8);
  let offset = 12;
  let json = null;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32LE(offset);
    const type = buffer.readUInt32LE(offset + 4);
    offset += 8;
    const chunk = buffer.subarray(offset, offset + length);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8').trim());
    offset += length;
  }
  if (!json) throw new Error(file + ' has no JSON chunk');
  const accessors = (json.accessors || []).map((a, index) => ({
    index, type:a.type, count:a.count, min:a.min, max:a.max,
    componentType:a.componentType
  }));
  const nodes = (json.nodes || []).map((n, index) => ({
    index, name:n.name || null, mesh:n.mesh ?? null,
    translation:n.translation || [0,0,0], rotation:n.rotation || [0,0,0,1],
    scale:n.scale || [1,1,1], matrix:n.matrix || null, children:n.children || []
  }));
  const meshes = (json.meshes || []).map((m,index) => ({
    index, name:m.name || null,
    primitives:(m.primitives || []).map(p => ({
      attributes:p.attributes,
      indices:p.indices,
      material:p.material ?? null,
      mode:p.mode ?? 4,
      positionAccessor:p.attributes?.POSITION ?? null
    }))
  }));
  return {
    file, fileBytes:buffer.length, version, declaredLength,
    scene:json.scene, scenes:json.scenes, nodes, meshes, accessors,
    materials:(json.materials || []).map((m,index)=>({
      index,name:m.name || null,alphaMode:m.alphaMode || 'OPAQUE',
      doubleSided:Boolean(m.doubleSided),
      baseColorFactor:m.pbrMetallicRoughness?.baseColorFactor,
      texture:m.pbrMetallicRoughness?.baseColorTexture ?? null
    }))
  };
}

for (const name of ['golden_daim_staff.glb','the_paladins_big_book_of_spells.glb']) {
  console.log('GEAR_ASSET_INSPECTION ' + JSON.stringify(readGlb(path.join('new-character',name))));
}
