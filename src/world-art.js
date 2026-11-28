import * as THREE from 'three';
import { buildMeadowArena, animateMeadow } from './meadow-art.js';

export function buildLighting(g){
  g.scene.background=new THREE.Color('#83d1ed');g.scene.fog=new THREE.Fog('#b9e2e8',420,980);
  g.scene.add(new THREE.HemisphereLight('#e5fbff','#6f8d62',1.25));
  const sun=new THREE.DirectionalLight('#fff0cf',2.05);sun.position.set(-42,72,32);sun.castShadow=true;
  sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-48,right:48,top:48,bottom:-48,near:.5,far:180});
  sun.shadow.bias=-.00018;sun.shadow.normalBias=.025;g.scene.add(sun);g.sunLight=sun;
  const fill=new THREE.DirectionalLight('#b7e9ff',.38);fill.position.set(13,10,-12);g.scene.add(fill);
  [[-9,-4,'#ffb36b'],[0,-5,'#79e5df'],[9,3,'#9b8cff'],[-8,5,'#f08ca4'],[8,-5,'#9ce5a2']].forEach(([x,z,c])=>{
    const l=new THREE.PointLight(c,2.8,8,2);l.position.set(x,3.1,z);g.scene.add(l);
  });
}
function makeFloorTexture(renderer){
  const c=document.createElement('canvas');c.width=1040;c.height=600;const g=c.getContext('2d');g.fillStyle='#e9d8b8';g.fillRect(0,0,c.width,c.height);
  const tile=65;
  for(let y=0;y<c.height;y+=tile)for(let x=0;x<c.width;x+=tile){
    const grass=((x/tile+y/tile)%2===0),v=THREE.MathUtils.randFloat(-7,7),base=grass?[133,185,116]:[232,214,178];
    g.fillStyle='rgb('+base.map(n=>THREE.MathUtils.clamp(n+v,0,255)).join(',')+')';g.fillRect(x+1,y+1,tile-2,tile-2);
    g.fillStyle=grass?'rgba(255,255,255,.15)':'rgba(255,255,255,.29)';g.fillRect(x+3,y+3,tile-6,3);
    g.fillStyle='rgba(68,77,57,.09)';g.fillRect(x+3,y+tile-5,tile-6,2);
    for(let i=0;i<5;i++){g.fillStyle=grass?'rgba(45,105,68,.11)':'rgba(151,108,70,.10)';g.fillRect(x+THREE.MathUtils.randFloat(7,58),y+THREE.MathUtils.randFloat(7,58),2,2);}
  }
  const cx=520,cy=300,glow=g.createRadialGradient(cx,cy,70,cx,cy,220);glow.addColorStop(0,'rgba(252,239,205,.36)');glow.addColorStop(1,'rgba(252,239,205,0)');
  g.fillStyle=glow;g.fillRect(cx-220,cy-220,440,440);
  [[142,'rgba(125,94,64,.55)',5],[128,'rgba(255,250,222,.78)',2],[100,'rgba(103,173,159,.6)',5],[88,'rgba(255,250,222,.6)',2],[43,'rgba(203,137,104,.68)',3]].forEach(([r,col,w])=>{g.beginPath();g.arc(cx,cy,r,0,Math.PI*2);g.strokeStyle=col;g.lineWidth=w;g.stroke();});
  g.strokeStyle='rgba(255,250,224,.55)';g.lineWidth=3;
  for(let i=0;i<12;i++){const a=i*Math.PI/6;g.beginPath();g.moveTo(cx+Math.cos(a)*55,cy+Math.sin(a)*55);g.lineTo(cx+Math.cos(a)*126,cy+Math.sin(a)*126);g.stroke();}
  g.fillStyle='rgba(151,109,66,.68)';g.font='bold 28px Georgia';g.textAlign='center';g.textBaseline='middle';
  for(let i=0;i<8;i++){const a=i*Math.PI/4;g.fillText('✦',cx+Math.cos(a)*162,cy+Math.sin(a)*162);}
  g.strokeStyle='rgba(94,145,116,.58)';g.lineWidth=10;g.strokeRect(10,10,1020,580);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());return t;
}
function palm(scene,x,z,index){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=index*.62;scene.add(g);
  const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.13,.25,2.9,7),new THREE.MeshStandardMaterial({color:'#a9784c',roughness:.92,flatShading:true}));
  trunk.position.y=1.42;trunk.rotation.z=index%2===0?.08:-.08;trunk.castShadow=true;g.add(trunk);
  const crown=new THREE.Group();crown.position.y=2.78;g.add(crown);
  const mats=['#4f9b65','#65ad6a','#8dbd70'].map(color=>new THREE.MeshStandardMaterial({color,roughness:.86,flatShading:true,side:THREE.DoubleSide}));
  for(let i=0;i<7;i++){const a=i*Math.PI*2/7,d=new THREE.Vector3(Math.cos(a),-.28,Math.sin(a)).normalize();const leaf=new THREE.Mesh(new THREE.ConeGeometry(.18,2.05,5),mats[i%3]);leaf.position.copy(d).multiplyScalar(.92);leaf.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d);leaf.castShadow=true;crown.add(leaf);}
  const fruit=new THREE.Mesh(new THREE.IcosahedronGeometry(.22,0),new THREE.MeshStandardMaterial({color:'#e9a65f',flatShading:true}));fruit.position.y=2.7;g.add(fruit);
}
function planter(scene,x,z,index){
  const g=new THREE.Group();g.position.set(x,0,z);scene.add(g);
  const bed=new THREE.Mesh(new THREE.BoxGeometry(2.35,.42,1.05),new THREE.MeshStandardMaterial({color:index%2?'#d7c49f':'#c6d6c1',roughness:.9,flatShading:true}));bed.position.y=.18;bed.castShadow=true;g.add(bed);
  const soil=new THREE.Mesh(new THREE.BoxGeometry(2.08,.12,.8),new THREE.MeshStandardMaterial({color:'#795c48'}));soil.position.y=.43;g.add(soil);
  for(let i=0;i<7;i++){const x0=THREE.MathUtils.randFloat(-.85,.85),z0=THREE.MathUtils.randFloat(-.27,.27),h=THREE.MathUtils.randFloat(.3,.58);
    const stem=new THREE.Mesh(new THREE.CylinderGeometry(.025,.045,h,5),new THREE.MeshStandardMaterial({color:'#47895b'}));stem.position.set(x0,.47+h/2,z0);g.add(stem);
    const flower=new THREE.Mesh(new THREE.IcosahedronGeometry(.15,1),new THREE.MeshStandardMaterial({color:['#ee9d9c','#f5d17e','#8fcfc1','#af9be0'][i%4],roughness:.48,flatShading:true}));flower.position.set(x0,.55+h,z0);g.add(flower);}
}
function cloud(scene,x,y,z,s=1){
  const g=new THREE.Group();g.position.set(x,y,z);g.scale.setScalar(s);scene.add(g);const m=new THREE.MeshStandardMaterial({color:'#f6fbf7',roughness:1,flatShading:true});
  [[0,0,0,.8],[.72,-.06,.08,.56],[-.65,-.08,.02,.58],[.18,.28,-.04,.55]].forEach(([x0,y0,z0,r])=>{const p=new THREE.Mesh(new THREE.IcosahedronGeometry(r,1),m);p.position.set(x0,y0,z0);p.scale.y=.55;g.add(p);});
}
function entrance(scene){
  const g=new THREE.Group();g.position.set(-.2,0,-7.02);scene.add(g);
  const stone=new THREE.MeshStandardMaterial({color:'#d8c49f',roughness:.9,flatShading:true}),trim=new THREE.MeshStandardMaterial({color:'#bb8b5a',roughness:.65,metalness:.12});
  [-2.15,2.15].forEach(x=>{const c=new THREE.Mesh(new THREE.CylinderGeometry(.36,.44,3.3,8),stone);c.position.set(x,1.55,0);c.castShadow=true;g.add(c);const b=new THREE.Mesh(new THREE.CylinderGeometry(.6,.62,.3,8),trim);b.position.set(x,.15,0);g.add(b);const cap=new THREE.Mesh(new THREE.CylinderGeometry(.56,.46,.28,8),trim);cap.position.set(x,3.22,0);g.add(cap);});
  const beam=new THREE.Mesh(new THREE.BoxGeometry(5.3,.42,.55),stone);beam.position.y=3.48;beam.castShadow=true;g.add(beam);
  const plaque=new THREE.Mesh(new THREE.BoxGeometry(2.2,.7,.13),new THREE.MeshStandardMaterial({color:'#73b9ad',roughness:.4,metalness:.18}));plaque.position.set(0,3.45,.36);g.add(plaque);
  const star=new THREE.Mesh(new THREE.OctahedronGeometry(.26),new THREE.MeshStandardMaterial({color:'#ffdf9a',emissive:'#d58b39',emissiveIntensity:.8}));star.position.set(0,3.49,.47);g.add(star);
}
export function buildArena(game){ buildMeadowArena(game); }

