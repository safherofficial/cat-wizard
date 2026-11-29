import * as THREE from 'three';
import { advanceFireballCinematic, renderFireballCinematicOverlay } from './fireball-cinematic.js';

const TAU=Math.PI*2;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;

function seeded(seed){
  let s=seed>>>0;
  return ()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
}

function distanceToSegment(x,z,a,b){
  const dx=b[0]-a[0],dz=b[1]-a[1];
  const d=Math.max(dx*dx+dz*dz,.0001);
  const t=clamp(((x-a[0])*dx+(z-a[1])*dz)/d,0,1);
  return Math.hypot(x-(a[0]+dx*t),z-(a[1]+dz*t));
}

const PATH=[[0,12],[-1.8,8],[-1.1,5],[0.2,2],[0,-1.5],[-2.8,-5],[-6.5,-9.8]];
function distanceToPath(x,z){
  let d=Infinity;
  for(let i=0;i<PATH.length-1;i++)d=Math.min(d,distanceToSegment(x,z,PATH[i],PATH[i+1]));
  return d;
}

// Keep the entire playable footprint level: player grounding, collisions and
// the spell-drawing plane intentionally continue to use their existing height.
const PLAYABLE_TERRAIN_BOUNDS = Object.freeze({ x: 16.9, z: 12.45 });

function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function terrainPeak(x, z, centerX, centerZ, radiusX, radiusZ) {
  const dx = (x - centerX) / radiusX;
  const dz = (z - centerZ) / radiusZ;
  return Math.exp(-.5 * (dx * dx + dz * dz));
}

/**
 * Height offset for the landscape outside the playable meadow.
 * The smooth boundary mask prevents any height change under the player area.
 */
export function terrainRelief(x, z) {
  const outside = Math.max(
    Math.abs(x) - PLAYABLE_TERRAIN_BOUNDS.x,
    Math.abs(z) - PLAYABLE_TERRAIN_BOUNDS.z
  );
  const blend = smoothstep(0, 8.5, outside);
  if (blend <= 0) return 0;

  const rolling =
    .30 * Math.sin(x * .17 + z * .06) +
    .26 * Math.cos(z * .20 - x * .09) +
    .14 * Math.sin((x - z) * .27);

  const distantRidges =
    1.15 * terrainPeak(x, z, -24, -17, 8, 6) +
    1.40 * terrainPeak(x, z, 0, -23, 10, 5.5) +
    1.05 * terrainPeak(x, z, 24, -15, 8, 7) +
    .90 * terrainPeak(x, z, -27, 4, 7, 9) +
    1.00 * terrainPeak(x, z, 27, 6, 8, 9);

  return Math.min(3.2, Math.max(0, blend * (.95 + rolling + distantRidges)));
}

