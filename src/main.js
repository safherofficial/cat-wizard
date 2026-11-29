import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SpellVFX } from './spell-vfx.js';
import { clone as cloneSkinnedModel } from 'three/addons/utils/SkeletonUtils.js';
import { buildLighting as buildArtLighting, buildArena as buildArtArena, animateWorld } from './world-art.js';
import { recognizeGesture, SPELLS } from './gesture.js';
import { gestureTerminationForEvent } from './gesture-session.js';
import { appendGestureEventPoints } from './gesture-input.js';
import { createFireballVisual, updateFireballVisual } from './fireball-visual.js';
import { FIREBALL_BURN, advanceFireBurnState, createFireBurnState, findFireSpreadTarget, isFireballCombustible } from './fireball-mechanics.js';
import { gestureAimScreenPoint } from './spell-targeting.js';
import { smoothSpellPath, writeSpellRibbonVertices } from './spell-trail.js';
import { cameraRelativeMovement } from './camera-controls.js';
import { disableSkinnedMeshFrustumCulling, forceOpaqueCharacterMaterials } from './character-rendering.js';
import { WorldStreamer, WORLD_RADIUS_METERS } from './world-stream.js';
import './style.css';

const W = 26, D = 15, clamp = (v,a,b) => Math.max(a,Math.min(b,v));
const MAIN_CHARACTER_MODEL_URL = `${import.meta.env.BASE_URL}assets/new-character.glb`;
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

function createSpellTrailTexture(){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const context=canvas.getContext('2d');
  const gradient=context.createRadialGradient(64,64,0,64,64,64);
  gradient.addColorStop(0,'rgba(255,255,255,1)');
  gradient.addColorStop(.16,'rgba(213,250,255,.95)');
  gradient.addColorStop(.38,'rgba(91,211,255,.48)');
  gradient.addColorStop(1,'rgba(51,170,255,0)');
  context.fillStyle=gradient;
  context.fillRect(0,0,128,128);
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.minFilter=THREE.LinearFilter;
  texture.magFilter=THREE.LinearFilter;
  return texture;
}

