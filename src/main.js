import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SpellVFX } from './spell-vfx.js';
import { clone as cloneSkinnedModel } from 'three/addons/utils/SkeletonUtils.js';
import { buildLighting as buildArtLighting, animateWorld } from './world-art.js';
import { buildSiegeArena, SIEGE_CAMERA_FOV, SIEGE_CAMERA_PITCH, SIEGE_CAMERA_YAW, SIEGE_PLAYER_START, SIEGE_PLAYER_MOVEMENT_RADIUS, constrainWizardToOverlook } from './siege-arena.js';
import { SIEGE_RULES, applySiegeBlast, countLiving, evaluateSiege, remainingDefenseValue } from './siege-rules.js';
import { recognizeGesture } from './gesture.js';
import { fireballGlyphChargeProgress } from './fireball-charge.js';
import { FIREBALL_TRAJECTORY, ballisticPositionAt, findNearestSphereHit } from './fireball-trajectory.js';
import { glyphScreenCenter, normalizedDeviceCoordinates, ballisticLaunchToTarget } from './fireball-aim.js';
import { createFireballVisual, updateFireballVisual } from './fireball-visual.js';
import { createFireballImpactVisuals, updateFireballImpactVisual, createFireballLaunchVisuals, updateFireballLaunchVisual } from './fireball-impact.js';
import { createFireballCinematicState, createFireballCinematicOverlay, beginFireballCinematic, beginFireballImpactCinematic, updateFireballCinematicTarget, interruptFireballCinematic } from './fireball-cinematic.js';
import { FIREBALL_BURN, advanceFireBurnState, createFireBurnState, findFireSpreadTarget, isFireballCombustible } from './fireball-mechanics.js';
import { cameraRelativeMovement } from './camera-controls.js';
import { disableSkinnedMeshFrustumCulling, forceOpaqueCharacterMaterials } from './character-rendering.js';
import {
  replaceSiegeTroopsWithSoldierModel,
  syncSiegeCrowdUnits,
  hideSiegeCrowdUnits,
  materializeSiegeSoldierForDeath
} from './siege-soldiers.js';
import { createSiegeRagdoll, stepSiegeRagdoll } from './siege-ragdoll.js';
import { createSiegeSoldierFragments } from './siege-dismember.js';
import { mountHillsWorldAsset, buildHillsWorldSurface, findBestSiegePlacement, findBestHillsWizardVantage, findHillsBattleCamera, HILLS_WORLD_TARGET } from './hills-world.js';
import { fitFirstPersonGearModel } from './first-person-gear.js';
import { areRequiredAssetsReady, summarizeRequiredAssets } from './loading-gate.js';
import { applyCastleBlastDamage, buildDestructibleCastle } from './castle.js';
import './style.css';

const W = 26, D = 15, clamp = (v,a,b) => Math.max(a,Math.min(b,v));
const MAX_DETAILED_FIREBALL_CASUALTIES = 8;
const MAIN_CHARACTER_MODEL_URL = `${import.meta.env.BASE_URL}assets/new-character.glb`;
const SIEGE_SOLDIER_MODEL_URL = `${import.meta.env.BASE_URL}assets/soldier-rigged.glb`;
const HILLS_WORLD_MODEL_URL = `${import.meta.env.BASE_URL}assets/the_hills.glb`;
const STAFF_MODEL_URL = `${import.meta.env.BASE_URL}assets/golden_daim_staff.glb`;
const SPELLBOOK_MODEL_URL = `${import.meta.env.BASE_URL}assets/the_paladins_big_book_of_spells.glb`;
const rand = (a,b) => a + Math.random() * (b-a);
const dist = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);

function disposeObjectTree(root){
  root.traverse(node=>{
    if(node.geometry)node.geometry.dispose();
    if(node.material){
      const materials=Array.isArray(node.material)?node.material:[node.material];
      materials.forEach(material=>material.dispose());
    }
  });
}

function createGlowTexture(){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const context=canvas.getContext('2d');
  const gradient=context.createRadialGradient(64,64,0,64,64,64);
  gradient.addColorStop(0,'rgba(255,255,245,1)');
  gradient.addColorStop(.14,'rgba(255,229,173,.96)');
  gradient.addColorStop(.34,'rgba(255,145,67,.7)');
  gradient.addColorStop(.62,'rgba(255,82,32,.2)');
  gradient.addColorStop(1,'rgba(255,52,20,0)');
  context.fillStyle=gradient;
  context.fillRect(0,0,128,128);
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.generateMipmaps=true;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  return texture;
}

