import * as THREE from 'three';
import {
  advanceFireballCinematic,
  renderFireballCinematicOverlay
} from './fireball-cinematic.js';
import { HILLS_WIZARD_EYE_HEIGHT } from './hills-world.js';

export function buildLighting(g){
  g.scene.background=new THREE.Color('#83d1ed');g.scene.fog=new THREE.Fog('#b9e2e8',280,760);
  g.scene.add(new THREE.HemisphereLight('#e5fbff','#6f8d62',1.25));
  const sun=new THREE.DirectionalLight('#fff0cf',2.05);sun.position.set(-42,72,32);sun.castShadow=true;
  sun.shadow.mapSize.set(512,512);Object.assign(sun.shadow.camera,{left:-48,right:48,top:48,bottom:-48,near:.5,far:180});
  sun.shadow.bias=-.00018;sun.shadow.normalBias=.025;g.scene.add(sun);g.sunLight=sun;
  const fill=new THREE.DirectionalLight('#b7e9ff',.38);fill.position.set(13,10,-12);g.scene.add(fill);
  // The siege scenario is placed far from world origin on the imported GLB.
  // Five small legacy point lights were left behind at (0, 0, 0), where they
  // never illuminate the actual battlefield but still inflate every lit shader.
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

/**
 * Player/camera director retained independently of the removed meadow renderer.
 * First person stays grounded to the imported GLB; the Fireball cinematic may
 * temporarily steer the lens and offset without changing the map or aim anchor.
 */
export function animateWorld(game, dt) {
  if (game.player && game.firstPersonMode) {
    const player = game.player.position;
    const neutralPitch = Math.atan2(6.05, 10.25);
    const viewPitch = THREE.MathUtils.clamp(
      neutralPitch - game.cameraPitch - .085, -.72, .24
    );
    const cinematic = game.fireballCinematic;

    if (cinematic?.active) {
      advanceFireballCinematic(
        cinematic, dt,
        player.x, player.y + HILLS_WIZARD_EYE_HEIGHT, player.z,
        game.cameraYaw, viewPitch
      );
      game.camera.position.set(
        player.x + cinematic.offsetX,
        player.y + HILLS_WIZARD_EYE_HEIGHT + cinematic.offsetY,
        player.z + cinematic.offsetZ
      );
      game.camera.rotation.order = 'YXZ';
      game.camera.rotation.set(cinematic.pitch, cinematic.yaw, cinematic.roll, 'YXZ');
      if (Math.abs(game.camera.fov - cinematic.fov) > .015) {
        game.camera.fov = cinematic.fov;
        game.camera.updateProjectionMatrix();
      }
    } else {
      game.camera.position.set(player.x, player.y + HILLS_WIZARD_EYE_HEIGHT, player.z);
      game.camera.rotation.order = 'YXZ';
      game.camera.rotation.set(viewPitch, game.cameraYaw, 0, 'YXZ');
      if (Math.abs(game.camera.fov - game.baseCameraFov) > .015) {
        game.camera.fov = game.baseCameraFov;
        game.camera.updateProjectionMatrix();
      }
    }
    renderFireballCinematicOverlay(game.fireballCinematicOverlay, cinematic);
    game.camera.updateMatrixWorld(true);
  } else if (game.player) {
    const player = game.player.position;
    const look = new THREE.Vector3(player.x, player.y + 1.2, player.z - 2.45);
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

  if (game.sunLight && game.player) {
    const player = game.player.position;
    game.sunLight.position.set(player.x - 42, player.y + 72, player.z + 32);
    game.sunLight.target.position.set(player.x, player.y, player.z);
    game.sunLight.target.updateMatrixWorld();
  }
}
