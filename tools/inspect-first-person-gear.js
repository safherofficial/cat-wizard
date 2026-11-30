import fs from 'node:fs';
import path from 'node:path';

function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k < 4; k++) out[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k];
    }
  }
  return out;
}

function transformPoint(matrix, point) {
  const [x,y,z] = point;
  return [
    matrix[0]*x + matrix[4]*y + matrix[8]*z + matrix[12],
    matrix[1]*x + matrix[5]*y + matrix[9]*z + matrix[13],
    matrix[2]*x + matrix[6]*y + matrix[10]*z + matrix[14]
  ];
}

function nodeMatrix(node) {
  if (node.matrix) return node.matrix;
  const [x,y,z] = node.translation || [0,0,0];
  const [qx,qy,qz,qw] = node.rotation || [0,0,0,1];
  const [sx,sy,sz] = node.scale || [1,1,1];
  const xx=qx*qx, yy=qy*qy, zz=qz*qz, xy=qx*qy, xz=qx*qz, yz=qy*qz, wx=qw*qx, wy=qw*qy, wz=qw*qz;
  return [
    (1-2*(yy+zz))*sx, 2*(xy+wz)*sx, 2*(xz-wy)*sx, 0,
    2*(xy-wz)*sy, (1-2*(xx+zz))*sy, 2*(yz+wx)*sy, 0,
    2*(xz+wy)*sz, 2*(yz-wx)*sz, (1-2*(xx+yy))*sz, 0,
    x,y,z,1
  ];
}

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

  const parents = new Map();
  (json.nodes || []).forEach((node,index)=>(node.children||[]).forEach(child=>parents.set(child,index)));
  const world = [];
  function worldMatrix(index) {
    if (world[index]) return world[index];
    const parent=parents.get(index);
    return world[index]=parent === undefined ? nodeMatrix(json.nodes[index]) : multiply(worldMatrix(parent),nodeMatrix(json.nodes[index]));
  }
  const accessors=json.accessors||[];
  const worldBounds={min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
  const meshBounds=[];
  (json.nodes||[]).forEach((node,index)=>{
    if (node.mesh === undefined) return;
    const mesh=json.meshes[node.mesh];
    const bounds={name:node.name||mesh.name||String(index),min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
    for (const primitive of mesh.primitives||[]) {
      const accessor=accessors[primitive.attributes?.POSITION];
      if (!accessor?.min || !accessor?.max) continue;
      for(let corner=0;corner<8;corner++) {
        const point=[
          corner&1?accessor.max[0]:accessor.min[0],
          corner&2?accessor.max[1]:accessor.min[1],
          corner&4?accessor.max[2]:accessor.min[2]
        ];
        const p=transformPoint(worldMatrix(index),point);
        for(let axis=0;axis<3;axis++) {
          bounds.min[axis]=Math.min(bounds.min[axis],p[axis]);
          bounds.max[axis]=Math.max(bounds.max[axis],p[axis]);
        }
      }
    }
    for(let axis=0;axis<3;axis++) {
      worldBounds.min[axis]=Math.min(worldBounds.min[axis],bounds.min[axis]);
      worldBounds.max[axis]=Math.max(worldBounds.max[axis],bounds.max[axis]);
    }
    meshBounds.push({...bounds,size:bounds.max.map((v,i)=>v-bounds.min[i])});
  });

  const nodes = (json.nodes || []).map((n, index) => ({
    index, name:n.name||null, mesh:n.mesh??null,
    translation:n.translation||[0,0,0], rotation:n.rotation||[0,0,0,1],
    scale:n.scale||[1,1,1], matrix:n.matrix||null, children:n.children||[]
  }));
  return {
    file, fileBytes:buffer.length, version, declaredLength,
    scene:json.scene, scenes:json.scenes, nodes, meshBounds,
    worldBounds:{...worldBounds,size:worldBounds.max.map((v,i)=>v-worldBounds.min[i])},
    materials:(json.materials||[]).map((m,index)=>({
      index,name:m.name||null,alphaMode:m.alphaMode||'OPAQUE',
      doubleSided:Boolean(m.doubleSided),
      baseColorFactor:m.pbrMetallicRoughness?.baseColorFactor,
      texture:m.pbrMetallicRoughness?.baseColorTexture??null
    }))
  };
}

for (const name of ['golden_daim_staff.glb','the_paladins_big_book_of_spells.glb']) {
  console.log('GEAR_ASSET_INSPECTION ' + JSON.stringify(readGlb(path.join('new-character',name))));
}