class FrogWizardGame {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#83d1ed');
    this.scene.fog = new THREE.Fog('#b9e2e8',420,980);
    this.camera = new THREE.PerspectiveCamera(SIEGE_CAMERA_FOV,1,.08,840);
    this.baseCameraFov = this.camera.fov;
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.cameraLook = new THREE.Vector3(0,0,-2);
    this.firstPersonMode = true;
    this.aimRaycaster = new THREE.Raycaster();
    // Start pitched down from the mountain ridge toward the valley formations.
    this.cameraYaw = SIEGE_CAMERA_YAW;
    this.cameraPitch = SIEGE_CAMERA_PITCH;
    this.cameraDistance = Math.hypot(6.05,10.25);
    this.cameraPointer = null;
    this.cameraLastPointer = null;
    this.cameraSensitivity = .0042;
    this.cameraPitchLimits = { min: 0, max: THREE.MathUtils.degToRad(66) };
    this.camera.lookAt(this.cameraLook);
    this.renderer = new THREE.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance'});
    // Keep the battlefield fill-rate bounded on high-DPI displays. The map
    // remains crisp while the crowd and castle stay in view.
    this.renderScale = .8;
    this.frameTimeEmaMs = 16.7;
    this.frameBudgetSamples = 0;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1) * this.renderScale);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = .92;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.glowTexture=createGlowTexture();
    this.spellVFX = new SpellVFX(THREE, this.scene);
    this.gestureCanvas = document.getElementById('glyph-canvas');
    this.gestureContext = this.gestureCanvas?.getContext('2d') || null;
    this.fireballCinematic = createFireballCinematicState();
    this.fireballCinematicOverlay = createFireballCinematicOverlay(canvas.parentElement);

    this.clock = new THREE.Timer();
    this.clock.connect(document);
    this.keys = new Set();
    this.props = [];
    this.obstacles = [];
    this.castleParts = [];
    this.castleDestroyedParts = 0;
    this.effects = [];
    this.debris = [];
    this.gesturePointer = null;
    this.gesturePoints = [];
    this.glyphStrokeDirty = false;
    this.gestureCanvasRatio = 1;
    this.glyphClearTimer = null;
    this.fireballGlyph = document.getElementById('fireball-glyph');
    this.fireballScreenDim = document.getElementById('fireball-screen-dim');
    this.fireballGlyphTimer = null;
    this.staffChargeProgress = 0;
    this.staffChargeBurst = 0;
    this.staffChargeTime = 0;
    this.aimPreviewDirty = false;
    this.aimPreviewLastUpdate = 0;
    this.aimPreviewLine = null;
    this.aimPreviewMarker = null;
    this.cameraPointer = null;
    this.cameraLastPointer = null;
    this.movePointer = null;
    this.moveOrigin = null;
    this.touchMove = new THREE.Vector2();
    this.playerMove = new THREE.Vector2();
    this.propsDestroyed = 0;
    this.castCount = 0;
    this.lastSpell = 'No fireball cast yet';
    this.worldTime = 0;
    this.timeScale = 1;
    this.restore = null;
    this.siegePlayerStart = { ...SIEGE_PLAYER_START };
    this.siegeMapOffset = { x: 0, z: 0 };
    this.hillsWorldSurface = null;
    this.hillsWorldModelState = 'loading';
    this.loadingAssets = { world: 'loading', soldiers: 'loading', staff: 'loading', book: 'loading' };
    this.loadingAssetErrors = Object.create(null);
    this.loadingGateBusy = false;
    this.loadingWarmupFailed = false;
    this.gameStarted = false;
    this.siegeSoldierSource = null;
    this.siegeSoldierModelApplied = false;
    this.buildLighting();
    this.buildArena();
    this.loadHillsWorldModel();
    this.loadSiegeSoldierModel();
    this.castle = buildDestructibleCastle(this);
    this.buildPlayer();
    this.buildFirstPersonGear();
    this.buildFireballAimPreview();
    this.player.position.y=this.getGroundHeightAt(this.player.position.x,this.player.position.z)+.09;
    this.worldHudElapsed=0;
    this.bindInput();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.resize();
    this.updateHud();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  buildLighting() { buildArtLighting(this); }

  buildArena() { buildSiegeArena(this); }

  setRequiredAssetState(asset, state, error = null) {
    if (!Object.hasOwn(this.loadingAssets, asset)) {
      throw new RangeError('Unknown required game asset: ' + asset);
    }
    this.loadingAssets[asset] = state;
    if (error) this.loadingAssetErrors[asset] = error;
    else delete this.loadingAssetErrors[asset];

    const summary = summarizeRequiredAssets(this.loadingAssets);
    const screen = document.getElementById('loading-screen');
    const title = document.getElementById('loading-title');
    const caption = document.getElementById('loading-caption');
    const retry = document.getElementById('loading-retry');
    const failed = summary.failed;

    this.setLoadingProgress(summary.complete ? 92 : summary.progress);
    if (failed.length) {
      screen?.classList.add('error');
      if (title) title.textContent = 'A required game asset is missing';
      if (caption) caption.textContent = 'Could not load: ' + failed.join(', ') + ' · retry before entering the battlefield';
      if (retry) retry.hidden = false;
      return;
    }

    screen?.classList.remove('error');
    if (retry) retry.hidden = true;
    if (title) title.textContent = summary.complete ? 'Preparing the battlefield' : 'Loading the battlefield';
    if (caption) caption.textContent = summary.ready + ' / ' + summary.total + ' required assets loaded · models, textures and animations';

    if (summary.complete) this.prepareGameStart();
  }

  async prepareGameStart() {
    if (this.gameStarted || this.loadingGateBusy || !areRequiredAssetsReady(this.loadingAssets)) return;
    this.loadingGateBusy = true;
    this.loadingWarmupFailed = false;

    const title = document.getElementById('loading-title');
    const caption = document.getElementById('loading-caption');
    const retry = document.getElementById('loading-retry');
    try {
      if (title) title.textContent = 'Preparing graphics and animation';
      if (caption) caption.textContent = 'Uploading models and textures · compiling battlefield shaders';
      if (retry) retry.hidden = true;
      this.setLoadingProgress(94);

      // Position the POV camera before shader compilation, so Three.js warms
      // the actual visible view rather than the constructor's temporary origin.
      animateWorld(this, 0);
      this.scene.updateMatrixWorld(true);
      this.camera.updateMatrixWorld(true);
      await document.fonts?.ready;

      if (typeof this.renderer.compileAsync === 'function') {
        await this.renderer.compileAsync(this.scene, this.camera);
      } else {
        this.renderer.compile(this.scene, this.camera);
      }

      // The first real render uploads every visible GLTF texture, buffer and
      // material to the GPU while the loading cover is still on screen.
      this.renderer.render(this.scene, this.camera);
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      this.renderer.render(this.scene, this.camera);
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      this.renderer.render(this.scene, this.camera);

      this.clock.reset();
      this.clock.update();
      this.worldTime = 0;
      this.keys.clear();
      this.touchMove.set(0, 0);
      this.gameStarted = true;
      this.loadingCompletionPending = true;
      this.setLoadingProgress(100);
      this.status('All game assets loaded · battlefield ready');
      this.updateHud();
    } catch (error) {
      this.loadingWarmupFailed = true;
      if (title) title.textContent = 'The battlefield could not be prepared';
      if (caption) caption.textContent = 'Graphics initialization failed · retry the asset and GPU preparation';
      if (retry) retry.hidden = false;
      document.getElementById('loading-screen')?.classList.add('error');
      console.error('The game could not finish its GPU warm-up.', error);
    } finally {
      this.loadingGateBusy = false;
    }
  }

  retryFailedAssets() {
    const failed = Object.entries(this.loadingAssets)
      .filter(([, state]) => state === 'failed')
      .map(([asset]) => asset);
    document.getElementById('loading-screen')?.classList.remove('error');
    const retry = document.getElementById('loading-retry');
    if (retry) retry.hidden = true;

    if (failed.includes('world')) this.loadHillsWorldModel();
    if (failed.includes('soldiers')) this.loadSiegeSoldierModel();
    if (failed.includes('staff') || failed.includes('book')) this.loadFirstPersonGearAssets();
    if (this.loadingWarmupFailed && !failed.length) this.prepareGameStart();
  }

  getGroundHeightAt(x, z) {
    // Exact GLB raycasts are used once by the placement solver. Per-frame
    // movement, ragdolls, Fireball impacts and debris use the sampled surface;
    // raycasting all 8,192 terrain triangles every frame was a major CPU cost.
    return this.hillsWorldSurface?.getHeightAt(x, z) ?? HILLS_WORLD_TARGET.baseY;
  }

  shiftSiegeScenario(offset) {
    const dx = Number.isFinite(offset?.x) ? offset.x : 0;
    const dz = Number.isFinite(offset?.z) ? offset.z : 0;
    if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) return;

    this.player.position.x += dx;
    this.player.position.z += dz;

    for (const unit of this.siege?.units || []) {
      unit.group.position.x += dx;
      unit.group.position.z += dz;
      unit.initialX += dx;
      unit.initialZ += dz;
    }

    for (const prop of this.props) {
      if (prop.group) {
        prop.group.position.x += dx;
        prop.group.position.z += dz;
      }
      if (prop.physicsBounds) {
        prop.physicsBounds.minX += dx;
        prop.physicsBounds.maxX += dx;
        prop.physicsBounds.minZ += dz;
        prop.physicsBounds.maxZ += dz;
      }
    }

    for (const obstacle of this.obstacles) {
      if (!obstacle.fixed) continue;
      if (obstacle.parentPart?.group) {
        const group = obstacle.parentPart.group;
        const yaw = group.rotation.y || 0;
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        obstacle.x = group.position.x + cos * (obstacle.localX || 0) + sin * (obstacle.localZ || 0);
        obstacle.z = group.position.z - sin * (obstacle.localX || 0) + cos * (obstacle.localZ || 0);
      } else {
        obstacle.x += dx;
        obstacle.z += dz;
      }
    }

    if (this.castle?.center) {
      this.castle.center.x += dx;
      this.castle.center.z += dz;
    }
    if (this.siege) {
      this.siege.assaultTargetZ += dz;
      this.siege.retreatTargetZ += dz;
    }

    this.siegeMapOffset = { x: dx, z: dz };
    this.siegePlayerStart = {
      x: SIEGE_PLAYER_START.x + dx,
      z: SIEGE_PLAYER_START.z + dz
    };
  }

  applyHillsWorldSurface(surface) {
    if (!surface?.getHeightAt || !Array.isArray(surface.meshes)) {
      throw new TypeError('The Hills GLB must provide a sampled ground surface.');
    }

    const placement = findBestSiegePlacement(surface);
    this.shiftSiegeScenario(placement.offset);
    this.hillsWorldSurface = surface;
    this.hillsTerrainMeshes = surface.meshes;

    // The highest point is not necessarily a useful overlook. Pick a nearby
    // natural position whose actual GLB terrain leaves the valley unobstructed.
    const playerTarget = findBestHillsWizardVantage(surface, placement);
    const cameraPlacement = findHillsBattleCamera({ ...placement, player: playerTarget });
    this.siegePlayerStart = { x: playerTarget.x, z: playerTarget.z };
    this.siegeOverlook = {
      name: 'TheHillsNaturalOverlook',
      x: playerTarget.x,
      y: playerTarget.y,
      z: playerTarget.z
    };
    // Aim at the midpoint of both formations, with a pitch calculated from
    // their real average elevation. This keeps the complete battlefield in frame.
    this.cameraYaw = cameraPlacement.yaw;
    this.cameraPitch = cameraPlacement.cameraPitch;
    this.battlefieldCameraTarget = cameraPlacement.target;
    this.battlefieldCameraMetrics = cameraPlacement;

    this.player.position.x = this.siegePlayerStart.x;
    this.player.position.z = this.siegePlayerStart.z;
    this.player.position.y = playerTarget.y + .09;

    for (const unit of this.siege?.units || []) {
      const height = surface.getHeightAt(unit.group.position.x, unit.group.position.z);
      unit.group.position.y = height;
      unit.initialY = height;
    }

    for (const prop of this.props) {
      if (!prop.group) continue;
      const height = surface.getHeightAt(prop.group.position.x, prop.group.position.z);
      prop.group.position.y = height;

      const yaw = prop.group.rotation.y || 0;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      for (const entry of prop.collisionEntries || []) {
        entry.x = prop.group.position.x + cos * (entry.localX || 0) + sin * (entry.localZ || 0);
        entry.z = prop.group.position.z - sin * (entry.localX || 0) + cos * (entry.localZ || 0);
        entry.projectileCenterY = height + (entry.localY || 0);
      }
    }

    if (this.castle?.foundation) {
      const center = this.castle.center || {
        x: this.castle.foundation.position.x,
        z: this.castle.foundation.position.z
      };
      const height = surface.getHeightAt(center.x, center.z);
      this.castle.foundation.position.y = height;
      if (this.castle.center) this.castle.center.y = height;
    }

    syncSiegeCrowdUnits(this.siege?.units || []);
    this.scene.updateMatrixWorld(true);
    this.hillsWorldPlacement = {
      offset: { ...placement.offset },
      player: { ...this.siegePlayerStart, y: this.player.position.y },
      elevationAboveBattlefield: playerTarget.elevationAboveBattlefield,
      averageFormationSlope: playerTarget.averageSlope,
      cameraLineOfSightClearance: playerTarget.lineOfSightClearance,
      previousStartDistance: playerTarget.distanceFromPreviousStart,
      score: placement.score,
      coverage: surface.coverage,
      sampledTriangles: surface.triangleCount
    };
    this.hillsWorldModelState = 'ready';
    this.status('The Hills map loaded · armies and wizard grounded on the imported terrain');
    this.updateHud();
    this.setRequiredAssetState('world', 'ready');
    this.applySiegeSoldierModel();
  }

  addPillar(x,z) {
    const group=new THREE.Group();group.position.set(x,0,z);this.scene.add(group);
    this.obstacles.push({x,z,radius:.74,fixed:true});
    const mat=new THREE.MeshStandardMaterial({color:'#565462',roughness:.94});
    const base=new THREE.Mesh(new THREE.BoxGeometry(1.05,.25,1.05),mat);base.position.y=.13;group.add(base);
    const body=new THREE.Mesh(new THREE.BoxGeometry(.78,1.9,.78),mat);body.position.y=1.2;body.castShadow=true;group.add(body);
    const cap=new THREE.Mesh(new THREE.BoxGeometry(.98,.22,.98),new THREE.MeshStandardMaterial({color:'#756879'}));cap.position.y=2.25;group.add(cap);
  }

  addShadow(parent,w,d,opacity=.25) {
    const s=new THREE.Mesh(new THREE.CircleGeometry(.5,28),new THREE.MeshBasicMaterial({color:'#08060c',transparent:true,opacity,depthWrite:false}));
    s.rotation.x=-Math.PI/2;s.position.set(.06,.018,.08);s.scale.set(w,d,1);parent.add(s);return s;
  }

  addProp(type,x,z,width,height,hp) {
    const group=new THREE.Group();group.position.set(x,0,z);this.scene.add(group);this.addShadow(group,width*.8,width*.52,.48);
    const palette={crate:'#bb8654',barrel:'#69a79b',vase:'#df8e83',stone:'#879eae'};
    const mat=new THREE.MeshStandardMaterial({color:palette[type],roughness:type==='vase'?.42:.86,metalness:type==='vase'?.08:0,flatShading:true});
    let body;
    if(type==='barrel') {
      body=new THREE.Mesh(new THREE.CylinderGeometry(width*.44,width*.48,height,12),mat);
      for(const y of [.18,height-.18]){const hoop=new THREE.Mesh(new THREE.TorusGeometry(width*.45,.045,6,24),new THREE.MeshStandardMaterial({color:'#b18a57',metalness:.72,roughness:.4}));hoop.rotation.x=Math.PI/2;hoop.position.y=y;group.add(hoop);}
    } else if(type==='vase') body=new THREE.Mesh(new THREE.CylinderGeometry(width*.18,width*.46,height,12),mat);
    else body=new THREE.Mesh(new THREE.BoxGeometry(width,height,type==='stone'?width:width*.9),mat);
    body.position.y=height/2;body.castShadow=true;body.receiveShadow=true;group.add(body);
    if(type==='crate'){
      const plank=new THREE.Mesh(new THREE.BoxGeometry(width*1.02,height*.13,.11),new THREE.MeshStandardMaterial({color:'#bf9162'}));plank.position.y=height*.5;group.add(plank);
      const brace=new THREE.Mesh(new THREE.BoxGeometry(width*.82,height*.11,.12),new THREE.MeshStandardMaterial({color:'#c49b70'}));brace.position.y=height*.38;brace.rotation.z=Math.PI/4;group.add(brace);
    }
    const edge=new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry),new THREE.LineBasicMaterial({color:'#1e1820',transparent:true,opacity:.35}));edge.position.copy(body.position);group.add(edge);
    const propState={group,body,mat,type,baseColor:palette[type],height,hp,radius:Math.max(.38,width*.58),velocity:new THREE.Vector2(),spin:rand(-.2,.2),burning:null,burnVisuals:[],destroyed:false};
    this.props.push(propState);this.obstacles.push(propState);
  }

  loadHillsWorldModel() {
    this.hillsWorldModelState = 'loading';
    this.setRequiredAssetState('world', 'loading');
    const loadingScreen = document.getElementById('loading-screen');
    const loadingTitle = document.getElementById('loading-title');
    const loadingCaption = document.getElementById('loading-caption');
    const retryButton = document.getElementById('loading-retry');
    loadingScreen?.classList.remove('loaded', 'error');
    if (loadingTitle) loadingTitle.textContent = 'Loading The Hills world map';
    if (loadingCaption) loadingCaption.textContent = 'Preparing the imported landscape and battlefield surface';
    if (retryButton) retryButton.hidden = true;
    this.setLoadingProgress(null);

    new GLTFLoader().load(
      HILLS_WORLD_MODEL_URL,
      gltf => {
        try {
          const source = gltf.scene || gltf.scenes?.[0];
          if (!source) throw new Error('The Hills GLB has no usable scene.');

          const mounted = mountHillsWorldAsset(this.scene, source);
          this.hillsWorldAsset = mounted.root;
          this.hillsWorldAssetMetrics = mounted.metrics;
          const surface = buildHillsWorldSurface(mounted.root, HILLS_WORLD_TARGET);
          this.applyHillsWorldSurface(surface);
        } catch (error) {
          if (this.hillsWorldAsset) {
            this.scene.remove(this.hillsWorldAsset);
            disposeObjectTree(this.hillsWorldAsset);
            this.hillsWorldAsset = null;
          }
          this.hillsWorldSurface = null;
          this.hillsWorldModelState = 'failed';
          this.setRequiredAssetState('world', 'failed', error);
          console.error('The supplied Hills world map could not be prepared.', error);
        }
      },
      event => {
        if (!event.lengthComputable || event.total <= 0) return;
        const percent = Math.min(99, Math.round(event.loaded / event.total * 100));
        if (loadingCaption) loadingCaption.textContent = 'Downloading The Hills landscape · ' + percent + '%';
      },
      error => {
        this.hillsWorldModelState = 'failed';
        this.setRequiredAssetState('world', 'failed', error);
        console.error('The supplied Hills world map could not be loaded.', error);
      }
    );
  }

  loadSiegeSoldierModel() {
    if (!this.siege?.attackers?.length || !this.siege?.defenders?.length) return;
    this.siegeSoldierModelState = 'loading';
    this.siegeSoldierModelApplied = false;
    this.siegeSoldierSource = null;
    this.setRequiredAssetState('soldiers', 'loading');

    new GLTFLoader().load(
      SIEGE_SOLDIER_MODEL_URL,
      gltf => {
        const source = gltf.scene || gltf.scenes?.[0];
        if (!source) {
          const error = new Error('The soldier GLB has no usable scene.');
          this.siegeSoldierModelState = 'failed';
          this.setRequiredAssetState('soldiers', 'failed', error);
          return;
        }
        this.siegeSoldierSource = source;
        this.siegeSoldierModelState = 'downloaded';
        this.applySiegeSoldierModel();
      },
      undefined,
      error => {
        this.siegeSoldierModelState = 'failed';
        this.setRequiredAssetState('soldiers', 'failed', error);
        console.error('The required siege soldier model could not be loaded.', error);
      }
    );
  }

  applySiegeSoldierModel() {
    if (this.siegeSoldierModelApplied || !this.hillsWorldSurface || !this.siegeSoldierSource) return false;
    try {
      const crowd = replaceSiegeTroopsWithSoldierModel(
        THREE,
        this.siegeSoldierSource,
        this.siege.attackers,
        this.siege.defenders,
        this.siege.fallbackCrowd,
        { x: this.player.position.x, z: this.player.position.z }
      );
      this.siegeSoldierModelCount = crowd.total;
      this.siegeSoldierDetailedCount = crowd.detailed;
      this.siegeSoldierInstancedCount = crowd.instanced;
      this.siege.fallbackCrowd = null;
      this.siegeSoldierModelApplied = true;
      this.siegeSoldierModelState = 'ready';
      this.setRequiredAssetState('soldiers', 'ready');
      return true;
    } catch (error) {
      this.siegeSoldierModelState = 'failed';
      this.setRequiredAssetState('soldiers', 'failed', error);
      console.error('The siege soldier model could not be applied.', error);
      return false;
    }
  }

  buildPlayer() {
    this.player = new THREE.Group();
    this.player.name = 'MainCharacterPlayer';
    this.player.position.set(SIEGE_PLAYER_START.x, 0, SIEGE_PLAYER_START.z);
    this.scene.add(this.player);
    // The protagonist remains the gameplay/collision anchor but is not rendered in POV.
    this.player.visible = false;
    this.addShadow(this.player, .9, .42, .25);
    this.playerCollisionRadius = .62;
    this.characterRoot = new THREE.Group();
    this.characterRoot.name = 'NewWizardLoadingPlaceholder';
    this.player.add(this.characterRoot);

    this.frogMixer = null;
    this.frogActions = Object.create(null);
    this.frogCurrentAction = null;
    this.frogCurrentName = '';
    this.frogActionLock = 0;
    this.frogRoot = null;
    this.frogModel = null;
    this.modelLoadState = 'loading';
    this.modelLoadInFlight = false;
    this.loadingCompletionPending = false;

    if (this.firstPersonMode) {
      // The third-person rig is deliberately not loaded in POV; this avoids
      // downloading and animating a character that is never rendered.
      this.modelLoadState = 'not-required';
      this.loadingCompletionPending = false;
    } else {
      this.loadMainCharacterModel();
    }
  }

  buildFirstPersonGear() {
    const rig = new THREE.Group();
    rig.name = 'FirstPersonWandAndSpellbook';
    this.camera.add(rig);
    this.firstPersonRig = rig;

    // Keep the new models secondary to the battlefield, matching the old HUD
    // framing while leaving their source geometry and textures untouched.
    rig.scale.setScalar(0.62);
    this.firstPersonGearScale = rig.scale.x;

    const staff = new THREE.Group();
    staff.name = 'FirstPersonGoldenDaimStaff';
    staff.position.set(.78, -1.96, -1.5);
    staff.rotation.z = .19;
    staff.rotation.x = -.035;
    rig.add(staff);
    this.staff = staff;
    this.staffBasePose = {
      x: staff.position.x, y: staff.position.y, z: staff.position.z,
      rotationX: staff.rotation.x, rotationY: staff.rotation.y, rotationZ: staff.rotation.z
    };

    // The staff model is loaded asynchronously; use the calibrated launch
    // point immediately so a cast made during download still has an origin.
    staff.updateMatrix();
    this.staffTipLocal = new THREE.Vector3(0, 1.8, 0)
      .applyMatrix4(staff.matrix)
      .multiplyScalar(rig.scale.x);
    this.staffCharge = null;
    this.staffTipAnchor = null;

    const book = new THREE.Group();
    book.name = 'FirstPersonPaladinsSpellbook';
    book.position.set(-.52, -.53, -1.28);
    book.rotation.set(-.28, .04, .1);
    rig.add(book);
    this.book = book;

    this.firstPersonGearState = { staff: 'loading', book: 'loading' };
    this.firstPersonGearMetrics = {};
    this.loadFirstPersonGearAssets();
  }

  loadFirstPersonGearAssets() {
    const loader = new GLTFLoader();

    const loadAsset = (url, mount, options, assetKey, onReady) => {
      if (this.firstPersonGearState[assetKey] === 'ready') return;
      this.firstPersonGearState[assetKey] = 'loading';
      this.setRequiredAssetState(assetKey, 'loading');
      loader.load(
        url,
        gltf => {
          try {
            const source = gltf.scene || gltf.scenes?.[0];
            if (!source) throw new Error(assetKey + ' GLB has no usable scene.');
            const fitted = fitFirstPersonGearModel(source, options);
            mount.add(fitted.root);
            this.firstPersonGearMetrics[assetKey] = fitted.metrics;
            onReady?.(fitted);
            this.firstPersonGearState[assetKey] = 'ready';
            this.setRequiredAssetState(assetKey, 'ready');
          } catch (error) {
            this.firstPersonGearState[assetKey] = 'failed';
            this.setRequiredAssetState(assetKey, 'failed', error);
            console.error('The required ' + assetKey + ' asset could not be prepared.', error);
          }
        },
        undefined,
        error => {
          this.firstPersonGearState[assetKey] = 'failed';
          this.setRequiredAssetState(assetKey, 'failed', error);
          console.error('The required ' + assetKey + ' asset could not be loaded.', error);
        }
      );
    };

    loadAsset(
      STAFF_MODEL_URL,
      this.staff,
      { axis: 'y', targetSize: 1.8, pivot: 'bottom', name: 'GoldenDaimStaffModel' },
      'staff',
      fitted => {
        this.staffModelRoot = fitted.root;
        this.staffTipAnchor = new THREE.Group();
        this.staffTipAnchor.name = 'GoldenDaimStaffTipAnchor';
        this.staffTipAnchor.position.set(0, 1.8, 0);
        this.staff.add(this.staffTipAnchor);
        this.createFirstPersonStaffChargeFx();
        this.updateFirstPersonStaffTip();
      }
    );

    loadAsset(
      SPELLBOOK_MODEL_URL,
      this.book,
      { axis: 'x', targetSize: .9, pivot: 'center', name: 'PaladinsBigBookOfSpellsModel' },
      'book',
      fitted => { this.bookModelRoot = fitted.root; }
    );
  }

  createFirstPersonStaffChargeFx() {
    if (!this.staffTipAnchor || this.staffCharge) return;
    const chargeGroup = new THREE.Group();
    chargeGroup.name = 'FireballStaffChargingFlame';
    chargeGroup.visible = false;
    this.staffTipAnchor.add(chargeGroup);

    const chargeHalo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTexture, color: '#ff6727', transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
    }));
    chargeHalo.name = 'FireballChargeHalo';
    chargeHalo.scale.set(.46, .52, 1);
    chargeGroup.add(chargeHalo);

    const outerFlame = new THREE.Mesh(
      new THREE.ConeGeometry(.12, .39, 9, 2),
      new THREE.MeshBasicMaterial({
        color: '#ff5620', transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
        toneMapped: false, side: THREE.DoubleSide
      })
    );
    outerFlame.name = 'FireballChargeOuterFlame';
    outerFlame.position.y = .19;
    chargeGroup.add(outerFlame);

    const innerFlame = new THREE.Mesh(
      new THREE.ConeGeometry(.066, .27, 8, 2),
      new THREE.MeshBasicMaterial({
        color: '#fff0b0', transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
        toneMapped: false, side: THREE.DoubleSide
      })
    );
    innerFlame.name = 'FireballChargeInnerFlame';
    innerFlame.position.y = .15;
    chargeGroup.add(innerFlame);

    const chargeRing = new THREE.Mesh(
      new THREE.TorusGeometry(.205, .009, 5, 28),
      new THREE.MeshBasicMaterial({
        color: '#ffb34e', transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
      })
    );
    chargeRing.name = 'FireballChargeOrbit';
    chargeGroup.add(chargeRing);

    const embers = [];
    for (let index = 0; index < 4; index++) {
      const ember = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: index % 2 ? '#fff0b0' : '#ff873b',
        transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
      }));
      ember.name = 'FireballChargeEmber';
      chargeGroup.add(ember);
      embers.push(ember);
    }

    const chargeLight = new THREE.PointLight('#ff702b', 0, 2.8, 2);
    chargeLight.name = 'FireballStaffChargeLight';
    chargeLight.position.set(0, .12, .12);
    chargeGroup.add(chargeLight);

    this.staffCharge = {
      group: chargeGroup, halo: chargeHalo, outerFlame, innerFlame,
      ring: chargeRing, embers, light: chargeLight
    };
  }

  updateFirstPersonStaffTip() {
    if (!this.staffTipAnchor || !this.camera) return;
    this.camera.updateWorldMatrix(true, true);
    const worldTip = this.staffTipAnchor.getWorldPosition(new THREE.Vector3());
    this.staffTipLocal.copy(this.camera.worldToLocal(worldTip));
  }

  updateFirstPersonSpellCharge(realDelta) {
    if (!this.staff || !this.staffBasePose) return;
    const dt = clamp(Number.isFinite(realDelta) ? realDelta : 0, 0, .1);
    const drawing = this.gesturePointer !== null;
    const target = drawing ? Math.max(.07, fireballGlyphChargeProgress(this.gesturePoints)) : 0;
    const smoothing = 1 - Math.exp(-dt * 12);
    this.staffChargeProgress += (target - this.staffChargeProgress) * smoothing;
    this.staffChargeBurst = Math.max(0, this.staffChargeBurst - dt * 2.65);
    const power = clamp(Math.max(this.staffChargeProgress, this.staffChargeBurst), 0, 1);
    const active = power > .015;
    const sway = drawing ? 1 : (power > .025 ? .42 : 0);
    const time = this.staffChargeTime += dt;
    const amplitude = (.006 + power * .015) * sway;
    const base = this.staffBasePose;

    // Subtle hand-held movement never changes the actual model's calibrated
    // orientation or the position of the spell launch point on its tip.
    this.staff.rotation.x = base.rotationX + Math.sin(time * 1.75) * amplitude * .72;
    this.staff.rotation.y = base.rotationY + Math.cos(time * 1.42) * amplitude * .88;
    this.staff.rotation.z = base.rotationZ + Math.sin(time * 1.58 + .55) * amplitude;
    this.staff.position.x = base.x + Math.sin(time * 1.12) * amplitude * .13;
    this.staff.position.y = base.y + Math.cos(time * 1.34) * amplitude * .12;

    if (drawing || active) this.updateFirstPersonStaffTip();

    const fx = this.staffCharge;
    if (!fx) return;
    fx.group.visible = active;
    if (!active) return;

    const pulse = .9 + Math.sin(time * (7.5 + power * 5)) * .1;
    fx.group.scale.setScalar(.72 + power * .88);
    fx.halo.material.opacity = .12 + power * .72;
    fx.halo.scale.set(.3 + power * .32, .36 + power * .42, 1);
    fx.outerFlame.material.opacity = .12 + power * .8;
    fx.outerFlame.scale.set(1, .58 + power * .88, 1);
    fx.outerFlame.rotation.y = time * 1.8;
    fx.innerFlame.material.opacity = .08 + power * .92;
    fx.innerFlame.scale.set(1, .62 + power * .68, 1);
    fx.innerFlame.rotation.y = -time * 2.35;
    fx.ring.material.opacity = .12 + power * .68;
    fx.ring.rotation.z = time * (1.1 + power * 3.1);
    fx.light.intensity = power * 3.4 * pulse;

    for (let index = 0; index < fx.embers.length; index++) {
      const ember = fx.embers[index];
      const phase = time * (1.7 + index * .12) + index * Math.PI * .5;
      const radius = .1 + power * .11;
      const rise = (time * (.48 + power * .22) + index * .247) % 1;
      const size = .024 + power * .026;
      ember.position.set(Math.cos(phase) * radius, .05 + rise * (.2 + power * .15), Math.sin(phase) * radius);
      ember.scale.set(size, size * 1.45, 1);
      ember.material.opacity = power * (.38 + .42 * (Math.sin(phase * 2) * .5 + .5));
    }
  }

  activateFireballGlyph() {
    if (!this.fireballGlyph) return;
    if (this.fireballGlyphTimer !== null) {
      window.clearTimeout(this.fireballGlyphTimer);
      this.fireballGlyphTimer = null;
    }
    this.fireballGlyph.classList.remove('is-burning');
    this.fireballScreenDim?.classList.remove('is-active');
    // Restart the seal and its subtle screen dim for every successful cast.
    void this.fireballGlyph.offsetWidth;
    this.fireballGlyph.classList.add('is-burning');
    this.fireballScreenDim?.classList.add('is-active');
    this.fireballGlyphTimer = window.setTimeout(() => {
      this.fireballGlyph?.classList.remove('is-burning');
      this.fireballScreenDim?.classList.remove('is-active');
      this.fireballGlyphTimer = null;
    }, 1150);
  }

  loadMainCharacterModel() {
    // The loading overlay remains visible until the real rigged GLB has been
    // parsed, attached, animated and rendered at least once.
    if (this.modelLoadInFlight || this.frogModel) return;
    this.modelLoadInFlight = true;
    this.loadingCompletionPending = false;
    this.modelLoadState = 'loading';

    const loadingScreen = document.getElementById('loading-screen');
    const loadingTitle = document.getElementById('loading-title');
    const loadingCaption = document.getElementById('loading-caption');
    const retryButton = document.getElementById('loading-retry');
    loadingScreen?.classList.remove('loaded', 'error');
    if (loadingTitle) loadingTitle.textContent = 'Summoning the new wizard';
    if (loadingCaption) loadingCaption.textContent = 'Downloading new character and textures';
    if (retryButton) retryButton.hidden = true;
    this.setLoadingProgress(null);

    const fail = error => {
      this.modelLoadInFlight = false;
      this.loadingCompletionPending = false;
      this.modelLoadState = 'failed';
      loadingScreen?.classList.add('error');
      console.error('The new wizard GLB could not be loaded or prepared.', error);
      if (loadingTitle) loadingTitle.textContent = 'The wizard has not arrived';
      if (loadingCaption) loadingCaption.textContent = 'Character download failed · check your connection and retry';
      if (retryButton) retryButton.hidden = false;
      this.status('Wizard model unavailable · retry the character download');
    };

    const loader = new GLTFLoader();
    loader.load(MAIN_CHARACTER_MODEL_URL, gltf => {
      let model = null;
      try {
        const source = gltf.scene || gltf.scenes?.[0];
        if (!source) throw new Error('The wizard GLB has no usable scene.');

        // SkeletonUtils.clone keeps the SkinnedMesh bound to its cloned bone hierarchy.
        model = cloneSkinnedModel(source);
        model.name = 'Wizard_LOD1_Runtime';

        const skinnedMeshes = [];
        model.traverse(node => {
          if (node.isSkinnedMesh && node.skeleton?.bones?.length) skinnedMeshes.push(node);
        });
        if (!skinnedMeshes.length) {
          throw new Error('The wizard loaded without a valid skinned mesh or skeleton.');
        }

        const clips = gltf.animations || [];
        const clipNames = new Set(clips.map(clip => clip.name.toLowerCase()));
        const requiredClips = ['idle', 'walk', 'run', 'cast', 'hit'];
        const missingClips = requiredClips.filter(name => !clipNames.has(name));
        if (missingClips.length) {
          throw new Error('The wizard is missing required animations: ' + missingClips.join(', '));
        }

        const originalBounds = new THREE.Box3().setFromObject(model);
        const originalSize = originalBounds.getSize(new THREE.Vector3());
        if (!Number.isFinite(originalSize.y) || originalSize.y <= 0) {
          throw new Error('The wizard model has invalid dimensions.');
        }

        const targetHeight = 2.3;
        model.scale.setScalar(targetHeight / originalSize.y);
        model.updateMatrixWorld(true);
        const groundedBounds = new THREE.Box3().setFromObject(model);
        model.position.y -= groundedBounds.min.y;
        model.traverse(node => {
          if (!node.isMesh) return;
          node.castShadow = true;
          node.receiveShadow = true;
          node.frustumCulled = true;
          if (node.geometry && !node.geometry.boundingSphere) node.geometry.computeBoundingSphere();
        });

        // The source texture is RGB, but its imported FBX material can carry
        // an erroneous glTF BLEND flag. Transparent sorting with depthWrite
        // disabled lets the spherical Head overdraw the Hat at some angles.
        // Restore opaque depth testing for the whole character before render.
        forceOpaqueCharacterMaterials(model);

        // Animated SkinnedMesh bounds can remain tied to the bind pose. Keep
        // the hat and other deforming character parts renderable at every
        // camera angle; rigid bone-parented props remain normally culled.
        disableSkinnedMeshFrustumCulling(model);

        const root = new THREE.Group();
        root.name = 'NewWizardCharacterRoot';
        root.add(model);
        const mixer = new THREE.AnimationMixer(model);
        const actions = Object.create(null);
        for (const clip of clips) actions[clip.name] = mixer.clipAction(clip);

        const idle = clips.find(clip => /^idle$/i.test(clip.name));
        if (!idle) throw new Error('The wizard Idle animation is missing.');
        const idleAction = actions[idle.name];
        idleAction.reset();
        idleAction.enabled = true;
        idleAction.paused = false;
        idleAction.clampWhenFinished = false;
        idleAction.setLoop(THREE.LoopRepeat, Infinity);
        idleAction.setEffectiveTimeScale(1);
        idleAction.setEffectiveWeight(1);
        idleAction.play();

        const playerShadow = this.player.children.find(child =>
          child.isMesh && child.geometry?.type === 'CircleGeometry'
        );
        if (playerShadow) playerShadow.scale.set(1.45, 1.25, 1);
        this.player.add(root);

        const previous = this.characterRoot;
        if (previous) {
          this.player.remove(previous);
          disposeObjectTree(previous);
        }
        this.characterRoot = root;
        this.frogRoot = root;
        this.frogModel = model;
        this.frogMixer = mixer;
        this.frogActions = actions;
        this.frogCurrentAction = idleAction;
        this.frogCurrentName = idle.name;
        this.frogActionLock = 0;

        this.modelLoadInFlight = false;
        this.modelLoadState = 'rendering';
        this.loadingCompletionPending = true;
        if (loadingTitle) loadingTitle.textContent = 'Wizard summoned';
        if (loadingCaption) loadingCaption.textContent = 'New character, textures and animations ready';
        this.setLoadingProgress(100);
        this.status('New wizard ready · animations loaded');
        this.updateHud();
      } catch (error) {
        if (model && model !== this.frogModel) disposeObjectTree(model);
        fail(error);
      }
    }, progress => {
      if (progress?.total > 0) {
        const percent = Math.min(99, Math.round(progress.loaded / progress.total * 100));
        this.setLoadingProgress(percent);
        if (loadingCaption) loadingCaption.textContent = 'Downloading wizard · ' + percent + '%';
      } else if (loadingCaption) {
        loadingCaption.textContent = 'Downloading character model and textures';
      }
    }, fail);
  }

  setLoadingProgress(percent) {
    const fill = document.querySelector('#loading-meter-fill');
    if (!fill) return;
    if (percent === null || !Number.isFinite(percent)) {
      fill.classList.remove('determinate');
      fill.style.width = '';
      fill.style.transform = '';
      return;
    }
    fill.classList.add('determinate');
    fill.style.width = Math.max(0, Math.min(100, percent)) + '%';
    fill.style.transform = 'none';
  }

  playFrogAnimation(name,{once=false,fade=.14}={}){
    if(!this.frogMixer)return false;
    const key=Object.keys(this.frogActions).find(value=>value.toLowerCase()===name.toLowerCase());
    if(!key)return false;
    const action=this.frogActions[key];
    if(this.frogCurrentAction===action&&!once)return true;
    const previous=this.frogCurrentAction;
    action.reset();
    action.enabled=true;
    action.paused=false;
    action.clampWhenFinished=once;
    action.setLoop(once?THREE.LoopOnce:THREE.LoopRepeat,once?1:Infinity);
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    action.play();
    if(previous&&previous!==action){
      if(fade>0)action.crossFadeFrom(previous,fade,false);
      else previous.stop();
    }else if(fade>0)action.fadeIn(fade);
    this.frogCurrentAction=action;
    this.frogCurrentName=key;
    this.frogActionLock=once?action.getClip().duration:0;
    return true;
  }

  bindInput() {
    window.addEventListener('keydown', e => {
      if (!this.gameStarted) return;
      const key = e.key.toLowerCase();
      if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(key)) e.preventDefault();
      if (key === 'escape' && this.gesturePointer !== null) {
        e.preventDefault();
        this.cancelGlyphDrawing('cancelled');
      }
      this.keys.add(key);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.touchMove.set(0,0);
      this.movePointer = null;
      this.moveOrigin = null;
      this.cameraPointer = null;
      this.cameraLastPointer = null;
      this.canvas.classList.remove('camera-orbiting');
      if (this.gesturePointer !== null) this.cancelGlyphDrawing('focus lost');
    });

    this.canvas.addEventListener('contextmenu', e => e.preventDefault());
    this.canvas.addEventListener('pointerdown', e => {
      if (!this.gameStarted) return;
      // User camera control takes priority over an automatic Fireball camera move.
      if (e.pointerType === 'mouse' && e.button === 2 && this.fireballCinematic?.active) {
        interruptFireballCinematic(this.fireballCinematic);
      }
      // Right mouse button remains reserved for camera orbit.
      if (e.pointerType === 'mouse' && e.button === 2) {
        this.cameraPointer = e.pointerId;
        this.cameraLastPointer = { x: e.clientX, y: e.clientY };
        this.canvas.classList.add('camera-orbiting');
        this.canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }
      // Desktop glyph drawing is deliberately bound to left-click only.
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      // Preserve touch movement on the left; draw the rune on the right.
      if (e.pointerType === 'touch' && x < rect.width * 0.32 && this.movePointer === null) {
        this.movePointer = e.pointerId;
        this.moveOrigin = { x: e.clientX, y: e.clientY };
        this.touchMove.set(0,0);
        this.canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }

      if (this.gesturePointer === null) {
        this.beginGlyphDrawing(e);
        this.canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
      }
    });

    this.canvas.addEventListener('pointermove', e => {
      if (e.pointerId === this.cameraPointer && this.cameraLastPointer) {
        const deltaX = e.clientX - this.cameraLastPointer.x;
        const deltaY = e.clientY - this.cameraLastPointer.y;
        this.cameraYaw -= deltaX * this.cameraSensitivity;
        this.cameraYaw = Math.atan2(Math.sin(this.cameraYaw), Math.cos(this.cameraYaw));
        this.cameraPitch = clamp(
          this.cameraPitch + deltaY * this.cameraSensitivity,
          this.cameraPitchLimits.min,
          this.cameraPitchLimits.max
        );
        this.cameraLastPointer = { x: e.clientX, y: e.clientY };
        e.preventDefault();
        return;
      }
      if (e.pointerId === this.movePointer && this.moveOrigin) {
        const rect = this.canvas.getBoundingClientRect();
        const radius = Math.max(50, Math.min(rect.width,rect.height) * 0.13);
        this.touchMove.set(
          clamp((e.clientX-this.moveOrigin.x)/radius,-1,1),
          clamp((e.clientY-this.moveOrigin.y)/radius,-1,1)
        );
        return;
      }
      if (e.pointerId === this.gesturePointer) {
        this.appendGlyphPointerSamples(e);
        e.preventDefault();
      }
    });

    const release = e => {
      if (e.pointerId === this.cameraPointer) {
        this.cameraPointer = null;
        this.cameraLastPointer = null;
        this.canvas.classList.remove('camera-orbiting');
      }
      if (e.pointerId === this.movePointer) {
        this.movePointer = null;
        this.moveOrigin = null;
        this.touchMove.set(0,0);
      }
      if (e.pointerId === this.gesturePointer) {
        if (e.type === 'pointerup') this.completeGlyphDrawing(e);
        else this.cancelGlyphDrawing(e.type);
      }
    };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
    this.canvas.addEventListener('lostpointercapture', release);
  }

  beginGlyphDrawing(event) {
    if (this.gesturePointer !== null || !event) return false;
    if (this.fireballCinematic?.active) interruptFireballCinematic(this.fireballCinematic);
    if (this.glyphClearTimer !== null) {
      window.clearTimeout(this.glyphClearTimer);
      this.glyphClearTimer = null;
    }
    this.gesturePointer = event.pointerId;
    this.gesturePoints = [];
    this.glyphStrokeDirty = false;
    this.aimPreviewDirty = false;
    this.hideFireballAimPreview();
    this.clearGlyphDrawing();
    this.appendGlyphPointerSamples(event, true);
    this.timeScale = 0.15;
    this.restore = null;
    this.canvas.classList.add('drawing-spell');
    this.status('Draw a closed circle · release to launch Fireball');
    return true;
  }

  appendGlyphPointerSamples(event, forceFinal = false) {
    if (!event || !this.gestureCanvas || !this.gestureContext) return 0;
    const rect = this.canvas.getBoundingClientRect();
    let samples = [];
    if (typeof event.getCoalescedEvents === 'function') {
      try { samples = event.getCoalescedEvents() || []; } catch { samples = []; }
    }
    if (!samples.length) samples = [event];
    const last = samples.at(-1);
    if (!last || Math.hypot(last.clientX - event.clientX, last.clientY - event.clientY) > 0.05) {
      samples.push(event);
    }
    let appended = 0;
    for (let index = 0; index < samples.length; index++) {
      const sample = samples[index];
      if (!Number.isFinite(sample.clientX) || !Number.isFinite(sample.clientY)) continue;
      const point = {
        x: clamp(sample.clientX - rect.left, 0, rect.width),
        y: clamp(sample.clientY - rect.top, 0, rect.height)
      };
      const previous = this.gesturePoints.at(-1);
      const minDistance = forceFinal && index === samples.length - 1 ? 0.12 : 0.55;
      if (previous && Math.hypot(point.x - previous.x, point.y - previous.y) < minDistance) continue;
      this.gesturePoints.push(point);
      appended++;
    }
    if (appended > 0) {
      this.glyphStrokeDirty = true;
      this.aimPreviewDirty = true;
    }
    return appended;
  }

  renderGlyphStroke() {
    if (!this.glyphStrokeDirty || !this.gestureContext || !this.gestureCanvas) return;
    const context = this.gestureContext;
    const points = this.gesturePoints;
    const ratio = this.gestureCanvasRatio || 1;
    context.clearRect(0, 0, this.gestureCanvas.width / ratio, this.gestureCanvas.height / ratio);
    this.glyphStrokeDirty = false;
    if (points.length < 2) return;

    // Draw once per display frame, not once per coalesced pointer sample.
    // The overlay is independent from the slowed 3D simulation.
    context.save();
    context.globalCompositeOperation = 'lighter';
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length - 1; index++) {
      const current = points[index];
      const next = points[index + 1];
      const midX = (current.x + next.x) * 0.5;
      const midY = (current.y + next.y) * 0.5;
      context.quadraticCurveTo(current.x, current.y, midX, midY);
    }
    const last = points.at(-1);
    context.lineTo(last.x, last.y);

    context.strokeStyle = 'rgba(255, 112, 48, 0.26)';
    context.lineWidth = 10;
    context.shadowColor = 'rgba(255, 91, 28, 0.82)';
    context.shadowBlur = 8;
    context.stroke();

    context.shadowBlur = 3;
    context.strokeStyle = 'rgba(255, 245, 220, 0.98)';
    context.lineWidth = 2.35;
    context.stroke();
    context.restore();
  }

  clearGlyphDrawing() {
    if (!this.gestureContext || !this.gestureCanvas) return;
    const ratio = this.gestureCanvasRatio || 1;
    this.gestureContext.clearRect(0, 0, this.gestureCanvas.width / ratio, this.gestureCanvas.height / ratio);
    this.glyphStrokeDirty = false;
  }

  completeGlyphDrawing(event) {
    if (this.gesturePointer === null) return false;
    this.appendGlyphPointerSamples(event, true);
    this.renderGlyphStroke();
    const recognition = recognizeGesture(this.gesturePoints);
    this.gesturePointer = null;
    this.canvas.classList.remove('drawing-spell');
    const validFireballGlyph = recognition?.spell === 'Fireball';
    this.restore = { from: this.timeScale, elapsed: 0, duration: 0.25 };
    if (validFireballGlyph) this.launchFireball(this.gesturePoints);
    else this.status('Glyph not recognised · draw and close the Fireball circle');
    this.hideFireballAimPreview();
    this.gesturePoints = [];
    if (this.glyphClearTimer !== null) window.clearTimeout(this.glyphClearTimer);
    this.glyphClearTimer = window.setTimeout(() => {
      this.glyphClearTimer = null;
      this.clearGlyphDrawing();
    }, 220);
    return validFireballGlyph;
  }

  cancelGlyphDrawing(reason = 'cancelled') {
    if (this.gesturePointer === null) return false;
    this.gesturePointer = null;
    this.gesturePoints = [];
    if (this.glyphClearTimer !== null) {
      window.clearTimeout(this.glyphClearTimer);
      this.glyphClearTimer = null;
    }
    this.canvas.classList.remove('drawing-spell');
    this.clearGlyphDrawing();
    this.hideFireballAimPreview();
    this.timeScale = 1;
    this.restore = null;
    this.status(reason === 'focus lost' ? 'Glyph cancelled · focus lost' : 'Glyph cancelled');
    return true;
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const width = Math.max(320, rect.width);
    const height = Math.max(260, rect.height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    if (this.gestureCanvas && this.gestureContext) {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      this.gestureCanvasRatio = ratio;
      this.gestureCanvas.width = Math.round(width * ratio);
      this.gestureCanvas.height = Math.round(height * ratio);
      this.gestureContext.setTransform(ratio, 0, 0, ratio, 0, 0);
      this.glyphStrokeDirty = this.gesturePoints.length > 1;
    }
  }

  buildFireballAimPreview() {
    const segmentCount = 28;
    const positions = new Float32Array((segmentCount + 1) * 3);
    const geometry = new THREE.BufferGeometry();
    const attribute = new THREE.BufferAttribute(positions, 3);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', attribute);
    const lineMaterial = new THREE.LineBasicMaterial({
      color: '#ffb36b', transparent: true, opacity: .76,
      depthWrite: false, toneMapped: false
    });
    this.aimPreviewLine = new THREE.Line(geometry, lineMaterial);
    this.aimPreviewLine.frustumCulled = false;
    this.aimPreviewLine.visible = false;
    this.scene.add(this.aimPreviewLine);

    const marker = new THREE.Group();
    marker.name = 'FireballAimMarker';
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: '#ffe1a3', transparent: true, opacity: .94,
      side: THREE.DoubleSide, depthWrite: false, toneMapped: false
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(.28, .36, 40), ringMaterial);
    marker.add(ring);
    const centre = new THREE.Mesh(
      new THREE.SphereGeometry(.065, 10, 8),
      new THREE.MeshBasicMaterial({
        color: '#ff9a4f', transparent: true, opacity: .95,
        depthWrite: false, toneMapped: false
      })
    );
    marker.add(centre);
    marker.visible = false;
    this.scene.add(marker);
    this.aimPreviewMarker = marker;
    this.aimPreviewSegments = segmentCount;
  }

  hideFireballAimPreview() {
    if (this.aimPreviewLine) this.aimPreviewLine.visible = false;
    if (this.aimPreviewMarker) this.aimPreviewMarker.visible = false;
    this.aimPreviewDirty = false;
  }

  resolveFireballAim(screenPoint) {
    const rect = this.canvas.getBoundingClientRect();
    const maxAimDistance = this.siege ? SIEGE_RULES.maxAimDistance : FIREBALL_TRAJECTORY.maxAimDistance;
    const ndc = normalizedDeviceCoordinates(screenPoint, {
      left: 0, top: 0, width: rect.width, height: rect.height
    });
    if (!ndc || rect.width <= 0 || rect.height <= 0) return null;

    // Ensure moving props and terrain have current world transforms before the raycast.
    this.scene.updateMatrixWorld(true);
    this.aimRaycaster.near = 0;
    this.aimRaycaster.far = maxAimDistance;
    this.aimRaycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    const ray = this.aimRaycaster.ray;

    const playerX = this.player.position.x;
    const playerZ = this.player.position.z;

    // The fitted GLB is the only ground mesh. Breakable castle and defence
    // objects are separate targets; no generated terrain chunks are queried.
    const targets = [
      ...(this.hillsWorldSurface?.meshes || []),
      ...this.props.filter(prop => !prop.destroyed).map(prop => prop.group),
      ...(this.siege ? this.siege.units
        .filter(unit => unit.alive && unit.visual).map(unit => unit.group) : []),

    ].filter(object => object?.isObject3D && object.visible !== false);
    const meshHit = this.aimRaycaster.intersectObjects(targets, true)
      .find(intersection => intersection.distance > .45 && intersection.distance <= maxAimDistance);

    const rayEnd = ray.origin.clone().addScaledVector(ray.direction, maxAimDistance);
    const staticColliders = this.obstacles
      .filter(obstacle => obstacle.fixed && !obstacle.destroyed && obstacle.projectileCollision !== false &&
        Number.isFinite(obstacle.projectileRadius ?? obstacle.radius))
      .map(obstacle => ({
        center: {
          x: obstacle.x,
          y: obstacle.projectileCenterY ?? 1.4,
          z: obstacle.z
        },
        radius: obstacle.projectileRadius ?? Math.max(.8, obstacle.radius + .6)
      }));
    const sphereHit = findNearestSphereHit(
      ray.origin, rayEnd, staticColliders, 0
    );
    const sphereDistance = sphereHit ? sphereHit.t * maxAimDistance : Infinity;
    const useSphereHit = sphereHit && sphereDistance > .45 &&
      (!meshHit || sphereDistance < meshHit.distance);
    let aimPoint;
    let surfaceNormal;

    if (useSphereHit) {
      aimPoint = new THREE.Vector3(
        sphereHit.point.x, sphereHit.point.y, sphereHit.point.z
      );
      surfaceNormal = new THREE.Vector3(
        aimPoint.x - sphereHit.collider.center.x,
        aimPoint.y - sphereHit.collider.center.y,
        aimPoint.z - sphereHit.collider.center.z
      ).normalize();
    } else if (meshHit) {
      aimPoint = meshHit.point.clone();
      surfaceNormal = meshHit.face?.normal
        ? meshHit.face.normal.clone().applyMatrix3(
            new THREE.Matrix3().getNormalMatrix(meshHit.object.matrixWorld)
          ).normalize()
        : ray.direction.clone().negate();
      if (surfaceNormal.dot(ray.direction) > 0) surfaceNormal.negate();
    } else if (ray.direction.y < -.01) {
      // Fallback samples the imported map when the camera ray misses its mesh.
      const groundHeightAt = (x, z) => this.getGroundHeightAt(x, z);
      let distance = (groundHeightAt(ray.origin.x, ray.origin.z) - ray.origin.y) / ray.direction.y;
      if (Number.isFinite(distance) && distance > .1) {
        for (let iteration = 0; iteration < 7; iteration++) {
          const x = ray.origin.x + ray.direction.x * distance;
          const z = ray.origin.z + ray.direction.z * distance;
          distance = (groundHeightAt(x, z) - ray.origin.y) / ray.direction.y;
        }
      }
      if (Number.isFinite(distance) && distance > .1 && distance <= maxAimDistance) {
        aimPoint = ray.origin.clone().addScaledVector(ray.direction, distance);
        aimPoint.y = groundHeightAt(aimPoint.x, aimPoint.z);
        surfaceNormal = new THREE.Vector3(0, 1, 0);
      }
    }

    // A ray toward the skyline gets its own forward target, never a fixed
    // character-facing vector. Thus screen position always changes direction.
    if (!aimPoint) {
      aimPoint = ray.origin.clone().addScaledVector(ray.direction, maxAimDistance);
      surfaceNormal = ray.direction.clone().negate();
    }

    const origin = this.camera.localToWorld(this.staffTipLocal.clone());
    const launch = ballisticLaunchToTarget(
      origin, aimPoint, FIREBALL_TRAJECTORY.speed,
      FIREBALL_TRAJECTORY.gravity, FIREBALL_TRAJECTORY.maxDuration
    );
    if (!launch) return null;
    return { origin, point: aimPoint, normal: surfaceNormal, launch };
  }

  updateFireballAimPreview() {
    this.aimPreviewDirty = false;
    if (this.gesturePoints.length < 8 || !this.aimPreviewLine || !this.aimPreviewMarker) {
      this.hideFireballAimPreview();
      return;
    }
    const centre = glyphScreenCenter(this.gesturePoints);
    const aim = centre && this.resolveFireballAim(centre);
    if (!aim) {
      this.hideFireballAimPreview();
      return;
    }

    const attribute = this.aimPreviewLine.geometry.attributes.position;
    for (let index = 0; index <= this.aimPreviewSegments; index++) {
      const elapsed = aim.launch.flightTime * index / this.aimPreviewSegments;
      const point = ballisticPositionAt(
        aim.origin, aim.launch.direction, aim.launch.speed,
        FIREBALL_TRAJECTORY.gravity, elapsed
      );
      attribute.setXYZ(index, point.x, point.y, point.z);
    }
    attribute.needsUpdate = true;
    this.aimPreviewLine.geometry.computeBoundingSphere();
    this.aimPreviewLine.visible = true;

    this.aimPreviewMarker.position.copy(aim.point).addScaledVector(aim.normal, .035);
    this.aimPreviewMarker.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 0, 1), aim.normal
    );
    this.aimPreviewMarker.visible = true;
  }

  launchFireball(glyphPoints = []) {
    if (this.siege?.outcome || (this.siege && this.castCount >= SIEGE_RULES.maxCasts)) {
      this.status('All three Fireballs have been used · the siege verdict is sealed');
      return false;
    }
    const centre = glyphScreenCenter(glyphPoints);
    const aim = centre && this.resolveFireballAim(centre);
    if (!aim) {
      this.status('Fireball aim unavailable · draw a closed circle over a visible target');
      return false;
    }
    const { origin, launch } = aim;
    if (!launch) {
      this.status('Fireball aim unavailable · try drawing the circle again');
      return false;
    }
    const direction = new THREE.Vector3(
      launch.direction.x, launch.direction.y, launch.direction.z
    );
    const elevation = Math.atan2(direction.y, Math.hypot(direction.x, direction.z));
    const neutralPitch = Math.atan2(6.05, 10.25);
    beginFireballCinematic(
      this.fireballCinematic,
      origin,
      direction,
      launch.flightTime,
      {
        yaw: this.cameraYaw,
        pitch: neutralPitch - this.cameraPitch - .085,
        fov: this.baseCameraFov,
        reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches || false
      }
    );

    const orb = createFireballVisual(THREE, this.glowTexture);
    // Larger visual envelope keeps the projectile readable across the siege valley.
    orb.scale.setScalar(1.62);
    orb.position.copy(origin);
    orb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction);
    this.scene.add(orb);

    const launchVisuals = createFireballLaunchVisuals(THREE, this.glowTexture, origin, direction);
    launchVisuals.forEach(effect => this.scene.add(effect.object));
    this.effects.push(...launchVisuals);

    const trail = this.spellVFX.createFireTrail(origin);
    this.effects.push({
      kind: 'fire',
      object: orb,
      origin: origin.clone(),
      direction: direction.clone(),
      speed: launch.speed,
      gravity: FIREBALL_TRAJECTORY.gravity,
      maxDuration: launch.flightTime,
      duration: launch.flightTime,
      trail,
      age: 0
    });

    this.castCount++;
    this.staffChargeBurst = 1;
    this.activateFireballGlyph();
    if (this.siege) this.siege.phase = 'magical-bombardment';
    this.lastSpell = 'Fireball';
    this.status('Fireball launched · arc ' + Math.round(THREE.MathUtils.radToDeg(elevation)) + '°');
    this.updateHud();
    return true;
  }

  findFireballImpact(start, end) {
    const colliders = [];

    for (const prop of this.props) {
      if (prop.destroyed || prop.projectileCollision === false || prop.collisionEntries?.length) continue;
      colliders.push({
        center: {
          x: prop.group.position.x,
          y: prop.group.position.y + prop.height * 0.5,
          z: prop.group.position.z
        },
        radius: Math.hypot(prop.radius, prop.height * 0.5),
        target: prop
      });
    }
    if (this.siege) {
      for (const unit of this.siege.units) {
        if (!unit.alive) continue;
        colliders.push({
          center: { x: unit.group.position.x, y: unit.group.position.y + .86, z: unit.group.position.z },
          radius: .48,
          target: unit
        });
      }
    }
    for (const obstacle of this.obstacles) {
      if (!obstacle.fixed || obstacle.destroyed || obstacle.projectileCollision === false) continue;
      colliders.push({
        center: {
          x: obstacle.x,
          y: obstacle.projectileCenterY ?? 1.4,
          z: obstacle.z
        },
        radius: obstacle.projectileRadius ?? Math.max(0.8, obstacle.radius + 0.6),
        target: obstacle.target || obstacle
      });
    }
    return findNearestSphereHit(
      start, end, colliders, FIREBALL_TRAJECTORY.projectileRadius
    );
  }

  explodeFireball(point, directTarget = null) {
    beginFireballImpactCinematic(this.fireballCinematic, point);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.065, 8, 64),
      new THREE.MeshBasicMaterial({
        color: '#ff875a',
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        toneMapped: false
      })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(point.x, point.y + 0.1, point.z);
    this.scene.add(ring);
    this.effects.push({
      kind: 'ring',
      object: ring,
      age: 0,
      duration: 0.58,
      scale: (this.siege ? SIEGE_RULES.blastRadius : FIREBALL_BURN.blastRadius) * 1.28
    });
    this.spellVFX.emit('Fireball', new THREE.Vector3(point.x, point.y + 0.12, point.z));
    const blastRadius = this.siege ? SIEGE_RULES.blastRadius : FIREBALL_BURN.blastRadius;

    // Layer a brief hot flash over a wider ground bloom for a readable,
    // cinematic detonation without adding lights or another render pass.
    const impactGroundHeight = this.getGroundHeightAt(point.x, point.z);
    const impactVisuals = createFireballImpactVisuals(
      THREE, this.glowTexture, point, impactGroundHeight, blastRadius
    );
    impactVisuals.forEach(effect => this.scene.add(effect.object));
    this.effects.push(...impactVisuals);
    // A second, broader ring gives the impact a readable pressure front.
    const shockwave = new THREE.Mesh(
      new THREE.TorusGeometry(0.48, 0.035, 7, 56),
      new THREE.MeshBasicMaterial({
        color: '#ffc978',
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        toneMapped: false
      })
    );
    shockwave.rotation.x = Math.PI / 2;
    shockwave.position.set(point.x, point.y + 0.16, point.z);
    this.scene.add(shockwave);
    this.effects.push({
      kind: 'ring',
      object: shockwave,
      age: 0,
      duration: 0.82,
      scale: blastRadius * 1.72
    });

    this.spellVFX.emit('FireballSmoke', new THREE.Vector3(point.x, point.y + 0.22, point.z));
    this.props.forEach(prop => {
      if (prop.destroyed) return;
      const distance = dist(prop.group.position, { x: point.x, z: point.z });
      const blastReach = blastRadius +
        (prop.kind === 'castle' ? Math.min(1.25, prop.radius * .3) : 0);
      if (prop === directTarget || distance <= blastReach) {
        const damage = prop === directTarget
          ? FIREBALL_BURN.explosionDamage * 1.35
          : FIREBALL_BURN.explosionDamage;
        this.hitProp(prop, point, damage, FIREBALL_BURN.explosionImpulse);
      }
    });
    if (this.siege) {
      const killed = applySiegeBlast(this.siege, point, blastRadius, directTarget);
      // Keep the most visible nearby deaths fully cinematic, but avoid the
      // previous frame hitch from splitting every casualty at once.
      const detailedCasualties = new Set(
        [...killed]
          .sort((a, b) =>
            a.group.position.distanceToSquared(point) -
            b.group.position.distanceToSquared(point)
          )
          .slice(0, MAX_DETAILED_FIREBALL_CASUALTIES)
      );

      hideSiegeCrowdUnits(killed);
      for (const unit of killed) {
        if (!detailedCasualties.has(unit)) {
          unit.group.visible = false;
          unit.group.parent?.remove(unit.group);
          unit.ragdoll = { removed: true, simplified: true };
          unit.removed = true;
          continue;
        }

        const color = unit.faction === 'defender' ? '#f07848' : '#f2d18a';
        materializeSiegeSoldierForDeath(unit);
        const dismemberment = createSiegeSoldierFragments(THREE, unit, unit.lastBlastDamage, point);
        if (dismemberment?.fragments?.length) {
          dismemberment.fragments.forEach(fragment => {
            this.scene.add(fragment.object);
            this.debris.push(fragment);
          });
          unit.group.visible = false;
          unit.group.parent?.remove(unit.group);
          unit.ragdoll = { removed: true, dismembered: true, tier: dismemberment.tier };
          this.burst(
            new THREE.Vector3(unit.group.position.x, unit.group.position.y + .9, unit.group.position.z),
            color,
            3 + Math.round(dismemberment.severity * 7),
            .58 + dismemberment.severity * .6
          );
        } else {
          unit.ragdoll = createSiegeRagdoll(unit, point, blastRadius, directTarget);
          this.burst(
            new THREE.Vector3(unit.group.position.x, unit.group.position.y + .9, unit.group.position.z),
            color, 3, .42
          );
        }
      }

      if (killed.length) {
        const enemyKills = killed.filter(unit => unit.faction === 'defender').length;
        const friendlyLosses = killed.length - enemyKills;
        this.status('Fireball impact · ' + enemyKills.toLocaleString('en-US') + ' enemy down' +
          (friendlyLosses ? ' · ' + friendlyLosses + ' ally lost' + (friendlyLosses === 1 ? '' : 'es') : ''));
      }
      this.updateHud();
    }
  }

  hitProp(prop, center, damage, impulse) {
    const direction = new THREE.Vector2(
      prop.group.position.x - center.x,
      prop.group.position.z - center.z
    );
    if (direction.lengthSq() < 0.001) direction.set(rand(-1,1), rand(-1,1));
    direction.normalize();
    const structural = prop.kind === 'castle' || prop.kind === 'siege-defense';
    const structuralFactor = structural ? 0.012 : 0.16;
    const rotationalFactor = structural ? 0.004 : 0.05;
    prop.velocity.addScaledVector(direction, impulse * structuralFactor);
    prop.spin += rand(-1,1) * Math.max(prop.kind === 'castle' ? 0.025 : 0.3, impulse * rotationalFactor);
    if (prop.kind === 'castle') {
      const result = applyCastleBlastDamage(prop, damage);
      if (!result.changed) return;
      prop.hp = result.remainingHp;
    } else {
      prop.hp -= damage;
    }
    if (prop.kind === 'castle' && prop.mat && prop.initialHp > 0) {
      const damageRatio = 1 - Math.max(0, prop.hp) / prop.initialHp;
      prop.mat.emissive.set('#6b3020');
      prop.mat.emissiveIntensity = Math.min(.38, damageRatio * .38);
    }
    if (prop.hp <= 0) this.shatter(prop, direction);
  }

  igniteFlammableProps(center, radius = FIREBALL_BURN.ignitionRadius) {
    this.props.forEach(prop => {
      if (prop.destroyed || !isFireballCombustible(prop.type)) return;
      if (dist(prop.group.position, center) <= radius) {
        this.igniteProp(prop, 0);
      }
    });
  }

  igniteProp(prop, chainDepth = 0) {
    if (
      !prop ||
      prop.destroyed ||
      prop.burning ||
      !isFireballCombustible(prop.type)
    ) return false;

    prop.mat.color.set('#d98a42');
    prop.mat.emissive.set('#ff5a1f');
    prop.mat.emissiveIntensity = .72;
    prop.burning = createFireBurnState(chainDepth);

    const flameColors = ['#ff5428', '#ff9a36', '#ffe29a'];
    flameColors.forEach((color, index) => {
      const flame = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glowTexture,
        color,
        transparent: true,
        opacity: .8 - index * .12,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false
      }));
      flame.position.set(
        (index - 1) * .17,
        prop.height * (.62 + index * .13),
        (index - 1) * -.055
      );
      flame.scale.set(.58 - index * .07, .88 - index * .12, 1);
      prop.group.add(flame);
      prop.burnVisuals.push(flame);
    });

    this.status('Fire spreading · combustible object ignited');
    return true;
  }

  extinguishProp(prop) {
    if (!prop?.burning) return false;
    prop.burning = null;

    prop.burnVisuals.forEach(flame => {
      prop.group.remove(flame);
      flame.material?.dispose();
    });
    prop.burnVisuals = [];

    prop.mat.color.set(prop.baseColor);
    prop.mat.emissive.set('#000000');
    prop.mat.emissiveIntensity = 0;
    return true;
  }

  updateBurningProp(prop, dt) {
    const burn = prop.burning;
    if (!burn) return;

    const progress = advanceFireBurnState(burn, dt);

    prop.burnVisuals.forEach((flame, index) => {
      const phase = this.worldTime * (5.2 + index * .65) + index * 1.9;
      flame.position.x = (index - 1) * .17 + Math.sin(phase) * .055;
      flame.position.y = prop.height * (.62 + index * .13) + Math.sin(phase * 1.25) * .075;
      flame.material.rotation = Math.sin(phase * .7) * .12;
      flame.material.opacity = .58 + (Math.sin(phase) + 1) * .13;
    });

    if (progress.shouldTick) {
      prop.hp -= FIREBALL_BURN.tickDamage;
      if (prop.hp <= 0) {
        const direction = new THREE.Vector2(
          prop.group.position.x - this.player.position.x,
          prop.group.position.z - this.player.position.z
        );
        if (direction.lengthSq() < .001) direction.set(1, 0);
        direction.normalize();
        this.shatter(prop, direction);
        return;
      }
    }

    if (progress.shouldSpread) {
      const next = findFireSpreadTarget(prop, this.props, FIREBALL_BURN.spreadRadius);
      if (next) this.igniteProp(next, burn.chainDepth + 1);
    }

    if (progress.expired) this.extinguishProp(prop);
  }

  shatter(p, dir) {
    p.destroyed = true;
    this.propsDestroyed += 1;
    p.collisionEntries?.forEach(entry => { entry.destroyed = true; });
    const pos = p.group.position.clone();
    const color = p.mat?.color?.clone() || new THREE.Color('#a99f8d');
    p.group.parent?.remove(p.group);
    disposeObjectTree(p.group);

    const isCastle = p.kind === 'castle';
    const debrisCount = isCastle ? 28 : 8;
    const spreadX = isCastle ? (p.fragmentSpanX || 2.4) * .5 : .28;
    const spreadZ = isCastle ? (p.fragmentSpanZ || 1.2) * .5 : .28;
    const yaw = p.group.rotation.y;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    for (let index = 0; index < debrisCount; index++) {
      const localX = rand(-spreadX, spreadX);
      const localZ = rand(-spreadZ, spreadZ);
      const size = isCastle ? rand(.22, .58) : rand(.08, .2);
      const geometry = isCastle
        ? new THREE.DodecahedronGeometry(size, 0)
        : new THREE.BoxGeometry(size, size, size);
      const fragment = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({ color, roughness: .96, flatShading: true })
      );
      fragment.position.set(
        pos.x + cos * localX + sin * localZ,
        pos.y + rand(.25, Math.max(.55, Math.min(p.height * .88, 9))),
        pos.z - sin * localX + cos * localZ
      );
      fragment.rotation.set(rand(0, Math.PI), rand(0, Math.PI), rand(0, Math.PI));
      this.scene.add(fragment);
      this.debris.push({
        object: fragment,
        v: new THREE.Vector3(
          dir.x * rand(1.5, isCastle ? 5.2 : 3.8) + rand(-1.3, 1.3),
          rand(isCastle ? 2.1 : 1, isCastle ? 5.4 : 3),
          dir.y * rand(1.5, isCastle ? 5.2 : 3.8) + rand(-1.3, 1.3)
        ),
        age: 0,
        duration: isCastle ? rand(1.7, 2.6) : 1.5
      });
    }

    const blastHeight = pos.y + Math.min((p.height || 1) * .42, 1.8);
    this.burst(new THREE.Vector3(pos.x, blastHeight, pos.z), color, isCastle ? 18 : 8, isCastle ? 2.2 : 1.2);
    this.updateHud();

    if (isCastle) {
      this.castleDestroyedParts = this.castleParts.filter(part => part.destroyed).length;
      const total = this.castleParts.length;
      this.status(this.castleDestroyedParts >= total
        ? 'The castle has fallen · every section destroyed'
        : 'Castle breached · ' + this.castleDestroyedParts + '/' + total + ' sections collapsed');
    } else if (p.kind === 'siege-defense') {
      this.status(p.defenseLabel + ' destroyed · enemy defence -' + p.defenseValue);
    } else {
      this.status('Object shattered · ' + this.propsDestroyed + '/' + this.props.length);
    }
  }
  burst(p,color,count,spread){
    for(let i=0;i<count;i++){
      const size=rand(.035,.095),geometry=i%4===0?new THREE.OctahedronGeometry(size*1.25,0):new THREE.SphereGeometry(size,7,6);
      const material=new THREE.MeshBasicMaterial({color,transparent:true,opacity:.95,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false});
      const particle=new THREE.Mesh(geometry,material);
      particle.position.set(p.x+rand(-.12,.12),Math.max(.12,(p.y||0)+rand(-.12,.12)),p.z+rand(-.12,.12));
      particle.rotation.set(rand(0,Math.PI),rand(0,Math.PI),rand(0,Math.PI));this.scene.add(particle);
      this.debris.push({object:particle,v:new THREE.Vector3(rand(-spread,spread),rand(.4,2.1),rand(-spread,spread)),age:0,duration:rand(.42,1.05),gravity:1.05});
    }
  }

  disposeEffectObject(object){
    object.traverse(node=>{
      node.geometry?.dispose();
      if(node.material){
        const materials=Array.isArray(node.material)?node.material:[node.material];
        // Maps can be shared by sprites and other effects; release material
        // instances here and dispose the shared glow texture once at shutdown.
        materials.forEach(material=>material.dispose());
      }
    });
  }

  status(text){const e=document.getElementById('game-status');if(e)e.textContent=text;}
  updateHud() {
    const objects = document.getElementById('object-value');
    const last = document.getElementById('last-spell');
    const count = document.getElementById('cast-count');
    if (objects) objects.textContent = this.propsDestroyed + ' / ' + this.props.length;
    if (last) last.textContent = this.lastSpell;
    if (count) count.textContent = this.siege ? this.castCount + ' / ' + SIEGE_RULES.maxCasts : String(this.castCount).padStart(2, '0');
    if (this.siege) {
      const enemy = document.getElementById('enemy-count');
      const allies = document.getElementById('attacker-count');
      const defense = document.getElementById('defense-value');
      const castsLeft = document.getElementById('casts-left');
      if (enemy) enemy.textContent = countLiving(this.siege.defenders) + ' / ' + this.siege.defenders.length;
      if (allies) allies.textContent = countLiving(this.siege.attackers) + ' / ' + this.siege.attackers.length;
      if (defense) defense.textContent = String(remainingDefenseValue(this.siege.defenseAssets));
      if (castsLeft) castsLeft.textContent = String(Math.max(0, SIEGE_RULES.maxCasts - this.castCount));
    }
  }
  updateWorldReadout() {
    const position=document.getElementById('world-position');
    const range=document.getElementById('world-range');
    if(!position||!range||!this.player)return;
    const x=Math.round(this.player.position.x);
    const z=Math.round(this.player.position.z);
    position.textContent='X '+x.toLocaleString('en-US')+' m  ·  Z '+z.toLocaleString('en-US')+' m';
    range.textContent='THE HILLS · '+Math.round(HILLS_WORLD_TARGET.maxX-HILLS_WORLD_TARGET.minX)+' × '+Math.round(HILLS_WORLD_TARGET.maxZ-HILLS_WORLD_TARGET.minZ)+' m map';
  }
  updatePlayer(dt){
    if(this.frogActionLock>0)this.frogActionLock=Math.max(0,this.frogActionLock-dt);
    const input = new THREE.Vector2();
    if (this.keys.has('a') || this.keys.has('arrowleft')) input.x--;
    if (this.keys.has('d') || this.keys.has('arrowright')) input.x++;
    if (this.keys.has('w') || this.keys.has('arrowup')) input.y--;
    if (this.keys.has('s') || this.keys.has('arrowdown')) input.y++;
    input.add(this.touchMove);

    // Translate screen-relative WASD/touch input into world space using camera yaw.
    const worldMove = cameraRelativeMovement(input.x, -input.y, this.cameraYaw);
    const m = new THREE.Vector2(worldMove.x, worldMove.z);
    if (m.lengthSq() > 1) m.normalize();
    const hasInput = m.lengthSq() > .0001;
    const targetSpeed=this.keys.has('shift')?7:5.2;
    this.playerMove.lerp(m.multiplyScalar(targetSpeed),1-Math.exp(-dt*24));
    if (!hasInput && this.playerMove.lengthSq() < .0004) {
      this.playerMove.set(0, 0);
      return;
    }

    // Movement remains bounded to the natural overlook on The Hills map.
    const nextX=this.player.position.x+this.playerMove.x*dt;
    const nextZ=this.player.position.z+this.playerMove.y*dt;
    this.player.position.x=nextX;
    this.player.position.z=nextZ;

    for(const obstacle of this.obstacles){
      if(obstacle.destroyed || obstacle.playerCollision === false)continue;
      const ox=obstacle.fixed?obstacle.x:obstacle.group.position.x;
      const oz=obstacle.fixed?obstacle.z:obstacle.group.position.z;
      const dx=this.player.position.x-ox,dz=this.player.position.z-oz;
      const minimum=(this.playerCollisionRadius||.5)+obstacle.radius,d2=dx*dx+dz*dz;
      if(d2<minimum*minimum){
        const d=Math.sqrt(Math.max(d2,.0001)),nx=d2>.0001?dx/d:1,nz=d2>.0001?dz/d:0;
        this.player.position.x=ox+nx*minimum;
        this.player.position.z=oz+nz*minimum;
      }
    }

    if (this.siege) {
      const constrained = constrainWizardToOverlook(
        { x: this.player.position.x, z: this.player.position.z },
        { x: this.playerMove.x, z: this.playerMove.y },
        this.siegePlayerStart
      );
      this.player.position.x = constrained.x;
      this.player.position.z = constrained.z;
      this.playerMove.x = constrained.velocityX;
      this.playerMove.y = constrained.velocityZ;
    }

    this.player.position.y=this.getGroundHeightAt(this.player.position.x,this.player.position.z)+.09;
    if (this.characterRoot && !this.firstPersonMode) {
      const moving = this.playerMove.length() > .24;
      if (moving) this.characterRoot.rotation.y = Math.atan2(this.playerMove.x, this.playerMove.y);
      if (this.frogMixer) {
        if (this.frogActionLock <= 0) {
          const desired = moving ? (this.keys.has('shift') ? 'Run' : 'Walk') : 'Idle';
          this.playFrogAnimation(desired);
        }
      } else {
        this.characterRoot.position.y = .045 + Math.sin(this.worldTime * (moving ? 12 : 4.2)) * (moving ? .045 : .012);
        this.characterRoot.rotation.z = Math.sin(this.worldTime * (moving ? 12 : 2.5)) * (moving ? .022 : .008);
      }
    }
  }
  updateProps(dt) {
    this.props.forEach(prop => {
      if (prop.destroyed) return;
      const moving = Math.abs(prop.velocity.x) > .001 ||
        Math.abs(prop.velocity.y) > .001 || Math.abs(prop.spin) > .001;
      if (!prop.burning && !moving) return;

      if (prop.burning) {
        this.updateBurningProp(prop, dt);
        if (prop.destroyed) return;
      }

      prop.group.position.x += prop.velocity.x * dt;
      prop.group.position.z += prop.velocity.y * dt;
      prop.group.rotation.y += prop.spin * dt;
      prop.velocity.multiplyScalar(Math.exp(-dt * 1.55));
      prop.spin *= Math.exp(-dt * 1.6);

      const bounds = prop.physicsBounds || { minX: -12.2, maxX: 12.2, minZ: -6.7, maxZ: 6.7 };
      if (prop.group.position.x < bounds.minX || prop.group.position.x > bounds.maxX) {
        prop.group.position.x = clamp(prop.group.position.x, bounds.minX, bounds.maxX);
        prop.velocity.x *= -.42;
      }
      if (prop.group.position.z < bounds.minZ || prop.group.position.z > bounds.maxZ) {
        prop.group.position.z = clamp(prop.group.position.z, bounds.minZ, bounds.maxZ);
        prop.velocity.y *= -.42;
      }

      if (prop.collisionEntries?.length) {
        const yaw = prop.group.rotation.y;
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        prop.collisionEntries.forEach(entry => {
          entry.x = prop.group.position.x + cos * entry.localX + sin * entry.localZ;
          entry.z = prop.group.position.z - sin * entry.localX + cos * entry.localZ;
          entry.projectileCenterY = prop.group.position.y + entry.localY;
        });
      }
    });
  }
  updateEffects(dt) {
    for (let index = this.effects.length - 1; index >= 0; index--) {
      const effect = this.effects[index];
      effect.age += dt;
      const progress = clamp(effect.age / effect.duration, 0, 1);
      if (effect.kind === 'fire') {
        const sampleAge = Math.min(effect.age, effect.maxDuration);
        const previous = effect.object.position.clone();
        const values = ballisticPositionAt(effect.origin, effect.direction, effect.speed, effect.gravity, sampleAge);
        const next = new THREE.Vector3(values.x, values.y, values.z);
        const collision = this.findFireballImpact(previous, next);
        const groundHeight = this.getGroundHeightAt(next.x, next.z) + FIREBALL_TRAJECTORY.groundClearance;
        let impactPoint = null;
        if (collision) impactPoint = new THREE.Vector3(collision.point.x, collision.point.y, collision.point.z);
        else if (next.y <= groundHeight) {
          next.y = groundHeight;
          impactPoint = next;
        } else if (effect.age >= effect.maxDuration) impactPoint = next;

        const visualPosition = impactPoint || next;
        effect.object.position.copy(visualPosition);
        const tangent = new THREE.Vector3(
          effect.direction.x * effect.speed,
          effect.direction.y * effect.speed - effect.gravity * sampleAge,
          effect.direction.z * effect.speed
        );
        if (tangent.lengthSq() > 1e-8) {
          effect.object.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1), tangent.normalize());
        }
        updateFireballVisual(THREE, effect.object, sampleAge, this.camera);
        updateFireballCinematicTarget(
          this.fireballCinematic,
          visualPosition.x, visualPosition.y, visualPosition.z,
          tangent.x, tangent.y, tangent.z
        );
        effect.trail?.setPosition(visualPosition);
        if (impactPoint) {
          effect.trail?.finish();
          this.explodeFireball(impactPoint, collision?.collider?.target || null);
          this.igniteFlammableProps(impactPoint, FIREBALL_BURN.ignitionRadius);
          this.scene.remove(effect.object);
          this.disposeEffectObject(effect.object);
          this.effects.splice(index, 1);
        }
        continue;
      }
      if (effect.kind === 'ring') {
        effect.object.scale.setScalar(0.6 + progress * effect.scale);
        effect.object.material.opacity = 1 - progress;
      } else if (effect.kind === 'impact-flash' || effect.kind === 'impact-ground-glow' ||
          effect.kind === 'impact-plume' || effect.kind === 'impact-light') {
        updateFireballImpactVisual(effect, progress);
      } else if (effect.kind === 'launch-flash' || effect.kind === 'launch-ring') {
        updateFireballLaunchVisual(effect, progress);
      }
      if (progress >= 1) {
        this.scene.remove(effect.object);
        this.disposeEffectObject(effect.object);
        this.effects.splice(index, 1);
      }
    }
    for (let index = this.debris.length - 1; index >= 0; index--) {
      const particle = this.debris[index];
      particle.age += dt;
      particle.v.y -= (particle.gravity || 5) * dt;
      particle.object.position.addScaledVector(particle.v, dt);
      if (particle.siegeFragment) {
        const groundY = this.getGroundHeightAt(
          particle.object.position.x,
          particle.object.position.z
        );
        const floor = groundY + (particle.groundRadius || .12);
        if (particle.object.position.y <= floor && particle.v.y < 0) {
          particle.object.position.y = floor;
          if (particle.bounces < 1 && -particle.v.y > 2.2) {
            particle.v.y = -particle.v.y * .2;
            particle.v.x *= .72;
            particle.v.z *= .72;
            particle.bounces++;
          } else {
            particle.v.y = 0;
            particle.v.x *= .58;
            particle.v.z *= .58;
          }
        }
      }
      if (particle.spin) {
        particle.object.rotation.x += particle.spin.x * dt;
        particle.object.rotation.y += particle.spin.y * dt;
        particle.object.rotation.z += particle.spin.z * dt;
      } else {
        particle.object.rotation.x += dt * 3;
        particle.object.rotation.z += dt * 4;
      }
      const life = clamp(1 - particle.age / particle.duration, 0, 1);
      particle.object.scale.setScalar(Math.max(0.01, life));
      if (particle.object.material?.transparent) particle.object.material.opacity = life;
      if (particle.age >= particle.duration) {
        this.scene.remove(particle.object);
        this.disposeEffectObject(particle.object);
        this.debris.splice(index, 1);
      }
    }
    this.maybeResolveSiege();
  }

  maybeResolveSiege() {
    if (!this.siege || this.siege.outcome || this.castCount < SIEGE_RULES.maxCasts) return;
    if (this.effects.some(effect => effect.kind === 'fire')) return;
    const result = evaluateSiege(this.siege, this.castCount);
    this.siege.outcome = result;
    this.siege.phase = result.victory ? 'assault' : 'retreat';
    this.siege.resultAge = 0;
    const banner = document.getElementById('siege-result');
    const title = document.getElementById('siege-result-title');
    const copy = document.getElementById('siege-result-copy');
    if (title) title.textContent = result.victory
      ? (result.tier === 'decisive' ? 'THE VALLEY IS OURS' : 'THE SIEGE SUCCEEDS')
      : 'THE ASSAULT IS REPULSED';
    if (copy) copy.textContent = result.victory
      ? 'Your army advances on the castle with ' + result.attackersAlive + ' troops. Enemy strength: ' + result.defenderPower + '.'
      : result.reason === 'insufficient-casualties'
        ? 'Only ' + result.enemyCasualties + ' of ' + result.requiredCasualties + ' required enemy troops were eliminated. Your army cannot break the line.'
        : 'Your army has ' + result.attackersAlive + ' troops against an enemy strength of ' + result.defenderPower + '. The defenders hold.';
    banner?.classList.add('visible');
    this.status(result.victory
      ? 'Siege successful · surviving troops are advancing on the castle'
      : 'Siege failed · the surviving army is falling back');
    this.updateHud();
  }

  fadeSiegeCasualty(unit, opacity) {
    const ragdoll = unit.ragdoll;
    const fadeRoot = unit.visual || unit.group;
    if (!ragdoll || !fadeRoot) return;
    if (!ragdoll.fadeMaterials) {
      ragdoll.fadeMaterials = [];
      fadeRoot.traverse(node => {
        if (!node.isMesh || !node.material) return;
        const source = Array.isArray(node.material) ? node.material : [node.material];
        const faded = source.map(material => {
          const clone = material.clone();
          clone.transparent = true;
          clone.depthWrite = false;
          clone.needsUpdate = true;
          ragdoll.fadeMaterials.push(clone);
          return clone;
        });
        node.material = Array.isArray(node.material) ? faded : faded[0];
      });
    }
    ragdoll.fadeMaterials.forEach(material => { material.opacity = opacity; });
  }

  removeSiegeCasualty(unit) {
    const ragdoll = unit.ragdoll;
    if (ragdoll?.fadeMaterials) {
      ragdoll.fadeMaterials.forEach(material => material.dispose());
      ragdoll.fadeMaterials.length = 0;
    }
    if (ragdoll?.jointStates) ragdoll.jointStates.length = 0;
    if (unit.ownsVisualResources && unit.visual) {
      disposeObjectTree(unit.visual);
      unit.visual = null;
    }
    unit.group.parent?.remove(unit.group);
    unit.group.visible = false;
    unit.removed = true;
  }

  updateSiege(dt) {
    if (!this.siege) return;
    const moving = Boolean(this.siege.outcome);
    const siegeUnits = this.siege.units || [...this.siege.attackers, ...this.siege.defenders];

    for (const unit of siegeUnits) {
      if (!unit.alive) {
        if (unit.ragdoll && !unit.ragdoll.removed) {
          const ragdollState = stepSiegeRagdoll(unit, unit.ragdoll, dt, this.getGroundHeightAt.bind(this));
          if (ragdollState && ragdollState.opacity < 1) {
            this.fadeSiegeCasualty(unit, ragdollState.opacity);
          }
          if (ragdollState?.remove) this.removeSiegeCasualty(unit);
        }
        continue;
      }

      // Keep the detailed close-up soldiers animated. Distant instanced ranks
      // stay at their baked transforms, avoiding thousands of matrix uploads
      // every frame while the armies are holding their lines.
      if (!unit.visual) continue;
      const frequency = moving ? 8.5 : 2.4;
      const amount = moving ? 0.032 : 0.012;
      const motion = this.worldTime * frequency + (unit.animationPhase || 0);
      const pivotHeight = unit.visual.userData?.siegePivotHeight ?? 0;
      unit.visual.position.y = pivotHeight + Math.sin(motion) * amount;
      unit.visual.rotation.z = Math.sin(motion * 0.5) * (moving ? 0.018 : 0.006);
    }

    if (!moving) return;

    const targetZ = this.siege.outcome.victory
      ? this.siege.assaultTargetZ
      : this.siege.retreatTargetZ;
    for (const unit of this.siege.attackers) {
      if (!unit.alive) continue;
      const delta = targetZ - unit.group.position.z;
      if (Math.abs(delta) > .12) {
        unit.group.position.z += Math.sign(delta) * Math.min(Math.abs(delta), dt * 2.8);
        unit.group.position.y = this.getGroundHeightAt(unit.group.position.x, unit.group.position.z);
        unit.group.rotation.y = delta < 0 ? 0 : Math.PI;
      }
    }

    // Only the allied group advances after the siege result.
    syncSiegeCrowdUnits(this.siege.attackers);
  }

  updateCamera(realDt){
    if(this.frogMixer&&!this.firstPersonMode)this.frogMixer.update(realDt*this.timeScale);
    // Slow the 3D world, not the independent pointer stream or glyph overlay.
    animateWorld(this,realDt*this.timeScale);
  }

  updateRenderBudget(frameDelta) {
    if (!Number.isFinite(frameDelta) || frameDelta <= 0 || frameDelta > .5) return;
    const frameMs = frameDelta * 1000;
    this.frameTimeEmaMs += (frameMs - this.frameTimeEmaMs) * .08;
    this.frameBudgetSamples++;
    // Evaluate quickly on slow GPUs: at 30 FPS this reacts in about a quarter
    // second; slower devices still get a chance to reduce fill-rate promptly.
    if (this.frameBudgetSamples < 8) return;
    this.frameBudgetSamples = 0;

    let nextScale = this.renderScale;
    if (this.frameTimeEmaMs > 24 && this.renderScale > .62) {
      nextScale = Math.max(.62, this.renderScale - .05);
    } else if (this.frameTimeEmaMs < 16.5 && this.renderScale < .82) {
      nextScale = Math.min(.82, this.renderScale + .02);
    }
    if (Math.abs(nextScale - this.renderScale) < .001) return;

    this.renderScale = nextScale;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1) * this.renderScale);
    this.resize();
  }

  frame(){
    this.clock.update();
    if (!this.gameStarted) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    // Preserve elapsed time on low-refresh devices while keeping simulation
    // steps small enough for stable movement, impacts, and particle updates.
    const frameDelta=Math.min(this.clock.getDelta(),.25);
    this.updateRenderBudget(frameDelta);
    const stepCount=Math.max(1,Math.ceil(frameDelta/.05));
    const realStep=frameDelta/stepCount;
    for(let i=0;i<stepCount;i++){
      if(this.restore){
        this.restore.elapsed+=realStep;
        const t=clamp(this.restore.elapsed/this.restore.duration,0,1);
        this.timeScale=this.restore.from+(1-this.restore.from)*t;
        if(t>=1){this.timeScale=1;this.restore=null;}
      }
      const dt=realStep*this.timeScale;
      this.worldTime+=dt;
      this.updatePlayer(dt);
      this.updateProps(dt);
      this.updateEffects(dt);
      this.updateSiege(dt);
      this.spellVFX.update(dt);
    }
    this.updateCamera(frameDelta);
    this.updateFirstPersonSpellCharge(frameDelta);
    this.renderGlyphStroke();
    const previewNow = performance.now();
    if (
      this.gesturePointer !== null &&
      this.aimPreviewDirty &&
      previewNow - this.aimPreviewLastUpdate >= 33
    ) {
      this.aimPreviewLastUpdate = previewNow;
      this.updateFireballAimPreview();
    }
    this.worldHudElapsed+=frameDelta;
    if(this.worldHudElapsed>=.2){this.worldHudElapsed=0;this.updateWorldReadout();}
    this.renderer.render(this.scene,this.camera);
    if (this.loadingCompletionPending && this.gameStarted) {
      this.loadingCompletionPending = false;
      this.modelLoadState = 'ready';
      document.getElementById('loading-screen')?.classList.add('loaded');
    }
  }
  dispose(){
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.clock.dispose();
    if (this.glyphClearTimer !== null) window.clearTimeout(this.glyphClearTimer);
    if (this.fireballGlyphTimer !== null) window.clearTimeout(this.fireballGlyphTimer);
    this.glowTexture.dispose();
    this.fireballCinematicOverlay?.remove();
    this.spellVFX.dispose();
    if(this.firstPersonRig){this.camera.remove(this.firstPersonRig);disposeObjectTree(this.firstPersonRig);}
    if(this.aimPreviewLine){
      this.scene.remove(this.aimPreviewLine);
      this.aimPreviewLine.geometry.dispose();
      this.aimPreviewLine.material.dispose();
    }
    if(this.aimPreviewMarker){
      this.scene.remove(this.aimPreviewMarker);
      disposeObjectTree(this.aimPreviewMarker);
    }
    this.clearGlyphDrawing();
    if(this.hillsWorldAsset){this.scene.remove(this.hillsWorldAsset);disposeObjectTree(this.hillsWorldAsset);}
    if(this.frogRoot)disposeObjectTree(this.frogRoot);
    this.renderer.dispose();
  }
}

