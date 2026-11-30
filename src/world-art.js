import * as THREE from 'three';

export function buildLighting(g){
  g.scene.background=new THREE.Color('#83d1ed');g.scene.fog=new THREE.Fog('#b9e2e8',280,760);
  g.scene.add(new THREE.HemisphereLight('#e5fbff','#6f8d62',1.25));
  const sun=new THREE.DirectionalLight('#fff0cf',2.05);sun.position.set(-42,72,32);sun.castShadow=true;
  sun.shadow.mapSize.set(512,512);Object.assign(sun.shadow.camera,{left:-48,right:48,top:48,bottom:-48,near:.5,far:180});
  sun.shadow.bias=-.00018;sun.shadow.normalBias=.025;g.scene.add(sun);g.sunLight=sun;
  const fill=new THREE.DirectionalLight('#b7e9ff',.38);fill.position.set(13,10,-12);g.scene.add(fill);
  [[-9,-4,'#ffb36b'],[0,-5,'#79e5df'],[9,3,'#9b8cff'],[-8,5,'#f08ca4'],[8,-5,'#9ce5a2']].forEach(([x,z,c])=>{
    const l=new THREE.PointLight(c,2.8,8,2);l.position.set(x,3.1,z);g.scene.add(l);
  });
}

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

// The landscape is rendered exclusively from The Hills GLB. This hook remains
// intentionally empty so the shared frame loop does not rebuild or animate
// any procedural map, meadow, forest or terrain.
export function animateWorld() {}