class FrogWizardGame {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#83d1ed');
    this.scene.fog = new THREE.Fog('#b9e2e8',420,980);
    this.camera = new THREE.PerspectiveCamera(48,1,.1,1080);
    this.camera.position.set(0,20,20);
    this.cameraLook = new THREE.Vector3(0,0,-2);
    // Orbit defaults reproduce the existing follow-camera framing.
    this.cameraYaw = 0;
    this.cameraPitch = Math.atan2(6.05,10.25);
    this.cameraDistance = Math.hypot(6.05,10.25);
    this.cameraPointer = null;
    this.cameraLastPointer = null;
    this.cameraSensitivity = .0042;
    this.cameraPitchLimits = { min: THREE.MathUtils.degToRad(14), max: THREE.MathUtils.degToRad(66) };
    this.camera.lookAt(this.cameraLook);
    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0,1,0),-.05);
    this.renderer = new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1,1.25));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = .92;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.glowTexture=createGlowTexture();
    this.spellTrailTexture=createSpellTrailTexture();
    this.spellVFX = new SpellVFX(THREE, this.scene);

    this.clock = new THREE.Timer();
    this.clock.connect(document);
    this.keys = new Set();
    this.props = [];
    this.obstacles = [];
    this.effects = [];
    this.debris = [];
    this.stroke = [];
    this.strokeWorldPoints = [];
    this.strokeLayers = [];
    this.strokeTip = null;
    this.strokeDirty = false;
    this.strokeCapacity = 128;
    this.spellPointer = null;
    this.cameraPointer = null;
    this.cameraLastPointer = null;
    this.movePointer = null;
    this.moveOrigin = null;
    this.touchMove = new THREE.Vector2();
    this.playerMove = new THREE.Vector2();
    this.propsDestroyed = 0;
    this.castCount = 0;
    this.lastSpell = 'No spell cast yet';
    this.worldTime = 0;
    this.timeScale = 1;
    this.restore = null;
    this.buildLighting();
    this.buildArena();
    this.worldStreamer = new WorldStreamer(this.scene);
    this.buildAimPreview();
    this.buildPlayer();
    this.worldStreamer.update(this.player.position.x,this.player.position.z);
    this.player.position.y=this.worldStreamer.getHeightAt(this.player.position.x,this.player.position.z)+.09;
    this.worldHudElapsed=0;
    this.bindInput();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.resize();
    this.updateHud();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  buildLighting() { buildArtLighting(this); }

  buildArena() { buildArtArena(this); }

  buildAimPreview() {
    this.aimPreview = new THREE.Group();
    this.aimPreview.name = 'SpellAimPreview';

    const outer = new THREE.Mesh(
      new THREE.TorusGeometry(.68, .035, 8, 48),
      new THREE.MeshBasicMaterial({
        color: '#bdf4ff',
        transparent: true,
        opacity: .9,
        depthWrite: false,
        toneMapped: false
      })
    );
    outer.rotation.x = Math.PI / 2;

    const inner = new THREE.Mesh(
      new THREE.TorusGeometry(.31, .022, 6, 40),
      new THREE.MeshBasicMaterial({
        color: '#78dcff',
        transparent: true,
        opacity: .95,
        depthWrite: false,
        toneMapped: false
      })
    );
    inner.rotation.x = Math.PI / 2;

    const center = new THREE.Mesh(
      new THREE.SphereGeometry(.065, 12, 8),
      new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false })
    );
    center.position.y = .075;

    const groundGlow = new THREE.Mesh(
      new THREE.CircleGeometry(.82, 40),
      new THREE.MeshBasicMaterial({
        color: '#72dfff',
        transparent: true,
        opacity: .1,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false
      })
    );
    groundGlow.rotation.x = -Math.PI / 2;
    groundGlow.position.y = .012;

    this.aimPreview.add(groundGlow, outer, inner, center);
    this.aimPreview.visible = false;
    this.scene.add(this.aimPreview);
  }

  updateAimPreview(stroke = this.stroke) {
    if (!this.aimPreview) return;
    const screenPoint = gestureAimScreenPoint(stroke);
    if (!screenPoint) {
      this.aimPreview.visible = false;
      return;
    }

    const target = this.screenToWorld(screenPoint);
    const pulse = 1 + Math.sin(this.worldTime * 5.5) * .035;
    this.aimPreview.position.set(target.x, target.y + .025, target.z);
    this.aimPreview.scale.setScalar(pulse);
    this.aimPreview.visible = true;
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
    const propState={group,body,mat,type,baseColor:palette[type],restoreColor:({crate:'#956342',barrel:'#70452f',vase:'#a66f70',stone:'#686b7a'})[type],height,hp,radius:Math.max(.38,width*.58),velocity:new THREE.Vector2(),spin:rand(-.2,.2),frozen:0,burning:null,burnVisuals:[],destroyed:false};
    this.props.push(propState);this.obstacles.push(propState);
  }

  buildPlayer() {
    this.player = new THREE.Group();
    this.player.name = 'MainCharacterPlayer';
    this.player.position.set(0, 0, 5.2);
    this.scene.add(this.player);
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

    this.loadMainCharacterModel();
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
      const key = e.key.toLowerCase();
      if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(key)) e.preventDefault();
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
      if (this.spellPointer !== null) this.cancelGesture('blur');
    });

    this.canvas.addEventListener('contextmenu', e => e.preventDefault());
    this.canvas.addEventListener('pointerdown', e => {
      // Hold the right mouse button and drag to orbit around Frog Wizard.
      // Pointer capture keeps camera control stable when the cursor leaves the canvas.
      if (e.pointerType === 'mouse' && e.button === 2) {
        this.cameraPointer = e.pointerId;
        this.cameraLastPointer = { x: e.clientX, y: e.clientY };
        this.canvas.classList.add('camera-orbiting');
        this.canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      if (e.pointerType === 'touch' && x < rect.width * .32 && this.movePointer === null) {
        this.movePointer = e.pointerId;
        this.moveOrigin = { x: e.clientX, y: e.clientY };
        this.touchMove.set(0,0);
        this.canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }
      if (this.spellPointer === null) {
        this.spellPointer = e.pointerId;
        this.stroke = [{ x: e.clientX, y: e.clientY }];
        this.strokeWorldPoints = [];
        this.strokeDirty = true;
        this.canvas.classList.add('drawing-spell');
        this.timeScale = .15;
        this.restore = null;
        this.status('Time slowed · draw your glyph around the target');
        this.canvas.setPointerCapture(e.pointerId);
        e.preventDefault();
      }
    });

    this.canvas.addEventListener('pointermove', e => {
      if (e.pointerId === this.cameraPointer && this.cameraLastPointer) {
        const deltaX = e.clientX - this.cameraLastPointer.x;
        const deltaY = e.clientY - this.cameraLastPointer.y;
        this.cameraYaw -= deltaX * this.cameraSensitivity;
        // Keep yaw numerically bounded after long orbit sessions.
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
        const radius = Math.max(50, Math.min(rect.width,rect.height) * .13);
        this.touchMove.set(
          clamp((e.clientX-this.moveOrigin.x)/radius,-1,1),
          clamp((e.clientY-this.moveOrigin.y)/radius,-1,1)
        );
        return;
      }
      if (e.pointerId === this.spellPointer) {
        const minDistance = e.pointerType === 'mouse' ? 1.1
          : e.pointerType === 'pen' ? .9
          : 1.8;
        if (appendGestureEventPoints(this.stroke, e, { minDistance }) > 0) {
          // Coalesce visual work to the next render frame instead of rebuilding
          // the 3D trail for every hardware pointer event.
          this.strokeDirty = true;
        }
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

      if (e.pointerId === this.spellPointer) {
        const termination = gestureTerminationForEvent(e.type);
        if (termination === 'complete') {
          // pointerup can carry the last few pixels after the last pointermove.
          if (appendGestureEventPoints(this.stroke, e, { minDistance: .1, forceFinal: true }) > 0) {
            this.strokeDirty = true;
          }
          // Flush the final position before completeGesture clears the trail.
          this.drawStroke();
          this.completeGesture();
        } else if (termination === 'cancel') {
          this.cancelGesture(e.type);
        }
      }
    };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
    this.canvas.addEventListener('lostpointercapture', release);
  }

  resize() {
    const r=this.canvas.parentElement.getBoundingClientRect(),w=Math.max(320,r.width),h=Math.max(260,r.height);
    this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.renderer.setSize(w,h,false);
  }

  screenToWorld(p) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((p.x - r.left) / r.width) * 2 - 1,
      -(((p.y - r.top) / r.height) * 2 - 1)
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    // Intersect the camera ray with the terrain's estimated height, then
    // refine the height a few times. This stays allocation-light and avoids
    // raycasting every streamed terrain triangle while aiming on slopes.
    const playerY = this.player?.position.y || 0;
    let terrainY = playerY - .05;
    const hit = new THREE.Vector3();

    for (let iteration = 0; iteration < 3; iteration++) {
      this.groundPlane.constant = -terrainY;
      if (!this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
        return new THREE.Vector3(
          this.player.position.x,
          playerY + .12,
          this.player.position.z
        );
      }
      const sampledHeight = this.worldStreamer.getHeightAt(hit.x, hit.z);
      if (!Number.isFinite(sampledHeight)) {
        return new THREE.Vector3(
          this.player.position.x,
          playerY + .12,
          this.player.position.z
        );
      }
      terrainY = sampledHeight;
    }

    hit.y = this.worldStreamer.getHeightAt(hit.x, hit.z) + .12;
    return hit;
  }

  createStrokeGeometry(capacity) {
    const geometry = new THREE.BufferGeometry();
    const positions = new THREE.BufferAttribute(new Float32Array(capacity * 2 * 3), 3);
    positions.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', positions);

    // Every centerline point contributes two ribbon vertices. The index buffer
    // is allocated once per capacity and reused for all subsequent frames.
    const indices = new Uint32Array(Math.max(0, capacity - 1) * 6);
    for (let index = 0; index < capacity - 1; index++) {
      const a = index * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      const offset = index * 6;
      indices[offset] = a;
      indices[offset + 1] = b;
      indices[offset + 2] = c;
      indices[offset + 3] = b;
      indices[offset + 4] = d;
      indices[offset + 5] = c;
    }
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    return geometry;
  }

  createStrokeLayer(color, opacity, halfWidth, heightOffset) {
    const mesh = new THREE.Mesh(
      this.createStrokeGeometry(this.strokeCapacity),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false
      })
    );
    mesh.name = 'SpellGestureTrail';
    mesh.frustumCulled = false;
    mesh.renderOrder = 12;
    this.scene.add(mesh);
    return { mesh, halfWidth, heightOffset };
  }

  ensureStrokeVisuals() {
    if (this.strokeLayers.length) return;
    this.strokeCapacity = Math.max(128, this.strokeCapacity || 0);
    this.strokeLayers = [
      this.createStrokeLayer('#38caff', .2, .115, .002),
      this.createStrokeLayer('#75e4ff', .48, .058, .018),
      this.createStrokeLayer('#f5fdff', .94, .022, .034)
    ];

    this.strokeTip = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.spellTrailTexture,
      color: '#a8edff',
      transparent: true,
      opacity: .98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    }));
    this.strokeTip.name = 'SpellGestureTrailTip';
    this.strokeTip.renderOrder = 13;
    this.scene.add(this.strokeTip);
  }

  ensureStrokeCapacity(pointCount) {
    if (pointCount <= this.strokeCapacity) return;
    const nextCapacity = Math.max(pointCount, this.strokeCapacity * 2);
    for (const layer of this.strokeLayers) {
      const previous = layer.mesh.geometry;
      layer.mesh.geometry = this.createStrokeGeometry(nextCapacity);
      previous.dispose();
    }
    this.strokeCapacity = nextCapacity;
  }

  drawStroke() {
    if (!this.stroke.length) return;

    // Project each raw input sample once. The recognizer keeps the original
    // screen-space points; smoothing is confined to the rendered trail.
    for (let index = this.strokeWorldPoints.length; index < this.stroke.length; index++) {
      this.strokeWorldPoints.push(this.screenToWorld(this.stroke[index]));
    }

    const smoothPoints = smoothSpellPath(this.strokeWorldPoints, 3);
    if (!smoothPoints.length) return;
    this.ensureStrokeVisuals();
    this.ensureStrokeCapacity(smoothPoints.length);

    for (const layer of this.strokeLayers) {
      const geometry = layer.mesh.geometry;
      const positions = geometry.getAttribute('position');
      writeSpellRibbonVertices(
        smoothPoints,
        positions.array,
        layer.halfWidth,
        layer.heightOffset
      );
      positions.needsUpdate = true;
      geometry.setDrawRange(0, Math.max(0, (smoothPoints.length - 1) * 6));
    }

    if (this.strokeTip) {
      const tip = smoothPoints.at(-1);
      this.strokeTip.position.set(tip.x, tip.y + .09, tip.z);
      const pulse = .33 + Math.sin(this.worldTime * 10) * .035;
      this.strokeTip.scale.set(pulse, pulse, 1);
    }
    this.updateAimPreview();
  }

  clearGestureStroke() {
    for (const layer of this.strokeLayers) {
      this.scene.remove(layer.mesh);
      layer.mesh.geometry.dispose();
      layer.mesh.material.dispose();
    }
    this.strokeLayers = [];
    if (this.strokeTip) {
      this.scene.remove(this.strokeTip);
      this.strokeTip.material.dispose();
      this.strokeTip = null;
    }
    this.stroke = [];
    this.strokeWorldPoints = [];
    this.strokeDirty = false;
    this.canvas.classList.remove('drawing-spell');
    this.strokeCapacity = 128;
    if (this.aimPreview) this.aimPreview.visible = false;
  }

  completeGesture() {
    if (this.spellPointer === null) return false;
    this.spellPointer = null;

    const stroke = this.stroke;
    const result = recognizeGesture(stroke);
    const aimPoint = gestureAimScreenPoint(stroke);
    const target = aimPoint
      ? this.screenToWorld(aimPoint)
      : this.player.position.clone();

    if (result) {
      this.cast(result.spell, target, result.confidence);
    } else {
      this.lastSpell = 'Unrecognized glyph';
      this.status('The glyph slipped. Draw one clear, continuous stroke.');
      this.updateHud();
    }

    this.clearGestureStroke();
    this.restore = { from: this.timeScale, elapsed: 0, duration: .25 };
    return true;
  }

  cancelGesture(reason = 'cancelled') {
    const active = this.spellPointer !== null || this.stroke.length > 0 || this.strokeLayers.length > 0 || this.strokeTip !== null;
    if (!active) return false;

    this.spellPointer = null;
    this.clearGestureStroke();
    this.timeScale = 1;
    this.restore = null;
    this.status(reason === 'blur'
      ? 'Spell drawing cancelled · focus lost'
      : 'Spell drawing cancelled');
    return true;
  }

  cast(spell,target,confidence) {
    this.playFrogAnimation('Cast',{once:true,fade:.13});
    this.castCount++;this.lastSpell=SPELLS[spell].name;this.status(this.lastSpell+' cast · '+Math.round(confidence*100)+'% match');this.updateHud();
    if(spell==='Fireball'){
      const orb=createFireballVisual(THREE,this.glowTexture);
      const start=new THREE.Vector3(this.player.position.x,this.player.position.y+.95,this.player.position.z);
      const end=new THREE.Vector3(target.x,target.y+.55,target.z);
      const travel=end.clone().sub(start);
      if(travel.lengthSq()<1e-6)travel.set(0,0,1);
      orb.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),travel.normalize());
      this.scene.add(orb);
      const trail = this.spellVFX.createFireTrail(start);
      this.effects.push({kind:'fire',object:orb,start,target:end,impactTarget:target.clone(),trail,age:0,duration:.46});
    }else if(spell==='Thunderbolt'){
      const a=new THREE.Vector3(this.player.position.x,this.player.position.y+.8,this.player.position.z),b=new THREE.Vector3(target.x,target.y+.55,target.z);
      this.addLightning(a,b);
      this.spellVFX.emit('Thunderbolt', new THREE.Vector3(target.x,target.y+.22,target.z));
      this.damageLine(a,b);
    }else if(spell==='Frost'){
      this.castFrost(target);
    }else if(spell==='Gravity'){
      const center=new THREE.Vector2(target.x,target.z);
      this.spellVFX.emit('Gravity', new THREE.Vector3(target.x,target.y+.06,target.z));
      const ring=this.ring(target,'#b995ff');
      const echo=this.ring(target,'#e4d7ff');echo.position.y=target.y+.16;
      this.effects.push({kind:'ring',object:echo,age:0,duration:1.15,scale:4.7});
      this.effects.push({kind:'gravity',object:ring,center,age:0,duration:1.15});
    }else if(spell==='Chaos')this.radial(spell,target,3.8,2.4,'#ff9ccc',17,0);
  }

  castFrost(target){
    this.radial('Frost',target,3.25,.25,'#91dcff',0,1.4);
    const material=new THREE.MeshStandardMaterial({color:'#c6f4ff',emissive:'#69c8e8',emissiveIntensity:.5,roughness:.2,metalness:.18,transparent:true,opacity:.92});
    for(let i=0;i<9;i++){
      const a=i*Math.PI*2/9,r=rand(.8,2.7),shard=new THREE.Mesh(new THREE.OctahedronGeometry(rand(.14,.25),0),material.clone());
      const shardX=target.x+Math.cos(a)*r,shardZ=target.z+Math.sin(a)*r;
      shard.position.set(shardX,this.worldStreamer.getHeightAt(shardX,shardZ)+rand(.65,1.25),shardZ);
      shard.rotation.set(rand(0,Math.PI),rand(0,Math.PI),rand(0,Math.PI));this.scene.add(shard);
      this.debris.push({object:shard,v:new THREE.Vector3(Math.cos(a)*rand(.15,.55),rand(1.4,2.8),Math.sin(a)*rand(.15,.55)),age:0,duration:rand(.8,1.35),gravity:1.7});
    }
  }

  addLightning(start,end){
    const points=[start.clone()];
    const count=21;
    for(let i=1;i<count;i++){
      const t=i/count,p=start.clone().lerp(end,t);
      p.x+=rand(-.55,.55);p.z+=rand(-.55,.55);p.y+=Math.sin(t*Math.PI)*rand(.15,.9);points.push(p);
    }
    points.push(end.clone());
    this.lineEffect(points,'#53cfff',.38,.095,.24);
    this.lineEffect(points,'#fffdf0',.3,.026,.98);
    [3,7,11,15,18].forEach((at,index)=>{
      const origin=points[at];
      const angle=index*Math.PI*.72+rand(-.2,.2);
      const branchEnd=origin.clone().add(new THREE.Vector3(
        Math.cos(angle)*rand(.65,1.25),
        rand(-.12,.42),
        Math.sin(angle)*rand(.65,1.25)
      ));
      const branchMid=origin.clone().lerp(branchEnd,.48).add(new THREE.Vector3(rand(-.2,.2),.12,rand(-.2,.2)));
      const branchPoints=[origin,branchMid,branchEnd];
      this.lineEffect(branchPoints,'#64ddff',.3,.048,.3);
      this.lineEffect(branchPoints,'#fff6d8',.24,.014,.85);
    });
  }

  ring(p,color) {const m=new THREE.Mesh(new THREE.TorusGeometry(.75,.065,8,64),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.95,depthWrite:false}));m.rotation.x=Math.PI/2;m.position.set(p.x,p.y+.1,p.z);this.scene.add(m);return m;}
  lineEffect(points,color,duration,radius=.022,opacity=.95){
    if(!Array.isArray(points)||points.length<2)return null;
    const curve=new THREE.CatmullRomCurve3(points,false,'centripetal',.35);
    const geometry=new THREE.TubeGeometry(curve,Math.max(20,(points.length-1)*5),radius,6,false);
    const material=new THREE.MeshBasicMaterial({
      color,transparent:true,opacity,blending:THREE.AdditiveBlending,
      depthWrite:false,toneMapped:false
    });
    const object=new THREE.Mesh(geometry,material);
    object.frustumCulled=false;
    this.scene.add(object);
    this.effects.push({kind:'line',object,age:0,duration,baseOpacity:opacity});
    return object;
  }
  radial(spell,target,radius,damage,color,impulse,freeze){
    const ring=this.ring(target,color);
    this.effects.push({kind:'ring',object:ring,age:0,duration:.58,scale:radius*1.28});
    this.spellVFX.emit(spell,new THREE.Vector3(target.x,target.y+.12,target.z));
    this.props.forEach(p=>{if(!p.destroyed&&dist(p.group.position,{x:target.x,z:target.z})<=radius){this.hitProp(p,spell,target,damage,impulse);if(freeze)this.freezeProp(p,freeze);}});
  }
  damageLine(a,b){
    const ab=new THREE.Vector2(b.x-a.x,b.z-a.z);
    const dTo=p=>{const ap=new THREE.Vector2(p.x-a.x,p.z-a.z),t=clamp(ap.dot(ab)/Math.max(ab.lengthSq(),1e-4),0,1);return new THREE.Vector2(p.x,p.z).distanceTo(new THREE.Vector2(a.x,a.z).addScaledVector(ab,t));};
    this.props.forEach(p=>{if(!p.destroyed&&dTo(p.group.position)<.95)this.hitProp(p,'Thunderbolt',a,1.1,7);});
  }
  hitProp(p,spell,center,damage,impulse){
    const dir=new THREE.Vector2(p.group.position.x-center.x,p.group.position.z-center.z);if(dir.lengthSq()<.001)dir.set(rand(-1,1),rand(-1,1));dir.normalize();
    if(spell==='Gravity')dir.multiplyScalar(-1);p.velocity.addScaledVector(dir,impulse*.16);p.spin+=rand(-1,1)*Math.max(.3,impulse*.05);p.hp-=damage;
    if(spell==='Frost')this.freezeProp(p,1.35);if(p.hp<=0)this.shatter(p,dir);
  }
  igniteFlammableProps(center) {
    this.props.forEach(prop => {
      if (prop.destroyed || !isFireballCombustible(prop.type)) return;
      if (dist(prop.group.position, center) <= FIREBALL_BURN.ignitionRadius) {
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

    // Fire melts an existing frost status before taking hold.
    prop.frozen = 0;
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

  freezeProp(p,t){
    if (p.burning) this.extinguishProp(p);
    p.frozen=t;
    p.mat.color.set('#83d8ff');
    p.mat.emissive.set('#245d82');
    p.mat.emissiveIntensity=.45;
  }
  shatter(p,dir){
    p.destroyed=true;this.propsDestroyed+=1;const pos=p.group.position.clone(),color=p.mat.color.clone();this.scene.remove(p.group);disposeObjectTree(p.group);
    for(let i=0;i<8;i++){const size=rand(.08,.2),o=new THREE.Mesh(new THREE.BoxGeometry(size,size,size),new THREE.MeshStandardMaterial({color}));o.position.set(pos.x+rand(-.28,.28),rand(.25,.9),pos.z+rand(-.28,.28));o.rotation.set(rand(0,Math.PI),rand(0,Math.PI),rand(0,Math.PI));this.scene.add(o);this.debris.push({object:o,v:new THREE.Vector3(dir.x*rand(1.5,3.8)+rand(-1,1),rand(1,3),dir.y*rand(1.5,3.8)+rand(-1,1)),age:0,duration:1.5});}
    this.burst(new THREE.Vector3(pos.x,.4,pos.z),'#d0a47b',8,1.2);
    this.updateHud();
    this.status(this.propsDestroyed>=this.props.length?'The clearing is yours. Every object is shattered.':'Object shattered · '+this.propsDestroyed+'/'+this.props.length);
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
    if (count) count.textContent = String(this.castCount).padStart(2, '0');
  }
  updateWorldReadout() {
    const position=document.getElementById('world-position');
    const range=document.getElementById('world-range');
    if(!position||!range||!this.player)return;
    const x=Math.round(this.player.position.x);
    const z=Math.round(this.player.position.z);
    const distance=Math.hypot(this.player.position.x,this.player.position.z);
    position.textContent='X '+x.toLocaleString('en-US')+' m  ·  Z '+z.toLocaleString('en-US')+' m';
    range.textContent=(distance/1000).toFixed(2)+' km / 30.00 km radius';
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
    const targetSpeed=this.keys.has('shift')?7:5.2;
    this.playerMove.lerp(m.multiplyScalar(targetSpeed),1-Math.exp(-dt*12));

    // The world uses metric coordinates: 1 unit = 1 metre, with a circular 30 km radius.
    let nextX=this.player.position.x+this.playerMove.x*dt;
    let nextZ=this.player.position.z+this.playerMove.y*dt;
    const maxRadius=WORLD_RADIUS_METERS-(this.playerCollisionRadius||.5);
    const proposedRadius=Math.hypot(nextX,nextZ);
    if(proposedRadius>maxRadius){
      const scale=maxRadius/proposedRadius;
      nextX*=scale;nextZ*=scale;
      const nx=nextX/maxRadius,nz=nextZ/maxRadius;
      const outward=this.playerMove.x*nx+this.playerMove.y*nz;
      if(outward>0){
        this.playerMove.x-=nx*outward;
        this.playerMove.y-=nz*outward;
      }
    }
    this.player.position.x=nextX;
    this.player.position.z=nextZ;

    const nearbyWorldTrees=this.worldStreamer.getNearbyColliders(nextX,nextZ,18);
    for(const obstacle of [...this.obstacles,...nearbyWorldTrees]){
      if(obstacle.destroyed)continue;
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

    const finalRadius=Math.hypot(this.player.position.x,this.player.position.z);
    if(finalRadius>maxRadius){
      const scale=maxRadius/finalRadius;
      this.player.position.x*=scale;
      this.player.position.z*=scale;
    }
    this.worldStreamer.update(this.player.position.x,this.player.position.z);
    this.player.position.y=this.worldStreamer.getHeightAt(this.player.position.x,this.player.position.z)+.09;
    if (this.characterRoot) {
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

      if (prop.burning) {
        this.updateBurningProp(prop, dt);
        if (prop.destroyed) return;
      }

      if (prop.frozen > 0) {
        prop.frozen = Math.max(0, prop.frozen - dt);
        if (!prop.frozen) {
          prop.mat.color.set(prop.restoreColor);
          prop.mat.emissive.set('#000000');
          prop.mat.emissiveIntensity = 0;
        }
        return;
      }

      prop.group.position.x += prop.velocity.x * dt;
      prop.group.position.z += prop.velocity.y * dt;
      prop.group.rotation.y += prop.spin * dt;
      prop.velocity.multiplyScalar(Math.exp(-dt * 1.55));
      prop.spin *= Math.exp(-dt * 1.6);

      if (Math.abs(prop.group.position.x) > 12.2) {
        prop.group.position.x = clamp(prop.group.position.x, -12.2, 12.2);
        prop.velocity.x *= -.42;
      }
      if (Math.abs(prop.group.position.z) > 6.7) {
        prop.group.position.z = clamp(prop.group.position.z, -6.7, 6.7);
        prop.velocity.y *= -.42;
      }
    });
  }
  updateEffects(dt){
    for(let i=this.effects.length-1;i>=0;i--){const e=this.effects[i];e.age+=dt;const t=clamp(e.age/e.duration,0,1);
      if(e.kind==='fire'){
        // A quick ease-out and a modest arc make the projectile feel launched,
        // rather than linearly slid from the wizard to the target.
        const travel = 1 - Math.pow(1 - t, 3);
        e.object.position.copy(e.start).lerp(e.target, travel);
        e.object.position.y += Math.sin(Math.PI * t) * .28;
        updateFireballVisual(THREE,e.object,e.age);
        e.trail?.setPosition(e.object.position);
        if(t>=1){
          const impact=e.impactTarget||e.target;
          e.trail?.finish();
          this.radial('Fireball',impact,FIREBALL_BURN.blastRadius,FIREBALL_BURN.explosionDamage,'#ff875a',FIREBALL_BURN.explosionImpulse,0);
          this.igniteFlammableProps(impact);
          this.scene.remove(e.object);
          this.disposeEffectObject(e.object);
          this.effects.splice(i,1);
          continue;
        }
      }
      if(e.kind==='ring'){e.object.scale.setScalar(.6+t*e.scale);e.object.material.opacity=1-t;}
      if(e.kind==='gravity'){e.object.scale.setScalar(.8+t*4.2);e.object.rotation.y+=dt*2.7;e.object.material.opacity=.95-t*.5;
        this.props.forEach(p=>{if(p.destroyed||p.frozen>0)return;const d=new THREE.Vector2(e.center.x-p.group.position.x,e.center.y-p.group.position.z),r=Math.max(.45,d.length());if(r<5.4&&r>.001)p.velocity.addScaledVector(d.normalize(),dt*4.8/r);});
      }
      if(e.kind==='line')e.object.material.opacity=(e.baseOpacity ?? 1)*(1-t);
      if(t>=1){this.scene.remove(e.object);this.disposeEffectObject(e.object);this.effects.splice(i,1);}
    }
    for(let i=this.debris.length-1;i>=0;i--){
      const p=this.debris[i];p.age+=dt;p.v.y-=(p.gravity||5)*dt;p.object.position.addScaledVector(p.v,dt);
      p.object.rotation.x+=dt*3;p.object.rotation.z+=dt*4;
      const life=clamp(1-p.age/p.duration,0,1);p.object.scale.setScalar(Math.max(.01,life));
      if(p.object.material?.transparent)p.object.material.opacity=life;
      if(p.age>=p.duration){this.scene.remove(p.object);this.disposeEffectObject(p.object);this.debris.splice(i,1);}
    }
  }

  updateCamera(realDt){if(this.frogMixer)this.frogMixer.update(realDt*this.timeScale);animateWorld(this,realDt);}

  frame(){
    // Preserve elapsed time on low-refresh devices while keeping simulation
    // steps small enough for stable movement, impacts, and particle updates.
    this.clock.update();
    const frameDelta=Math.min(this.clock.getDelta(),.25);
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
      this.spellVFX.update(dt);
    }
    this.updateCamera(frameDelta);
    if (this.strokeDirty && this.spellPointer !== null) {
      this.strokeDirty = false;
      this.drawStroke();
    }
    if (this.strokeTip) {
      const pulse = .33 + Math.sin(this.worldTime * 10) * .035;
      this.strokeTip.scale.set(pulse, pulse, 1);
    }
    this.worldHudElapsed+=frameDelta;
    if(this.worldHudElapsed>=.2){this.worldHudElapsed=0;this.updateWorldReadout();}
    this.renderer.render(this.scene,this.camera);
    if (this.loadingCompletionPending && this.frogModel && this.frogRoot?.parent === this.player) {
      this.loadingCompletionPending = false;
      this.modelLoadState = 'ready';
      document.getElementById('loading-screen')?.classList.add('loaded');
    }
  }
  dispose(){
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.clock.dispose();
    this.glowTexture.dispose();
    this.spellTrailTexture.dispose();
    this.spellVFX.dispose();
    this.clearGestureStroke();
    this.worldStreamer?.dispose();
    if (this.aimPreview) disposeObjectTree(this.aimPreview);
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
        z: game.player.position.z,
        animation: game.frogCurrentName,
        character: game.characterRoot?.name || null,
        model: game.frogModel?.name || 'NewWizardLoadingPlaceholder'
      },
      camera: { yaw: game.cameraYaw, pitch: game.cameraPitch, orbiting: game.cameraPointer !== null },
      props: { destroyed: game.propsDestroyed, total: game.props.length },
      loading: game.modelLoadState,
      world: {
        time: game.worldTime,
        timeScale: game.timeScale,
        casts: game.castCount,
        radiusMeters: WORLD_RADIUS_METERS,
        metersPerUnit: 1,
        loadedChunks: game.worldStreamer.loadedChunkCount,
        position: { x: game.player.position.x, z: game.player.position.z }
      }
    });
  }
  window.addEventListener('beforeunload',()=>game.dispose(),{once:true});
  document.getElementById('fullscreen-button').addEventListener('click',()=>{const el=document.getElementById('game-shell');if(!document.fullscreenElement)el.requestFullscreen?.();else document.exitFullscreen?.();});
  document.getElementById('loading-retry').addEventListener('click',()=>game.loadMainCharacterModel());
}
boot();