function boot(){
  const game=new FrogWizardGame(document.getElementById('game-canvas'));
  if(new URLSearchParams(location.search).get('debug')==='1'){
    window.__CAT_WIZARD_DEBUG__ = () => ({
      player: {
        x: game.player.position.x,
        y: game.player.position.y,
        z: game.player.position.z,
        animation: game.frogCurrentName,
        character: game.characterRoot?.name || null,
        model: game.frogModel?.name || 'NewWizardLoadingPlaceholder'
      },
      camera: {
        yaw: game.cameraYaw,
        pitch: game.cameraPitch,
        fov: game.camera.fov,
        position: { x: game.camera.position.x, y: game.camera.position.y, z: game.camera.position.z },
        orbiting: game.cameraPointer !== null
      },
      overlook: game.siege ? {
        name: game.siegeOverlook?.name || null,
        start: { ...game.siegePlayerStart },
        playerMovementRadius: SIEGE_PLAYER_MOVEMENT_RADIUS,
        terrainHeight: game.getGroundHeightAt(game.player.position.x, game.player.position.z),
        cameraAboveGround: game.camera.position.y - game.getGroundHeightAt(game.player.position.x, game.player.position.z),
        mapOffset: { ...game.siegeMapOffset },
        terrainCoverage: game.hillsWorldSurface?.coverage ?? 0,
        placement: game.hillsWorldPlacement || null,
        playerDistance: Math.hypot(game.player.position.x - game.siegePlayerStart.x, game.player.position.z - game.siegePlayerStart.z)
      } : null,
      props: { destroyed: game.propsDestroyed, total: game.props.length },
      castle: {
        totalParts: game.castleParts.length,
        destroyedParts: game.castleDestroyedParts,
        parts: game.castleParts.map(part => ({
          id: part.castlePartId,
          hp: part.hp,
          initialHp: part.initialHp,
          destroyed: part.destroyed,
          position: { x: part.group.position.x, y: part.group.position.y, z: part.group.position.z }
        }))
      },
      siege: game.siege ? {
        phase: game.siege.phase,
        castsUsed: game.castCount,
        attackersAlive: countLiving(game.siege.attackers),
        defendersAlive: countLiving(game.siege.defenders),
        defenseValue: remainingDefenseValue(game.siege.defenseAssets),
        outcome: game.siege.outcome,
        soldierModelState: game.siegeSoldierModelState || 'not-started',
        soldierModels: game.siegeSoldierModelCount || 0,
        soldierDetailedModels: game.siegeSoldierDetailedCount || 0,
        soldierInstancedModels: game.siegeSoldierInstancedCount || 0,
        blueSoldiers: game.siege.attackers.length,
        redSoldiers: game.siege.defenders.length
      } : null,
      loading: {
        character: game.modelLoadState,
        gameStarted: game.gameStarted,
        assets: { ...game.loadingAssets },
        soldierModelApplied: game.siegeSoldierModelApplied,
        warmupBusy: game.loadingGateBusy
      },
      performance: {
        renderScale: game.renderScale,
        averageFrameMs: game.frameTimeEmaMs,
        drawCalls: game.renderer.info.render.calls,
        triangles: game.renderer.info.render.triangles,
        geometries: game.renderer.info.memory.geometries,
        textures: game.renderer.info.memory.textures,
        shaderPrograms: game.renderer.info.programs?.length ?? 0,
        visibleSceneRoots: game.scene.children.map(root => {
          let meshes = 0;
          let instanced = 0;
          let skinned = 0;
          root.traverse(node => {
            if (!node.isMesh || !node.visible) return;
            meshes++;
            if (node.isInstancedMesh) instanced++;
            if (node.isSkinnedMesh) skinned++;
          });
          return { name: root.name || root.type, meshes, instanced, skinned };
        }).sort((a, b) => b.meshes - a.meshes).slice(0, 30)
      },
      world: {
        time: game.worldTime,
        timeScale: game.timeScale,
        casts: game.castCount,
        mapBounds: { ...HILLS_WORLD_TARGET },
        metersPerUnit: 1,
        loadedMap: game.hillsWorldModelState === 'ready',
        position: { x: game.player.position.x, z: game.player.position.z }
      }
    });
  }
  window.addEventListener('beforeunload',()=>game.dispose(),{once:true});
  document.getElementById('fullscreen-button').addEventListener('click',()=>{const el=document.getElementById('game-shell');if(!document.fullscreenElement)el.requestFullscreen?.();else document.exitFullscreen?.();});
  document.getElementById('loading-retry').addEventListener('click',()=>game.retryFailedAssets());
  document.getElementById('siege-restart')?.addEventListener('click',()=>window.location.reload());
}
boot();