function makeTerrainGeometry(width, depth, widthSegments, depthSegments, offsetX = 0, offsetZ = 0) {
  const geometry = new THREE.PlaneGeometry(width, depth, widthSegments, depthSegments);
  const positions = geometry.attributes.position;

  for (let i = 0; i < positions.count; i++) {
    const worldX = positions.getX(i) + offsetX;
    // PlaneGeometry is rotated -90° around X below, so local Y maps to -Z.
    const worldZ = -positions.getY(i) + offsetZ;
    positions.setZ(i, terrainRelief(worldX, worldZ));
  }

  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function meadowTexture(){
  const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=1536;
  const ctx=canvas.getContext('2d');
  const r=seeded(91217);
  const base=ctx.createLinearGradient(0,0,0,canvas.height);
  base.addColorStop(0,'#91b97a');base.addColorStop(.38,'#8eb36e');base.addColorStop(1,'#789b5c');
  ctx.fillStyle=base;ctx.fillRect(0,0,canvas.width,canvas.height);

  // Broad, soft brush patches give the grass its painted rather than tiled look.
  const greens=['rgba(178,199,119,.20)','rgba(57,119,70,.15)','rgba(204,190,115,.16)','rgba(99,151,82,.20)','rgba(64,126,78,.13)'];
  for(let i=0;i<1250;i++){
    const x=r()*canvas.width,y=r()*canvas.height,rx=18+r()*95,ry=10+r()*45;
    ctx.save();ctx.translate(x,y);ctx.rotate((r()-.5)*1.3);
    ctx.fillStyle=greens[Math.floor(r()*greens.length)];
    ctx.beginPath();ctx.ellipse(0,0,rx,ry,0,0,TAU);ctx.fill();ctx.restore();
  }

  // A winding earth path, brushed in several layers with a broken, natural edge.
  const toPx=([x,z])=>[(x+20)/40*canvas.width,(15-z)/30*canvas.height];
  const drawPath=(color,width)=>{
    ctx.beginPath();const first=toPx(PATH[0]);ctx.moveTo(...first);
    for(let i=1;i<PATH.length-1;i++){
      const p=toPx(PATH[i]),n=toPx(PATH[i+1]);
      ctx.quadraticCurveTo(p[0],p[1],(p[0]+n[0])*.5,(p[1]+n[1])*.5);
    }
    const last=toPx(PATH[PATH.length-1]);ctx.lineTo(...last);
    ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  };
  drawPath('rgba(70,83,52,.20)',158);
  drawPath('#b59a69',132);
  drawPath('rgba(219,192,139,.55)',104);
  drawPath('rgba(239,217,167,.34)',4);

  // Warm, irregular worn earth around the central spell clearing.
  const cx=canvas.width*.5,cy=canvas.height*.5;
  const clearing=ctx.createRadialGradient(cx,cy,160,cx,cy,315);
  clearing.addColorStop(0,'rgba(189,158,105,.34)');
  clearing.addColorStop(.68,'rgba(184,158,112,.17)');
  clearing.addColorStop(1,'rgba(184,158,112,0)');
  ctx.fillStyle=clearing;ctx.fillRect(cx-320,cy-320,640,640);

  // Small directional strokes, not pixel noise: the surface reads as painted grass.
  const strokes=['rgba(43,94,52,.25)','rgba(220,221,157,.32)','rgba(76,132,72,.25)','rgba(183,194,116,.35)','rgba(242,218,156,.22)'];
  for(let i=0;i<19000;i++){
    const x=r()*canvas.width,y=r()*canvas.height;
    const a=(r()-.5)*1.8,len=3+r()*13;
    ctx.strokeStyle=strokes[Math.floor(r()*strokes.length)];
    ctx.lineWidth=.6+r()*1.7;ctx.beginPath();
    ctx.moveTo(x,y);ctx.lineTo(x+Math.cos(a)*len,y+Math.sin(a)*len);ctx.stroke();
  }

  // Scattered pale flecks along the path hint at pebbles and crushed leaves.
  for(let i=0;i<1500;i++){
    const x=r()*canvas.width,y=r()*canvas.height;
    const worldX=x/canvas.width*40-20,worldZ=15-y/canvas.height*30;
    if(distanceToPath(worldX,worldZ)>1.3)continue;
    ctx.fillStyle=i%3?'rgba(246,230,190,.42)':'rgba(115,91,63,.22)';
    ctx.beginPath();ctx.ellipse(x,y,1+r()*4,.8+r()*2,r()*TAU,0,TAU);ctx.fill();
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=8;
  return texture;
}

function makeBladeGeometry(){
  const positions=[],indices=[];
  for(let blade=0;blade<3;blade++){
    const a=blade*Math.PI/3,ca=Math.cos(a),sa=Math.sin(a);
    const points=[[-.055,0,0],[.055,0,0],[-.038,.24,.035],[.038,.24,.035],[0,.52,.12]];
    const start=positions.length/3;
    for(const [x,y,z] of points)positions.push(x*ca-z*sa,y,x*sa+z*ca);
    indices.push(start,start+1,start+2,start+1,start+3,start+2,start+2,start+3,start+4);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return geometry;
}

function addGrass(game){
  const random=seeded(48821),count=9000;
  const geometry=makeBladeGeometry();
  const material=new THREE.MeshLambertMaterial({color:'#ffffff',side:THREE.DoubleSide});
  material.onBeforeCompile=shader=>{
    shader.uniforms.uMeadowTime={value:0};
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform float uMeadowTime;');
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
#ifdef USE_INSTANCING
      float meadowPhase = dot(instanceMatrix[3].xz, vec2(0.43, 0.27));
      float meadowBend = pow(clamp(position.y / 0.52, 0.0, 1.0), 1.8);
      transformed.x += sin(uMeadowTime * 1.35 + meadowPhase) * 0.075 * meadowBend;
      transformed.z += cos(uMeadowTime * 0.94 + meadowPhase * 1.3) * 0.04 * meadowBend;
#endif
`);
    material.userData.shader=shader;
  };
  const mesh=new THREE.InstancedMesh(geometry,material,count);
  mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  const dummy=new THREE.Object3D();
  const palette=['#4f8a4c','#629c53','#7eac61','#a3b96f','#477b49','#92ad60'];
  const color=new THREE.Color();
  let placed=0,attempts=0;
  while(placed<count&&attempts<count*5){
    attempts++;
    const x=random()*35-17.5,z=random()*28-14;
    if(Math.hypot(x,z)<4.2)continue;
    if(distanceToPath(x,z)<1.02)continue;
    if(x>9.8&&z>-11&&z<10)continue;
    if(Math.abs(x)>16||Math.abs(z)>13)continue;
    dummy.position.set(x,.015,z);
    dummy.rotation.set(0,random()*TAU,0);
    const height=.46+random()*.66;
    const width=.62+random()*.76;
    dummy.scale.set(width,height,width);
    dummy.updateMatrix();mesh.setMatrixAt(placed,dummy.matrix);
    color.set(palette[Math.floor(random()*palette.length)]);mesh.setColorAt(placed,color);
    placed++;
  }
  mesh.count=placed;mesh.frustumCulled=false;mesh.receiveShadow=false;mesh.castShadow=false;
  game.scene.add(mesh);game.grassMaterial=material;
}

function addFireflies(game){
  const random=seeded(66021),count=150,positions=new Float32Array(count*3),phases=new Float32Array(count),base=new Float32Array(count*3);
  for(let i=0;i<count;i++){
    const x=random()*34-17,z=random()*25-12.5,y=.55+random()*2.2;
    base[i*3]=x;base[i*3+1]=y;base[i*3+2]=z;
    phases[i]=random()*TAU;
    positions[i*3]=x;positions[i*3+1]=y;positions[i*3+2]=z;
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  const material=new THREE.PointsMaterial({color:'#fff0b0',size:.13,transparent:true,opacity:.72,depthWrite:false,blending:THREE.AdditiveBlending,sizeAttenuation:true});
  const points=new THREE.Points(geometry,material);
  points.frustumCulled=false;game.scene.add(points);game.fireflies={points,base,phases};
}

function addFlowers(game){
  const random=seeded(7788),count=980;
  const stemGeometry=new THREE.CylinderGeometry(.012,.018,.23,4);
  const stemMaterial=new THREE.MeshStandardMaterial({color:'#4c8952',roughness:1});
  const stems=new THREE.InstancedMesh(stemGeometry,stemMaterial,count);
  const petalGeometry=new THREE.SphereGeometry(.052,5,4);
  petalGeometry.scale(1.25,.72,1);
  const petalMaterial=new THREE.MeshStandardMaterial({color:'#fff',roughness:.82,flatShading:true});
  const petals=new THREE.InstancedMesh(petalGeometry,petalMaterial,count*5);
  const centerGeometry=new THREE.IcosahedronGeometry(.035,0);
  const centerMaterial=new THREE.MeshStandardMaterial({color:'#f4d16e',roughness:.7,flatShading:true});
  const centers=new THREE.InstancedMesh(centerGeometry,centerMaterial,count);
  const dummy=new THREE.Object3D(),col=new THREE.Color();
  const colors=['#fff2d4','#f2a4a0','#f4c86e','#b6a2dc','#e9a5c4','#d9e8a4'];
  let n=0,p=0;
  for(let i=0;i<count*8&&n<count;i++){
    const x=random()*34-17,z=random()*26-13;
    if(Math.hypot(x,z)<4.5||distanceToPath(x,z)<1.35||(x>9.7&&z>-11&&z<10))continue;
    if(random()<.18)continue;
    const y=.115+random()*.035,scale=.72+random()*.9;
    dummy.position.set(x,y,z);dummy.scale.setScalar(scale);dummy.rotation.set(0,random()*TAU,0);dummy.updateMatrix();stems.setMatrixAt(n,dummy.matrix);
    col.set(colors[Math.floor(random()*colors.length)]);
    for(let j=0;j<5;j++){
      const a=j*TAU/5,idx=p++;
      dummy.position.set(x+Math.cos(a)*.075*scale,y+.13*scale,z+Math.sin(a)*.075*scale);
      dummy.scale.set(.9*scale,.9*scale,.9*scale);dummy.rotation.set(0,a,0);dummy.updateMatrix();
      petals.setMatrixAt(idx,dummy.matrix);petals.setColorAt(idx,col);
    }
    dummy.position.set(x,y+.14*scale,z);dummy.scale.setScalar(scale);dummy.rotation.set(0,random()*TAU,0);dummy.updateMatrix();
    centers.setMatrixAt(n,dummy.matrix);n++;
  }
  stems.count=n;centers.count=n;petals.count=p;
  stems.receiveShadow=true;petals.castShadow=false;centers.castShadow=false;
  game.scene.add(stems,petals,centers);
}

function branch(parent,start,end,radius,material){
  const a=new THREE.Vector3(...start),b=new THREE.Vector3(...end),delta=b.clone().sub(a);
  const mesh=new THREE.Mesh(new THREE.CylinderGeometry(radius*.62,radius,delta.length(),6),material);
  mesh.position.copy(a).add(b).multiplyScalar(.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
  mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);
}

const TREE_CANOPY_LAYOUTS = [
  // Wide, layered oak canopy.
  [[0,.38,0,1.02],[-.82,.14,.08,.78],[.82,.2,-.08,.82],[-.28,.92,.16,.72],[.48,.82,-.2,.72]],
  // Tall, tapered crown inspired by a storybook fir.
  [[0,.08,0,.78],[0,.68,0,.76],[0,1.25,0,.62],[0,1.78,0,.42],[-.46,.62,.05,.42],[.44,.98,-.05,.4]],
  // Lower, gently drooping canopy.
  [[0,.42,0,.86],[-.7,.32,.05,.72],[.7,.3,-.05,.74],[-.32,-.22,.2,.58],[.4,-.38,-.16,.62],[0,-.5,0,.58]]
];

function addRootButtresses(parent){
  const geometry=new THREE.CylinderGeometry(.19,.07,1,6);
  const material=new THREE.MeshStandardMaterial({color:'#fff',roughness:.97,flatShading:true});
  const roots=new THREE.InstancedMesh(geometry,material,4);
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  const segments=[
    [[-.05,.48,0],[-.82,.055,.34]],
    [[.05,.46,0],[.78,.055,.42]],
    [[0,.5,-.02],[.2,.055,-.82]],
    [[-.02,.42,.04],[-.32,.055,.78]]
  ];
  segments.forEach(([start,end],index)=>{
    const a=new THREE.Vector3(...start),b=new THREE.Vector3(...end);
    const delta=b.clone().sub(a);
    dummy.position.copy(a).add(b).multiplyScalar(.5);
    dummy.scale.set(1,delta.length(),1);
    dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
    dummy.updateMatrix();roots.setMatrixAt(index,dummy.matrix);
    color.set(index%2?'#b88759':'#81583f');roots.setColorAt(index,color);
  });
  roots.castShadow=true;roots.receiveShadow=true;parent.add(roots);
}

function addTree(game,x,z,scale=1,phase=0,variant=0){
  const group=new THREE.Group();group.position.set(x,0,z);group.scale.setScalar(scale);game.scene.add(group);
  const trunkMaterial=new THREE.MeshStandardMaterial({color:'#81583f',roughness:.97,flatShading:true});
  const barkLight=new THREE.MeshStandardMaterial({color:'#b88759',roughness:.94,flatShading:true});
  const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.2,.4,3.05,7),trunkMaterial);
  trunk.position.y=1.48;trunk.castShadow=true;trunk.receiveShadow=true;group.add(trunk);

  // One instanced draw call keeps the added buttress roots inexpensive.
  addRootButtresses(group);

  branch(group,[-.04,1.92,0],[-.9,3.05,.12],.18,trunkMaterial);
  branch(group,[.02,2.0,0],[.84,3.0,-.16],.17,barkLight);
  branch(group,[0,2.08,0],[.16,3.55,.42],.15,trunkMaterial);
  branch(group,[-.03,1.78,0],[-.22,2.95,-.78],.14,barkLight);

  const crown=new THREE.Group();crown.position.y=variant===1?2.72:2.62;group.add(crown);
  const leafGeo=new THREE.IcosahedronGeometry(.34,0);
  const leafMat=new THREE.MeshStandardMaterial({color:'#fff',roughness:.93,flatShading:true});
  const leafCount=156;
  const leafMesh=new THREE.InstancedMesh(leafGeo,leafMat,leafCount);
  const r=seeded(Math.floor((x+30)*999+(z+30)*31+phase*1000+variant*7919));
  const dummy=new THREE.Object3D(),col=new THREE.Color();
  const palette=['#477f49','#568f50','#69a05a','#82ad65','#9ab875','#3c7247','#a4b86e'];
  const centers=TREE_CANOPY_LAYOUTS[variant%TREE_CANOPY_LAYOUTS.length];
  for(let i=0;i<leafCount;i++){
    const center=centers[Math.floor(r()*centers.length)];
    const angle=r()*TAU,rad=Math.sqrt(r())*center[3];
    dummy.position.set(
      center[0]+Math.cos(angle)*rad,
      center[1]+(r()-.5)*center[3]*.68,
      center[2]+Math.sin(angle)*rad*.78
    );
    const s=.56+r()*.66;
    dummy.scale.set(s*(.86+r()*.25),s*(.8+r()*.3),s*(.86+r()*.24));
    dummy.rotation.set(r()*TAU,r()*TAU,r()*TAU);
    dummy.updateMatrix();leafMesh.setMatrixAt(i,dummy.matrix);
    col.set(palette[Math.floor(r()*palette.length)]);leafMesh.setColorAt(i,col);
  }
  leafMesh.castShadow=true;leafMesh.receiveShadow=true;crown.add(leafMesh);
  game.treeTops.push({group:crown,phase,amount:.028+r()*.03});
  game.obstacles.push({x,z,radius:.72*scale,fixed:true,projectileCenterY:2.55*scale,projectileRadius:1.55*scale});
}

function addBush(game,x,z,scale=1,variant=0){
  const group=new THREE.Group();group.position.set(x,0,z);group.scale.setScalar(scale);game.scene.add(group);
  const geometry=new THREE.IcosahedronGeometry(.37,0);
  const material=new THREE.MeshStandardMaterial({color:'#fff',roughness:.96,flatShading:true});
  const count=9,mesh=new THREE.InstancedMesh(geometry,material,count);
  const random=seeded(Math.floor((x+40)*173+(z+40)*89+variant*1223));
  const dummy=new THREE.Object3D(),col=new THREE.Color();
  const colors=['#477d49','#5c9551','#79a85c','#92b76b','#6c9b58'];
  for(let i=0;i<count;i++){
    const angle=i*TAU/count+random()*.35;
    const spread=variant===1?.44:.34;
    const height=variant===1?.22+(i%3)*.035:.29+(i%4)*.085;
    dummy.position.set(Math.cos(angle)*spread,height,Math.sin(angle)*spread*.82);
    const size=.7+random()*.45;
    dummy.scale.set(size*(variant===1?1.18:1),size*(variant===1?.72:.9),size);
    dummy.rotation.set(random()*.3,angle,random()*.24);
    dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
    col.set(colors[Math.floor(random()*colors.length)]);mesh.setColorAt(i,col);
  }
  mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);

  // A small number of pale blossoms break up the green without becoming noise.
  if(variant===2){
    const blossomGeometry=new THREE.SphereGeometry(.075,6,5);
    const blossomMaterial=new THREE.MeshStandardMaterial({color:'#f2c5bd',roughness:.82,flatShading:true});
    const blossoms=new THREE.InstancedMesh(blossomGeometry,blossomMaterial,6);
    for(let i=0;i<6;i++){
      const angle=i*TAU/6+.3;
      dummy.position.set(Math.cos(angle)*.28,.55+(i%2)*.07,Math.sin(angle)*.24);
      dummy.scale.set(1,.8,1);dummy.rotation.set(0,angle,0);dummy.updateMatrix();
      blossoms.setMatrixAt(i,dummy.matrix);
    }
    blossoms.castShadow=false;group.add(blossoms);
  }
}

function makeFernFrondGeometry(){
  const positions=[],indices=[];
  const addTriangle=(a,b,c)=>{
    const start=positions.length/3;
    positions.push(...a,...b,...c);
    indices.push(start,start+1,start+2);
  };
  // Paired leaflets grow from a gently curved central stem.
  for(let i=0;i<7;i++){
    const t=i/7,y=t*.78,width=.16*(1-t*.72);
    const stem=[0,y,Math.sin(t*Math.PI)*.035];
    addTriangle(stem,[-width,y+.105,.025],[0,y+.14,.035]);
    addTriangle(stem,[width,y+.105,.025],[0,y+.14,.035]);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return geometry;
}

function addFernPatches(game){
  const patches=[
    [-14.2,-7.4],[-13.8,7.8],[14.1,-7.6],[14.0,8.1],
    [-16.1,3.8],[16.0,-1.5],[-7.2,11.3],[7.8,11.2],
    [-3.2,-13.1],[4.2,-13.4],[-18.5,13.2],[18.6,13.5]
  ];
  const perPatch=7,count=patches.length*perPatch;
  const geometry=makeFernFrondGeometry();
  const material=new THREE.MeshStandardMaterial({color:'#fff',roughness:.96,flatShading:true,side:THREE.DoubleSide});
  const mesh=new THREE.InstancedMesh(geometry,material,count);
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  const random=seeded(90137);
  const palette=['#477c4d','#5d9658','#76a962','#91b875'];
  let index=0;
  patches.forEach(([x,z])=>{
    for(let i=0;i<perPatch;i++){
      const angle=i*TAU/perPatch+random()*.45;
      const baseY=Math.max(.025,-.095+terrainRelief(x,z));
      dummy.position.set(x+Math.cos(angle)*(.08+random()*.18),baseY,z+Math.sin(angle)*(.08+random()*.18));
      const size=.78+random()*.48;
      dummy.scale.set(size,size,size);
      dummy.rotation.set((random()-.5)*.13,angle,(random()-.5)*.16);
      dummy.updateMatrix();mesh.setMatrixAt(index,dummy.matrix);
      color.set(palette[Math.floor(random()*palette.length)]);mesh.setColorAt(index,color);
      index++;
    }
  });
  mesh.count=index;mesh.castShadow=false;mesh.receiveShadow=false;mesh.frustumCulled=false;
  game.scene.add(mesh);game.fernMesh=mesh;
}

export const ROCK_CLUSTER_LAYOUT=Object.freeze([
  [-19,-9.7],[-23.5,-3.8],[-19.5,7.8],[-16.8,16.2],
  [-8.5,-23.5],[3.5,-24.5],[14.5,-21.5],[20.2,-14.8],
  [24.5,-5.2],[20.4,8.4],[13.2,17.4],[.2,19.5],
  [-12.2,19.2],[-26.5,14.4],[29.5,13.2],[30,-16.2]
].map(([x,z])=>Object.freeze([x,z])));

function addRockScatter(game){
  const random=seeded(44291);
  const rockGeometry=new THREE.DodecahedronGeometry(.72,0);
  const rockMaterial=new THREE.MeshStandardMaterial({color:'#fff',roughness:.98,flatShading:true});
  const rockCount=ROCK_CLUSTER_LAYOUT.length*3;
  const rocks=new THREE.InstancedMesh(rockGeometry,rockMaterial,rockCount);
  const pebbleGeometry=new THREE.IcosahedronGeometry(.22,0);
  const pebbleMaterial=new THREE.MeshStandardMaterial({color:'#fff',roughness:1,flatShading:true});
  const pebbleCount=ROCK_CLUSTER_LAYOUT.length*2;
  const pebbles=new THREE.InstancedMesh(pebbleGeometry,pebbleMaterial,pebbleCount);
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  const rockPalette=['#969889','#b2a68e','#828e83','#c0ae91','#a29b83'];
  const pebblePalette=['#c2b79e','#a19d89','#d0bea0'];
  let rockIndex=0,pebbleIndex=0;

  ROCK_CLUSTER_LAYOUT.forEach(([centerX,centerZ])=>{
    for(let i=0;i<3;i++){
      const x=centerX+(random()-.5)*1.05,z=centerZ+(random()-.5)*.9;
      const sx=.62+random()*.62,sy=.55+random()*.7,sz=.58+random()*.62;
      const baseY=-.12+terrainRelief(x,z);
      dummy.position.set(x,baseY+.72*sy,z);
      dummy.scale.set(sx,sy,sz);
      dummy.rotation.set(random()*.24,random()*TAU,(random()-.5)*.28);
      dummy.updateMatrix();rocks.setMatrixAt(rockIndex,dummy.matrix);
      color.set(rockPalette[Math.floor(random()*rockPalette.length)]);rocks.setColorAt(rockIndex,color);
      game.obstacles.push({x,z,radius:Math.max(sx,sz)*.68,fixed:true,projectileCenterY:baseY+.72*sy,projectileRadius:Math.max(sx,sz)*.78});
      rockIndex++;
    }
    for(let i=0;i<2;i++){
      const x=centerX+(random()-.5)*1.5,z=centerZ+(random()-.5)*1.2;
      const size=.65+random()*.65;
      const baseY=-.12+terrainRelief(x,z);
      dummy.position.set(x,baseY+.18*size,z);
      dummy.scale.set(size,size*.7,size*.82);
      dummy.rotation.set(random()*.2,random()*TAU,random()*.2);
      dummy.updateMatrix();pebbles.setMatrixAt(pebbleIndex,dummy.matrix);
      color.set(pebblePalette[Math.floor(random()*pebblePalette.length)]);pebbles.setColorAt(pebbleIndex,color);
      pebbleIndex++;
    }
  });
  rocks.count=rockIndex;pebbles.count=pebbleIndex;
  rocks.castShadow=true;rocks.receiveShadow=true;pebbles.castShadow=false;pebbles.receiveShadow=true;
  game.scene.add(rocks,pebbles);game.rockScatter={rocks,pebbles};
}

function addStandingStone(game,x,z,height=2.1,lean=0){
  const group=new THREE.Group();group.position.set(x,0,z);group.rotation.z=lean;game.scene.add(group);
  const stone=new THREE.Mesh(new THREE.DodecahedronGeometry(.7,0),new THREE.MeshStandardMaterial({color:'#a9a58b',roughness:.96,flatShading:true}));
  stone.scale.set(.72,height,0.48);stone.position.y=height*.55;stone.castShadow=true;stone.receiveShadow=true;group.add(stone);
  const rune=new THREE.Mesh(new THREE.BoxGeometry(.045,height*.38,.025),new THREE.MeshBasicMaterial({color:'#e4c985',transparent:true,opacity:.65}));
  rune.position.set(0,height*.6,.34);group.add(rune);
  game.obstacles.push({x,z,radius:.62,fixed:true,projectileCenterY:height*.55,projectileRadius:Math.max(.75,height*.56)});
}

export const MUSHROOM_PATCH_LAYOUT = Object.freeze([
  [-22,-11,0],[-25,0,1],[-21,15,2],[-9,19,3],
  [8,20,4],[22,14,0],[26,1,2],[22,-18,1]
].map(([x,z,style])=>Object.freeze([x,z,style])));

export const WILDFLOWER_PATCH_LAYOUT = Object.freeze([
  [-17.8,-11.2,0],[17.8,-11.2,1],[-18,5.6,2],[18,5.5,3],
  [-10.5,13.35,4],[9.4,13.35,5],[-9.5,-13.4,6],[10.2,-13.4,7]
].map(([x,z,palette])=>Object.freeze([x,z,palette])));

function addGiantMushroomPatches(game){
  const random=seeded(61027);
  const mushroomCount=MUSHROOM_PATCH_LAYOUT.length*4;
  const stemGeometry=new THREE.CylinderGeometry(.17,.24,1,8);
  const stemMaterial=new THREE.MeshStandardMaterial({color:'#fff2d8',roughness:.96,flatShading:true});
  const stems=new THREE.InstancedMesh(stemGeometry,stemMaterial,mushroomCount);

  const capGeometry=new THREE.SphereGeometry(1,12,8,0,TAU,0,Math.PI*.56);
  const capMaterial=new THREE.MeshStandardMaterial({color:'#fff',roughness:.72,flatShading:true});
  const caps=new THREE.InstancedMesh(capGeometry,capMaterial,mushroomCount);

  const gillGeometry=new THREE.TorusGeometry(.85,.055,6,18);
  const gillMaterial=new THREE.MeshStandardMaterial({color:'#f4dfc5',roughness:.9,flatShading:true});
  const gills=new THREE.InstancedMesh(gillGeometry,gillMaterial,mushroomCount);

  const spotGeometry=new THREE.SphereGeometry(.07,6,5);
  const spotMaterial=new THREE.MeshStandardMaterial({color:'#fff1d2',emissive:'#8b6241',emissiveIntensity:.12,roughness:.72});
  const spotsPerMushroom=4;
  const spots=new THREE.InstancedMesh(spotGeometry,spotMaterial,mushroomCount*spotsPerMushroom);

  const palette=['#df8290','#9c8acb','#e2b45e','#69aaa4','#e38d65','#bd87a6'];
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  const offsets=[[-.82,-.3],[.58,-.68],[.96,.28],[-.18,.88]];
  const sizes=[.95,.66,1.12,.78];
  let spotIndex=0,mushroomIndex=0;

  MUSHROOM_PATCH_LAYOUT.forEach(([centerX,centerZ,style])=>{
    offsets.forEach(([offsetX,offsetZ],index)=>{
      const x=centerX+offsetX+(random()-.5)*.24;
      const z=centerZ+offsetZ+(random()-.5)*.24;
      const baseY=-.12+terrainRelief(x,z);
      const height=(1.15+random()*.7)*(index===2?1.15:1);
      const radius=sizes[index]*(.82+random()*.25);
      const capY=baseY+height;
      const stemWidth=.82+random()*.24;

      dummy.position.set(x,baseY+height*.5,z);
      dummy.scale.set(stemWidth,height,stemWidth);
      dummy.rotation.set(0,random()*TAU,0);
      dummy.updateMatrix();stems.setMatrixAt(mushroomIndex,dummy.matrix);
      color.set(index%2?'#eadcc5':'#f6ead7');stems.setColorAt(mushroomIndex,color);

      dummy.position.set(x,capY,z);
      dummy.scale.set(radius,radius*.68,radius);
      dummy.rotation.set(0,random()*TAU,0);
      dummy.updateMatrix();caps.setMatrixAt(mushroomIndex,dummy.matrix);
      color.set(palette[(style+index)%palette.length]);caps.setColorAt(mushroomIndex,color);

      dummy.position.set(x,capY-.035,z);
      dummy.scale.set(radius*.78,radius*.78,1);
      dummy.rotation.set(Math.PI/2,0,random()*TAU);
      dummy.updateMatrix();gills.setMatrixAt(mushroomIndex,dummy.matrix);

      for(let j=0;j<spotsPerMushroom;j++){
        const angle=j*TAU/spotsPerMushroom+random()*.28;
        const radial=.34+random()*.16;
        const dx=Math.cos(angle)*radius*radial;
        const dz=Math.sin(angle)*radius*radial;
        const dy=radius*.68*Math.sqrt(Math.max(.1,1-radial*radial));
        const spotSize=.72+random()*.65;
        dummy.position.set(x+dx,capY+dy+.012,z+dz);
        dummy.scale.setScalar(spotSize);
        dummy.rotation.set(0,angle,0);
        dummy.updateMatrix();spots.setMatrixAt(spotIndex,dummy.matrix);
        spotIndex++;
      }
      mushroomIndex++;
    });
  });

  stems.count=mushroomIndex;caps.count=mushroomIndex;gills.count=mushroomIndex;spots.count=spotIndex;
  [stems,caps,gills,spots].forEach(mesh=>{
    mesh.castShadow=false;mesh.receiveShadow=false;mesh.frustumCulled=false;
  });
  game.scene.add(stems,caps,gills,spots);
  game.mushroomMeshes={stems,caps,gills,spots};

  const sporeCount=MUSHROOM_PATCH_LAYOUT.length*10;
  const positions=new Float32Array(sporeCount*3);
  const base=new Float32Array(sporeCount*3);
  const phases=new Float32Array(sporeCount);
  let index=0;
  MUSHROOM_PATCH_LAYOUT.forEach(([centerX,centerZ])=>{
    const groundY=-.12+terrainRelief(centerX,centerZ);
    for(let i=0;i<10;i++){
      const angle=random()*TAU,rad=.35+random()*1.25;
      const x=centerX+Math.cos(angle)*rad;
      const z=centerZ+Math.sin(angle)*rad;
      const y=groundY+.65+random()*2.2;
      base[index*3]=x;base[index*3+1]=y;base[index*3+2]=z;
      phases[index]=random()*TAU;
      positions[index*3]=x;positions[index*3+1]=y;positions[index*3+2]=z;
      index++;
    }
  });
  const sporeGeometry=new THREE.BufferGeometry();
  sporeGeometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  const sporeMaterial=new THREE.PointsMaterial({
    color:'#fff0c4',size:.085,transparent:true,opacity:.58,
    depthWrite:false,blending:THREE.AdditiveBlending,sizeAttenuation:true
  });
  const spores=new THREE.Points(sporeGeometry,sporeMaterial);
  spores.frustumCulled=false;game.scene.add(spores);
  game.mushroomSpores={points:spores,base,phases};
}

function addWildflowerPatches(game){
  const random=seeded(73109);
  const flowersPerPatch=8;
  const flowerCount=WILDFLOWER_PATCH_LAYOUT.length*flowersPerPatch;
  const stemGeometry=new THREE.CylinderGeometry(.018,.03,1,5);
  const stemMaterial=new THREE.MeshStandardMaterial({color:'#fff',roughness:.96,flatShading:true});
  const stems=new THREE.InstancedMesh(stemGeometry,stemMaterial,flowerCount);

  const petalGeometry=new THREE.SphereGeometry(1,7,5);
  const petalMaterial=new THREE.MeshStandardMaterial({color:'#fff',roughness:.78,flatShading:true});
  const petalsPerFlower=6;
  const petals=new THREE.InstancedMesh(petalGeometry,petalMaterial,flowerCount*petalsPerFlower);

  const centerGeometry=new THREE.IcosahedronGeometry(.075,0);
  const centerMaterial=new THREE.MeshStandardMaterial({color:'#f4cf77',emissive:'#8a5e26',emissiveIntensity:.12,roughness:.7,flatShading:true});
  const centers=new THREE.InstancedMesh(centerGeometry,centerMaterial,flowerCount);

  const leafGeometry=new THREE.SphereGeometry(1,6,4);
  const leafMaterial=new THREE.MeshStandardMaterial({color:'#fff',roughness:.96,flatShading:true});
  const leaves=new THREE.InstancedMesh(leafGeometry,leafMaterial,flowerCount*2);

  const petalPalette=['#f4c6cf','#f4d98e','#c5b2e8','#a9d8cb','#e99c7e','#d4a9c7','#f1e7ba','#c5d6ef'];
  const leafPalette=['#4b8953','#669e5b','#86ad66'];
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  let flowerIndex=0,petalIndex=0,leafIndex=0;

  WILDFLOWER_PATCH_LAYOUT.forEach(([centerX,centerZ,paletteIndex])=>{
    for(let i=0;i<flowersPerPatch;i++){
      const angle=i*TAU/flowersPerPatch+random()*.3;
      const radial=.25+random()*.82;
      const x=centerX+Math.cos(angle)*radial;
      const z=centerZ+Math.sin(angle)*radial*.82;
      const baseY=-.09+terrainRelief(x,z);
      const height=.48+random()*.42;
      const bloomY=baseY+height;
      const petalColor=petalPalette[(paletteIndex+i%3)%petalPalette.length];

      dummy.position.set(x,baseY+height*.5,z);
      dummy.scale.set(1,height,1);
      dummy.rotation.set(0,random()*TAU,0);
      dummy.updateMatrix();stems.setMatrixAt(flowerIndex,dummy.matrix);
      color.set('#fff');stems.setColorAt(flowerIndex,color);

      for(let j=0;j<petalsPerFlower;j++){
        const petalAngle=j*TAU/petalsPerFlower;
        dummy.position.set(
          x+Math.cos(petalAngle)*.145,
          bloomY,
          z+Math.sin(petalAngle)*.145
        );
        dummy.scale.set(.12,.045,.078);
        dummy.rotation.set(0,petalAngle,0);
        dummy.updateMatrix();petals.setMatrixAt(petalIndex,dummy.matrix);
        color.set(petalColor);petals.setColorAt(petalIndex,color);
        petalIndex++;
      }

      dummy.position.set(x,bloomY+.018,z);
      dummy.scale.setScalar(1);
      dummy.rotation.set(0,random()*TAU,0);
      dummy.updateMatrix();centers.setMatrixAt(flowerIndex,dummy.matrix);
      color.set('#f4cf77');centers.setColorAt(flowerIndex,color);

      for(let side of [-1,1]){
        dummy.position.set(x+side*.12,baseY+height*.36,z+.015);
        dummy.scale.set(.16,.035,.065);
        dummy.rotation.set(side*.24,side*.25,side*.55);
        dummy.updateMatrix();leaves.setMatrixAt(leafIndex,dummy.matrix);
        color.set(leafPalette[(paletteIndex+flowerIndex)%leafPalette.length]);
        leaves.setColorAt(leafIndex,color);
        leafIndex++;
      }
      flowerIndex++;
    }
  });

  stems.count=flowerIndex;petals.count=petalIndex;centers.count=flowerIndex;leaves.count=leafIndex;
  [stems,petals,centers,leaves].forEach(mesh=>{
    mesh.castShadow=false;mesh.receiveShadow=false;mesh.frustumCulled=false;
  });
  game.scene.add(stems,petals,centers,leaves);
  game.wildflowerMeshes={stems,petals,centers,leaves};
}

function addCottage(game,x,z){
  const group=new THREE.Group();group.position.set(x,0,z);game.scene.add(group);
  const wall=new THREE.MeshStandardMaterial({color:'#d9c79e',roughness:.94,flatShading:true});
  const wood=new THREE.MeshStandardMaterial({color:'#8e6043',roughness:.9,flatShading:true});
  const roof=new THREE.MeshStandardMaterial({color:'#a95f4c',roughness:.92,flatShading:true});
  const dark=new THREE.MeshStandardMaterial({color:'#3c5151',roughness:.65});
  const base=new THREE.Mesh(new THREE.BoxGeometry(3.7,.3,3.0),wood);base.position.y=.15;base.castShadow=true;group.add(base);
  const body=new THREE.Mesh(new THREE.BoxGeometry(3.35,2.55,2.75),wall);body.position.y=1.42;body.castShadow=true;body.receiveShadow=true;group.add(body);
  const roofMesh=new THREE.Mesh(new THREE.ConeGeometry(2.55,1.58,4),roof);roofMesh.position.set(0,3.48,0);roofMesh.rotation.y=Math.PI/4;roofMesh.castShadow=true;group.add(roofMesh);
  for(const s of [-1,1]){
    const beam=new THREE.Mesh(new THREE.BoxGeometry(.16,2.65,.16),wood);beam.position.set(s*1.58,1.43,1.39);group.add(beam);
    const window=new THREE.Mesh(new THREE.BoxGeometry(.56,.72,.07),dark);window.position.set(s*.92,1.55,1.42);group.add(window);
    const crossA=new THREE.Mesh(new THREE.BoxGeometry(.06,.78,.08),wood);crossA.position.copy(window.position);crossA.rotation.z=.45;group.add(crossA);
    const crossB=crossA.clone();crossB.rotation.z=-.45;group.add(crossB);
  }
  const door=new THREE.Mesh(new THREE.BoxGeometry(.72,1.42,.09),wood);door.position.set(0,.87,1.44);group.add(door);
  const knob=new THREE.Mesh(new THREE.SphereGeometry(.055,7,6),new THREE.MeshStandardMaterial({color:'#e6c47b',metalness:.6,roughness:.35}));knob.position.set(.22,.88,1.51);group.add(knob);
  const chimney=new THREE.Mesh(new THREE.BoxGeometry(.46,1.15,.48),wood);chimney.position.set(.92,3.45,-.58);chimney.castShadow=true;group.add(chimney);
  const smoke=new THREE.Group();smoke.position.set(.92,4.1,-.58);group.add(smoke);
  const smokeMat=new THREE.MeshBasicMaterial({color:'#f2eee0',transparent:true,opacity:.22,depthWrite:false});
  for(let i=0;i<3;i++){const puff=new THREE.Mesh(new THREE.IcosahedronGeometry(.18+i*.06,1),smokeMat);puff.position.set(i*.09,i*.24,0);smoke.add(puff);}
  game.cottageSmoke=smoke;
}

function addWindmill(game,x,z){
  const group=new THREE.Group();group.position.set(x,0,z);game.scene.add(group);
  const stone=new THREE.MeshStandardMaterial({color:'#c9b78e',roughness:.92,flatShading:true});
  const roof=new THREE.MeshStandardMaterial({color:'#765e57',roughness:.85,flatShading:true});
  const tower=new THREE.Mesh(new THREE.CylinderGeometry(.72,1.08,3.75,9),stone);tower.position.y=1.9;tower.castShadow=true;tower.receiveShadow=true;group.add(tower);
  const cap=new THREE.Mesh(new THREE.ConeGeometry(1.18,1.3,9),roof);cap.position.y=4.42;cap.castShadow=true;group.add(cap);
  const window=new THREE.Mesh(new THREE.BoxGeometry(.36,.6,.05),new THREE.MeshStandardMaterial({color:'#38505a'}));window.position.set(0,2.25,.76);group.add(window);
  const hub=new THREE.Group();hub.position.set(0,3.72,.94);group.add(hub);
  const wood=new THREE.MeshStandardMaterial({color:'#8a6447',roughness:.9});
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2;
    const blade=new THREE.Group();blade.rotation.z=a;hub.add(blade);
    const spar=new THREE.Mesh(new THREE.BoxGeometry(.17,2.25,.12),wood);spar.position.y=1.15;blade.add(spar);
    const sail=new THREE.Mesh(new THREE.BoxGeometry(.82,1.3,.07),new THREE.MeshStandardMaterial({color:i%2?'#e7d3a9':'#c6d9c2',roughness:.86,flatShading:true}));
    sail.position.set(.35,1.65,.07);sail.rotation.z=-.2;blade.add(sail);
  }
  game.windmills.push(hub);
}

export const RIVER_CONTROL_POINTS = Object.freeze([
  [-18,-9.8],[-13,-8.8],[-9,-9.5],[-5,-8.7],[-1,-9.35],
  [4,-8.55],[8,-9.5],[13,-8.7],[18,-9.5]
].map(point=>Object.freeze(point)));

export const RIVER_REED_LAYOUT = Object.freeze([
  [.05,-1,1.42],[.10,1,1.5],[.17,-1,1.47],[.23,1,1.38],
  [.30,-1,1.55],[.36,1,1.43],[.43,-1,1.48],[.49,1,1.5],
  [.55,-1,1.4],[.59,1,1.52],[.75,-1,1.45],[.80,1,1.48],
  [.86,-1,1.55],[.91,1,1.4],[.96,-1,1.45]
].map(point=>Object.freeze(point)));

export const RIVER_BRIDGE_LAYOUT = Object.freeze({
  curvePosition:.67,
  width:2.5,
  length:3.7,
  rise:.24
});

export const RIVER_TRIBUTARY_POINTS = Object.freeze([
  [14.2,-5.1],[13.2,-6.3],[12.0,-7.8],[10.9,-9.05]
].map(point=>Object.freeze(point)));

function makeRiverBankGeometry(curve,bankSide){
  const positions=[],indices=[],sampleCount=120;
  for(let i=0;i<sampleCount;i++){
    const t=i/(sampleCount-1);
    const point=curve.getPoint(t),tangent=curve.getTangent(t);
    const normal=new THREE.Vector3(tangent.z,0,-tangent.x).normalize();
    const waterWidth=1.05+.18*Math.sin(i*.21);
    const inner=point.clone().addScaledVector(normal,(waterWidth-.035)*bankSide);
    const outer=point.clone().addScaledVector(normal,(waterWidth+.58)*bankSide);
    const innerY=-.045+terrainRelief(inner.x,inner.z);
    const outerY=-.045+terrainRelief(outer.x,outer.z);
    positions.push(inner.x,innerY,inner.z,outer.x,outerY,outer.z);
    if(i<sampleCount-1){
      const a=i*2;
      indices.push(a,a+1,a+2,a+1,a+3,a+2);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return geometry;
}

function makeReedClusterGeometry(){
  const positions=[],indices=[];
  const blades=[
    [-.13,.58,-.025,-.18,.035],
    [0,.72,.025,.055,-.035],
    [.13,.52,.025,.19,.04]
  ];
  blades.forEach(([baseX,height,baseZ,tipX,tipZ])=>{
    const index=positions.length/3;
    positions.push(baseX,0,baseZ,baseX+.075,0,baseZ,tipX,height,tipZ);
    indices.push(index,index+1,index+2);
  });
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return geometry;
}

function addRiverBanks(game,curve){
  const bankMaterial=new THREE.MeshStandardMaterial({
    color:'#c3ae83',roughness:1,flatShading:true,side:THREE.DoubleSide
  });
  for(const side of [-1,1]){
    const bank=new THREE.Mesh(makeRiverBankGeometry(curve,side),bankMaterial);
    bank.receiveShadow=true;bank.castShadow=false;game.scene.add(bank);
  }

  const random=seeded(84402),stoneCount=52;
  const stoneGeometry=new THREE.DodecahedronGeometry(.16,0);
  const stoneMaterial=new THREE.MeshStandardMaterial({
    color:'#fff',roughness:.96,flatShading:true
  });
  const stones=new THREE.InstancedMesh(stoneGeometry,stoneMaterial,stoneCount);
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  const palette=['#aaa18b','#c2b69a','#8e927e','#d0c29f'];
  for(let i=0;i<stoneCount;i++){
    const t=.025+random()*.95;
    const point=curve.getPointAt(t),tangent=curve.getTangentAt(t);
    const normal=new THREE.Vector3(tangent.z,0,-tangent.x).normalize();
    const side=i%2?1:-1,offset=1.12+random()*.55;
    const x=point.x+normal.x*side*offset;
    const z=point.z+normal.z*side*offset;
    const size=.52+random()*.82;
    const baseY=-.09+terrainRelief(x,z);
    dummy.position.set(x,baseY+.055*size,z);
    dummy.scale.set(size,size*.42,size*.72);
    dummy.rotation.set(random()*.18,random()*TAU,random()*.18);
    dummy.updateMatrix();stones.setMatrixAt(i,dummy.matrix);
    color.set(palette[Math.floor(random()*palette.length)]);
    stones.setColorAt(i,color);
  }
  stones.castShadow=false;stones.receiveShadow=true;stones.frustumCulled=false;
  game.scene.add(stones);game.riverBankStones=stones;

  const reedGeometry=makeReedClusterGeometry();
  const reedMaterial=new THREE.MeshStandardMaterial({
    color:'#fff',roughness:.94,flatShading:true,side:THREE.DoubleSide
  });
  const reeds=new THREE.InstancedMesh(reedGeometry,reedMaterial,RIVER_REED_LAYOUT.length);
  const headGeometry=new THREE.SphereGeometry(.055,5,4);
  const headMaterial=new THREE.MeshStandardMaterial({color:'#a98b59',roughness:1,flatShading:true});
  const heads=new THREE.InstancedMesh(headGeometry,headMaterial,RIVER_REED_LAYOUT.length);
  const reedPalette=['#638b55','#7e9f5d','#9eaa67','#557b56'];
  RIVER_REED_LAYOUT.forEach(([t,side,offset],index)=>{
    const point=curve.getPointAt(t),tangent=curve.getTangentAt(t);
    const normal=new THREE.Vector3(tangent.z,0,-tangent.x).normalize();
    const x=point.x+normal.x*side*offset;
    const z=point.z+normal.z*side*offset;
    const y=-.085+terrainRelief(x,z);
    const scale=.78+(index%4)*.12;
    const dummy=new THREE.Object3D();
    dummy.position.set(x,y,z);
    dummy.scale.setScalar(scale);
    dummy.rotation.set(0,Math.atan2(tangent.x,tangent.z)+(index%2)*.22,0);
    dummy.updateMatrix();reeds.setMatrixAt(index,dummy.matrix);
    color.set(reedPalette[index%reedPalette.length]);reeds.setColorAt(index,color);
    dummy.position.set(x,y+.58*scale,z);
    dummy.scale.setScalar(.85+scale*.12);
    dummy.rotation.set(0,0,0);dummy.updateMatrix();heads.setMatrixAt(index,dummy.matrix);
  });
  reeds.castShadow=false;reeds.receiveShadow=false;reeds.frustumCulled=false;
  heads.castShadow=false;heads.receiveShadow=false;heads.frustumCulled=false;
  game.scene.add(reeds,heads);game.riverReeds={reeds,heads};
}

function addRiverBridge(game,curve){
  const layout=RIVER_BRIDGE_LAYOUT;
  const center=curve.getPointAt(layout.curvePosition);
  const tangent=curve.getTangentAt(layout.curvePosition);
  const across=new THREE.Vector3(tangent.z,0,-tangent.x).normalize();
  const group=new THREE.Group();
  group.position.set(center.x,-.09+terrainRelief(center.x,center.z),center.z);
  group.rotation.y=Math.atan2(across.x,across.z);
  game.scene.add(group);

  const halfLength=layout.length*.5;
  const deckHeight=z=>.16+layout.rise*(1-(z/halfLength)*(z/halfLength));
  const deckGeometry=new THREE.BoxGeometry(layout.width,.12,.19);
  const deckMaterial=new THREE.MeshStandardMaterial({
    color:'#fff',roughness:.92,flatShading:true
  });
  const plankCount=17;
  const deck=new THREE.InstancedMesh(deckGeometry,deckMaterial,plankCount);
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  const plankPalette=['#9c704b','#a67b52','#8d6242','#b1875d'];
  for(let i=0;i<plankCount;i++){
    const z=-1.62+i*.2025;
    dummy.position.set(0,deckHeight(z),z);
    dummy.rotation.set(0,(i%3-1)*.008,0);
    dummy.updateMatrix();deck.setMatrixAt(i,dummy.matrix);
    color.set(plankPalette[i%plankPalette.length]);deck.setColorAt(i,color);
  }
  deck.castShadow=true;deck.receiveShadow=true;deck.frustumCulled=false;
  group.add(deck);

  const beamGeometry=new THREE.BoxGeometry(layout.width+.12,.14,.16);
  const beamMaterial=new THREE.MeshStandardMaterial({color:'#76543d',roughness:.96,flatShading:true});
  const beams=new THREE.InstancedMesh(beamGeometry,beamMaterial,5);
  [-1.42,-.71,0,.71,1.42].forEach((z,index)=>{
    dummy.position.set(0,deckHeight(z)-.12,z);
    dummy.rotation.set(0,0,0);dummy.updateMatrix();beams.setMatrixAt(index,dummy.matrix);
  });
  beams.castShadow=false;beams.receiveShadow=true;group.add(beams);

  const footingGeometry=new THREE.BoxGeometry(.46,.3,.5);
  const footingMaterial=new THREE.MeshStandardMaterial({color:'#918d79',roughness:1,flatShading:true});
  const footings=new THREE.InstancedMesh(footingGeometry,footingMaterial,4);
  let footingIndex=0;
  for(const x of [-1.04,1.04]){
    for(const z of [-1.72,1.72]){
      dummy.position.set(x,.015,z);dummy.rotation.set(0,0,0);
      dummy.updateMatrix();footings.setMatrixAt(footingIndex++,dummy.matrix);
    }
  }
  footings.castShadow=false;footings.receiveShadow=true;group.add(footings);

  const postGeometry=new THREE.BoxGeometry(.11,.7,.11);
  const postMaterial=new THREE.MeshStandardMaterial({color:'#855f42',roughness:.94,flatShading:true});
  const posts=new THREE.InstancedMesh(postGeometry,postMaterial,14);
  let postIndex=0;
  for(const x of [-1.08,1.08]){
    for(let i=0;i<7;i++){
      const z=-1.4+i*.4667;
      dummy.position.set(x,deckHeight(z)+.39,z);
      dummy.rotation.set(0,0,0);dummy.updateMatrix();posts.setMatrixAt(postIndex++,dummy.matrix);
    }
  }
  posts.castShadow=false;posts.receiveShadow=false;group.add(posts);

  const railGeometry=new THREE.BoxGeometry(.14,.14,.49);
  const railMaterial=new THREE.MeshStandardMaterial({color:'#76543d',roughness:.94,flatShading:true});
  const rails=new THREE.InstancedMesh(railGeometry,railMaterial,12);
  let railIndex=0;
  for(const x of [-1.08,1.08]){
    for(let i=0;i<6;i++){
      const z=-1.175+i*.47;
      const before=deckHeight(z-.235),after=deckHeight(z+.235);
      dummy.position.set(x,deckHeight(z)+.74,z);
      dummy.rotation.set(-Math.atan((after-before)/.47),0,0);
      dummy.updateMatrix();rails.setMatrixAt(railIndex++,dummy.matrix);
    }
  }
  rails.castShadow=false;rails.receiveShadow=false;group.add(rails);
  game.riverBridge={group,deck,beams,posts,rails,footings};
}

function addTributaryStream(game,waterMaterial){
  const curve=new THREE.CatmullRomCurve3(
    RIVER_TRIBUTARY_POINTS.map(([x,z])=>new THREE.Vector3(x,-.017,z))
  );
  const samples=curve.getPoints(48),positions=[],uv=[],indices=[];
  for(let i=0;i<samples.length;i++){
    const point=samples[i],tangent=curve.getTangent(i/(samples.length-1));
    const side=new THREE.Vector3(tangent.z,0,-tangent.x).normalize();
    const width=.31+.08*Math.sin(i*.17);
    const left=point.clone().addScaledVector(side,width);
    const right=point.clone().addScaledVector(side,-width);
    positions.push(left.x,left.y,left.z,right.x,right.y,right.z);
    uv.push(0,i/(samples.length-1),1,i/(samples.length-1));
    if(i<samples.length-1){const a=i*2;indices.push(a,a+1,a+2,a+1,a+3,a+2);}
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  const stream=new THREE.Mesh(geometry,waterMaterial);
  stream.receiveShadow=false;game.scene.add(stream);game.tributaryCurve=curve;
}

function addWater(game){
  const curve=new THREE.CatmullRomCurve3(
    RIVER_CONTROL_POINTS.map(([x,z])=>new THREE.Vector3(x,-.025,z))
  );
  const samples=curve.getPoints(120),positions=[],uv=[],indices=[];
  for(let i=0;i<samples.length;i++){
    const point=samples[i],tangent=curve.getTangent(i/(samples.length-1));
    const side=new THREE.Vector3(tangent.z,0,-tangent.x).normalize();
    const width=1.05+.18*Math.sin(i*.21);
    const left=point.clone().addScaledVector(side,width);
    const right=point.clone().addScaledVector(side,-width);
    positions.push(left.x,left.y,left.z,right.x,right.y,right.z);
    uv.push(0,i/(samples.length-1),1,i/(samples.length-1));
    if(i<samples.length-1){const a=i*2;indices.push(a,a+1,a+2,a+1,a+3,a+2);}
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  const waterMaterial=new THREE.MeshPhysicalMaterial({
    color:'#78bfce',roughness:.24,metalness:.08,transparent:true,opacity:.9,
    side:THREE.DoubleSide,clearcoat:.65,clearcoatRoughness:.2
  });
  const water=new THREE.Mesh(geometry,waterMaterial);
  water.receiveShadow=true;game.scene.add(water);game.waterMaterial=waterMaterial;
  game.riverCurve=curve;

  addRiverBanks(game,curve);
  addTributaryStream(game,waterMaterial);
  addRiverBridge(game,curve);
}


export function buildMeadowArena(game){
  game.treeTops=[];game.windmills=[];game.windShaders=[];game.effectsGround=[];
  const ground=new THREE.Mesh(
    makeTerrainGeometry(40,30,96,72),
    new THREE.MeshStandardMaterial({map:meadowTexture(),roughness:1,metalness:0})
  );
  ground.rotation.x=-Math.PI/2;ground.position.y=-.09;ground.receiveShadow=true;game.scene.add(ground);

  const outerGrass=new THREE.Mesh(
    makeTerrainGeometry(70,54,168,130,0,-4),
    new THREE.MeshStandardMaterial({color:'#6e9862',roughness:1})
  );
  outerGrass.rotation.x=-Math.PI/2;outerGrass.position.set(0,-.12,-4);outerGrass.receiveShadow=true;game.scene.add(outerGrass);
  game.meadowTerrainMeshes=[ground,outerGrass];

  // A low, broken ring of old stones makes a natural magical clearing, not a boxed arena.
  const stoneMat=new THREE.MeshStandardMaterial({color:'#b8a98a',roughness:.95,flatShading:true});
  const gold=new THREE.MeshStandardMaterial({color:'#d8b574',metalness:.38,roughness:.48,emissive:'#735128',emissiveIntensity:.13});
  const mint=new THREE.MeshStandardMaterial({color:'#83cbb7',metalness:.22,roughness:.32,emissive:'#297a72',emissiveIntensity:.25});
  for(let i=0;i<10;i++){
    const a=i*TAU/10+.12,r=4.35+(i%3)*.12;
    const stone=new THREE.Mesh(new THREE.DodecahedronGeometry(.52,0),stoneMat);
    stone.position.set(Math.cos(a)*r,.24,Math.sin(a)*r);stone.scale.set(.78,.65,.48);
    stone.rotation.set(.1,i*.7,.12);stone.castShadow=true;stone.receiveShadow=true;game.scene.add(stone);
  }
  [[3.5,.052,gold],[3.18,.026,mint],[2.65,.035,gold],[1.15,.025,mint]].forEach(([radius,tube,material])=>{
    const ring=new THREE.Mesh(new THREE.TorusGeometry(radius,tube,8,100),material);
    ring.rotation.x=Math.PI/2;ring.position.y=.095;ring.castShadow=true;game.scene.add(ring);
  });
  for(let i=0;i<12;i++){
    const a=i*TAU/12;
    const rune=new THREE.Mesh(new THREE.OctahedronGeometry(.15),new THREE.MeshStandardMaterial({color:'#f8e6bb',emissive:'#77cbb9',emissiveIntensity:.32,flatShading:true}));
    rune.position.set(Math.cos(a)*3.78,.22,Math.sin(a)*3.78);rune.scale.set(.68,.4,1.1);game.scene.add(rune);
  }

  const coreGroup=new THREE.Group();coreGroup.position.set(0,2.55,0);game.scene.add(coreGroup);
  const core=new THREE.Mesh(new THREE.IcosahedronGeometry(.48,2),new THREE.MeshPhysicalMaterial({color:'#b7e7d9',emissive:'#4a9d8c',emissiveIntensity:.42,roughness:.22,metalness:.12,clearcoat:.8}));
  core.castShadow=true;coreGroup.add(core);
  const inner=new THREE.Mesh(new THREE.OctahedronGeometry(.28,1),new THREE.MeshStandardMaterial({color:'#fff0c8',emissive:'#d4a75d',emissiveIntensity:.6,roughness:.25,metalness:.2}));
  coreGroup.add(inner);
  const orbitA=new THREE.Mesh(new THREE.TorusGeometry(.92,.026,8,80),new THREE.MeshBasicMaterial({color:'#f5dfad'}));orbitA.rotation.set(.8,.35,.3);coreGroup.add(orbitA);
  const orbitB=new THREE.Mesh(new THREE.TorusGeometry(1.25,.018,8,80),new THREE.MeshBasicMaterial({color:'#8fe0ce'}));orbitB.rotation.set(1.3,-.4,.15);coreGroup.add(orbitB);
  coreGroup.add(new THREE.PointLight('#80dcca',3.2,6,2));game.magicCore=coreGroup;game.magicOrbits=[orbitA,orbitB];

  addWater(game);
  const hillMat=new THREE.MeshStandardMaterial({color:'#8eaf78',roughness:1,flatShading:true});
  [[-17,-13,7,4,8],[18,-14,8,4,9],[-22,0,7,6,8],[24,3,8,5,8]].forEach(([x,z,sx,sy,sz])=>{
    const hill=new THREE.Mesh(new THREE.IcosahedronGeometry(1,2),hillMat);
    hill.position.set(x,sy*.35,z);hill.scale.set(sx,sy,sz);hill.receiveShadow=true;game.scene.add(hill);
  });

  // Small landmarks in the distance make the meadow feel like a place.
  addCottage(game,-8.9,-12.1);
  game.obstacles.push({x:-8.9,z:-12.1,radius:2.25,fixed:true,projectileCenterY:1.75,projectileRadius:2.45});
  addWindmill(game,8.9,-12.4);
  game.obstacles.push({x:8.9,z:-12.4,radius:1.8,fixed:true,projectileCenterY:3.1,projectileRadius:2.15});
  [[-4.9,-10.4],[0,-11.8],[4.3,-10.6]].forEach(([x,z],i)=>addStandingStone(game,x,z,2.0+(i%2)*.5,(i-1)*.08));

  const trees=[
    [-11.2,-4.8,1.05,.2,0],[11.3,-4.2,1.05,1.1,1],[-10.8,4.7,.92,2.1,2],
    [10.9,4.2,.98,2.7,0],[-6.1,8.1,.88,3.6,1],[5.7,8.4,.92,4.4,2],
    [-15,-1.7,1.2,5.1,0],[15.2,1.4,1.12,5.8,1]
  ];
  trees.forEach(([x,z,s,p,variant])=>addTree(game,x,z,s,p,variant));

  const bushes=[
    [-8.8,-1.8,.8,0],[8.6,-2.8,.92,1],[-8.9,5.9,1.04,2],[8.7,5.8,.8,0],
    [-13,3.2,.92,1],[13,-4.5,1.04,2],[-4.8,9.3,.8,0],[3.4,9.5,.92,1],
    [-15,8.4,.9,2],[15.3,8.7,.86,0],[-15,-8.7,.92,1],[15.4,-9.2,.88,2]
  ];
  bushes.forEach(([x,z,s,variant])=>addBush(game,x,z,s,variant));

  addFernPatches(game);
  addRockScatter(game);
  addGiantMushroomPatches(game);
  addGrass(game);
  addFlowers(game);
  addWildflowerPatches(game);
  addFireflies(game);

  // The destructible props are scattered through the clearing like things left by its keeper.
  const props=[
    ['crate',-7.8,-2.8,1.1,1.1,2.6],['barrel',-6.4,3.9,.78,1.15,2.1],
    ['vase',-3.8,5.1,.72,1,1.6],['stone',4.5,4.6,1.35,1.3,3.5],
    ['crate',7.0,3.1,1.1,1.1,2.6],['barrel',8.4,1.2,.78,1.15,2.1],
    ['stone',8.8,-4.7,1.25,1.3,3.5],['vase',4.5,-5.0,.72,1,1.6],
    ['crate',-4.7,-5.3,1.1,1.1,2.6],['stone',-9.2,1.0,1.15,1.3,3.5],
    ['barrel',1.8,5.9,.78,1.15,2.1],['crate',6.1,-1.5,1.1,1.1,2.6]
  ];
  props.forEach(p=>game.addProp(...p));
}

export function animateMeadow(game,dt){
  if (game.player && game.firstPersonMode) {
    const p = game.player.position;
    // First-person camera stays player-anchored; the cinematic director only
    // steers its look, lens and tiny recoil offsets while the projectile is live.
    const neutralPitch = Math.atan2(6.05, 10.25);
    const viewPitch = THREE.MathUtils.clamp(neutralPitch - game.cameraPitch - .085, -.72, .24);
    const cinematic = game.fireballCinematic;
    if (cinematic?.active) {
      advanceFireballCinematic(
        cinematic, dt,
        p.x, p.y + 1.62, p.z,
        game.cameraYaw, viewPitch
      );
      game.camera.position.set(
        p.x + cinematic.offsetX,
        p.y + 1.62 + cinematic.offsetY,
        p.z + cinematic.offsetZ
      );
      game.camera.rotation.order = 'YXZ';
      game.camera.rotation.set(cinematic.pitch, cinematic.yaw, cinematic.roll, 'YXZ');
      if (Math.abs(game.camera.fov - cinematic.fov) > 0.015) {
        game.camera.fov = cinematic.fov;
        game.camera.updateProjectionMatrix();
      }
    } else {
      game.camera.position.set(p.x, p.y + 1.62, p.z);
      game.camera.rotation.order = 'YXZ';
      game.camera.rotation.set(viewPitch, game.cameraYaw, 0, 'YXZ');
      if (Math.abs(game.camera.fov - game.baseCameraFov) > 0.015) {
        game.camera.fov = game.baseCameraFov;
        game.camera.updateProjectionMatrix();
      }
    }
    renderFireballCinematicOverlay(game.fireballCinematicOverlay, cinematic);
    game.camera.updateMatrixWorld(true);
  } else if (game.player) {
    const p = game.player.position;
    const look = new THREE.Vector3(p.x, p.y + 1.2, p.z - 2.45);
    const horizontal = game.cameraDistance * Math.cos(game.cameraPitch);
    const vertical = game.cameraDistance * Math.sin(game.cameraPitch);
    const cameraTarget = new THREE.Vector3(
      look.x + Math.sin(game.cameraYaw) * horizontal,
      look.y + vertical,
      look.z + Math.cos(game.cameraYaw) * horizontal
    );
    const smoothing = 1 - Math.exp(-dt * 16);
    game.camera.position.lerp(cameraTarget, smoothing);
    game.cameraLook.lerp(look, smoothing);
    game.camera.lookAt(game.cameraLook);
  }
  if(game.sunLight&&game.player){
    const p=game.player.position;
    game.sunLight.position.set(p.x-42,p.y+72,p.z+32);
    game.sunLight.target.position.set(p.x,p.y,p.z);
    game.sunLight.target.updateMatrixWorld();
  }
  const shader=game.grassMaterial?.userData?.shader;
  if(shader?.uniforms?.uMeadowTime)shader.uniforms.uMeadowTime.value=game.worldTime;
  game.treeTops?.forEach(t=>{t.group.rotation.z=Math.sin(game.worldTime*.72+t.phase)*t.amount;t.group.rotation.x=Math.cos(game.worldTime*.58+t.phase)*t.amount*.55;});
  game.windmills?.forEach((m,i)=>{m.rotation.z+=dt*(.34+i*.025);});
  if(game.magicCore){
    game.magicCore.rotation.y+=dt*.24;
    game.magicCore.rotation.x=Math.sin(game.worldTime*.35)*.09;
    game.magicCore.position.y=2.55+Math.sin(game.worldTime*1.6)*.1;
    game.magicOrbits[0].rotation.z+=dt*.55;game.magicOrbits[1].rotation.y-=dt*.42;
  }
  if(game.cottageSmoke)game.cottageSmoke.position.y=4.1+Math.sin(game.worldTime*.45)*.13;
  if(game.fireflies){
    const attribute=game.fireflies.points.geometry.attributes.position;
    for(let i=0;i<game.fireflies.phases.length;i++){
      const phase=game.fireflies.phases[i],k=i*3;
      attribute.array[k]=game.fireflies.base[k]+Math.sin(game.worldTime*.42+phase)*.16;
      attribute.array[k+1]=game.fireflies.base[k+1]+Math.sin(game.worldTime*1.35+phase)*.28;
      attribute.array[k+2]=game.fireflies.base[k+2]+Math.cos(game.worldTime*.36+phase)*.14;
    }
    attribute.needsUpdate=true;
    game.fireflies.points.material.opacity=.52+Math.sin(game.worldTime*2.1)*.16;
  }
  if(game.mushroomSpores){
    const attribute=game.mushroomSpores.points.geometry.attributes.position;
    for(let i=0;i<game.mushroomSpores.phases.length;i++){
      const phase=game.mushroomSpores.phases[i],k=i*3;
      attribute.array[k]=game.mushroomSpores.base[k]+Math.sin(game.worldTime*.38+phase)*.12;
      attribute.array[k+1]=game.mushroomSpores.base[k+1]+Math.sin(game.worldTime*.82+phase)*.22;
      attribute.array[k+2]=game.mushroomSpores.base[k+2]+Math.cos(game.worldTime*.34+phase)*.12;
    }
    attribute.needsUpdate=true;
    game.mushroomSpores.points.material.opacity=.4+Math.sin(game.worldTime*1.35)*.16;
  }
}