export function buildFrogWizardFallback() {
  const root = new THREE.Group();
  root.name = 'FrogWizardFallback';

  const skin = new THREE.MeshStandardMaterial({ color: '#62a86c', roughness: .78, flatShading: true });
  const robe = new THREE.MeshStandardMaterial({ color: '#3e426e', roughness: .86, flatShading: true });
  const hatMaterial = new THREE.MeshStandardMaterial({ color: '#65518d', roughness: .76, flatShading: true });
  const gold = new THREE.MeshStandardMaterial({ color: '#e5bd70', metalness: .28, roughness: .42 });
  const eyeMaterial = new THREE.MeshStandardMaterial({ color: '#f3e7ae', roughness: .3 });
  const pupilMaterial = new THREE.MeshStandardMaterial({ color: '#26363b', roughness: .2 });

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(.36, .58, 4, 8), robe);
  body.position.y = .78;
  body.castShadow = true;
  root.add(body);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(.31, 12, 10), new THREE.MeshStandardMaterial({ color: '#93b981', roughness: .86 }));
  belly.position.set(0, .76, .27);
  belly.scale.set(.86, .95, .38);
  root.add(belly);

  const head = new THREE.Mesh(new THREE.SphereGeometry(.49, 14, 12), skin);
  head.position.set(0, 1.55, .05);
  head.scale.set(1.12, .84, .98);
  head.castShadow = true;
  root.add(head);

  for (const side of [-1, 1]) {
    const eyeSocket = new THREE.Mesh(new THREE.SphereGeometry(.19, 10, 8), skin);
    eyeSocket.position.set(side * .235, 1.79, .29);
    eyeSocket.scale.set(.95, 1.08, .9);
    root.add(eyeSocket);

    const eyeball = new THREE.Mesh(new THREE.SphereGeometry(.132, 10, 8), eyeMaterial);
    eyeball.position.set(side * .235, 1.79, .405);
    root.add(eyeball);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(.061, 8, 6), pupilMaterial);
    pupil.position.set(side * .235, 1.785, .513);
    root.add(pupil);

    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(.105, .39, 4, 7), robe);
    arm.position.set(side * .47, .98, .015);
    arm.rotation.z = side * -.38;
    arm.castShadow = true;
    root.add(arm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(.13, 8, 7), skin);
    hand.position.set(side * .55, .69, .16);
    root.add(hand);

    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(.13, .32, 4, 7), skin);
    leg.position.set(side * .23, .22, .02);
    leg.castShadow = true;
    root.add(leg);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(.18, 8, 6), skin);
    foot.position.set(side * .25, .1, .16);
    foot.scale.set(1.1, .62, 1.35);
    root.add(foot);
  }

  const mouth = new THREE.Mesh(
    new THREE.TorusGeometry(.13, .018, 6, 18, Math.PI),
    new THREE.MeshStandardMaterial({ color: '#3c5742', roughness: .75 })
  );
  mouth.position.set(0, 1.36, .48);
  mouth.rotation.z = Math.PI;
  root.add(mouth);

  const brim = new THREE.Mesh(new THREE.CylinderGeometry(.59, .59, .11, 12), hatMaterial);
  brim.position.y = 2.03;
  brim.castShadow = true;
  root.add(brim);

  const hat = new THREE.Mesh(new THREE.ConeGeometry(.42, .86, 9), hatMaterial);
  hat.position.set(0, 2.48, -.015);
  hat.rotation.z = -.1;
  hat.castShadow = true;
  root.add(hat);

  const hatBand = new THREE.Mesh(new THREE.TorusGeometry(.43, .04, 7, 28), gold);
  hatBand.rotation.x = Math.PI / 2;
  hatBand.position.y = 2.12;
  root.add(hatBand);

  const sigil = new THREE.Mesh(
    new THREE.OctahedronGeometry(.12),
    new THREE.MeshStandardMaterial({ color: '#ffe6a5', emissive: '#d99d47', emissiveIntensity: .8 })
  );
  sigil.position.set(.25, 2.58, .08);
  root.add(sigil);

  root.traverse(node => {
    if (node.isMesh) {
      node.castShadow = true;
      node.receiveShadow = true;
    }
  });
  return root;
}

// Kept as an explicit, testable no-enemy contract for the meadow.
export function buildWisps() {
  return [];
}

export function animateWorld(game, dt) {
  animateMeadow(game, dt);
}
