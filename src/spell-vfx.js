import {
  BatchedRenderer,
  ParticleSystem,
  PointEmitter,
  ConstantValue,
  IntervalValue,
  ConstantColor,
  SizeOverLife,
  PiecewiseBezier,
  Bezier,
  ColorOverLife,
  Gradient,
  ApplyForce,
  TurbulenceField,
  RotationOverLife,
  RenderMode
} from 'three.quarks';
import { SPELL_VFX_PRESETS, FIREBALL_TRAIL_PRESET, FIREBALL_SMOKE_TRAIL_PRESET } from './spell-vfx-config.js';

function createParticleTexture(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create the procedural spell particle texture.');

  // Keep the particle mask neutral so each spell preset controls its own colour.
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(.18, 'rgba(255,255,255,.92)');
  gradient.addColorStop(.42, 'rgba(255,255,255,.42)');
  gradient.addColorStop(.72, 'rgba(255,255,255,.09)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

function createSmokeTexture(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create the procedural smoke texture.');

  // Overlapping soft lobes break the circular sprite silhouette without
  // requiring a second shader or any per-frame texture work.
  const lobes = [
    [62, 64, 61, 0.46],
    [40, 48, 36, 0.22],
    [83, 47, 34, 0.20],
    [79, 82, 39, 0.18],
    [43, 82, 31, 0.15]
  ];
  for (const [x, y, radius, strength] of lobes) {
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(255,255,255,${strength})`);
    gradient.addColorStop(0.38, `rgba(255,255,255,${strength * 0.62})`);
    gradient.addColorStop(0.76, `rgba(255,255,255,${strength * 0.16})`);
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

function gradientFor(THREE, colors) {
  const colorStops = colors.map((hex, index) => {
    const color = new THREE.Color(hex);
    return [new THREE.Vector3(color.r, color.g, color.b), index / (colors.length - 1)];
  });
  return new Gradient(colorStops, [[1, 0], [.94, .68], [0, 1]]);
}

function particleBehaviors(THREE, preset) {
  const behaviors = [
    new SizeOverLife(new PiecewiseBezier([[new Bezier(.14, 1.18, .78, 0), 0]])),
    new ColorOverLife(gradientFor(THREE, preset.colors)),
    new RotationOverLife(new IntervalValue(-4.2, 4.2))
  ];

  if (preset.force) {
    behaviors.push(
      new ApplyForce(
        new THREE.Vector3(...preset.force),
        new ConstantValue(1)
      )
    );
  }
  if (preset.turbulence) {
    behaviors.push(
      new TurbulenceField(
        new THREE.Vector3(2.2, 2.2, 2.2),
        2,
        new THREE.Vector3(.65, 1.15, .65),
        new THREE.Vector3(.2, .27, .2)
      )
    );
  }
  return behaviors;
}

export class SpellVFX {
  constructor(THREE, scene) {
    this.THREE = THREE;
    this.scene = scene;
    this.renderer = new BatchedRenderer();
    this.renderer.name = 'FrogWizardSpellParticleBatch';
    this.scene.add(this.renderer);
    this.systems = new Set();
    this.texture = createParticleTexture(THREE);
    this.smokeTexture = createSmokeTexture(THREE);
    this.material = new THREE.MeshBasicMaterial({
      map: this.texture,
      color: '#ffffff',
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide
    });
    this.smokeMaterial = new THREE.MeshBasicMaterial({
      map: this.smokeTexture,
      color: '#ffffff',
      transparent: true,
      blending: THREE.NormalBlending,
      opacity: 0.38,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide
    });
  }

  createParticleSystem({ position, preset, trail = false }) {
    const THREE = this.THREE;
    const shape = new PointEmitter();

    const system = new ParticleSystem({
      autoDestroy: true,
      looping: trail,
      duration: trail ? preset.duration : (preset.duration || .045),
      shape,
      startLife: new IntervalValue(preset.life[0], preset.life[1]),
      startSpeed: new IntervalValue(preset.speed[0], preset.speed[1]),
      startSize: new IntervalValue(preset.size[0], preset.size[1]),
      startRotation: new IntervalValue(-Math.PI, Math.PI),
      startColor: new ConstantColor(new THREE.Vector4(1, 1, 1, 1)),
      emissionOverTime: new ConstantValue(
        trail ? preset.emissionRate : 0
      ),
      emissionOverDistance: new ConstantValue(trail ? preset.emissionDistance : 0),
      emissionBursts: !trail && preset.mode === 'burst'
        ? [{
            time: 0,
            count: new ConstantValue(preset.count),
            cycle: 1,
            interval: .01,
            probability: 1
          }]
        : [],
      worldSpace: true,
      material: preset.blending === 'normal' ? this.smokeMaterial : this.material,
      renderMode: RenderMode.BillBoard,
      renderOrder: 14,
      behaviors: particleBehaviors(THREE, preset)
    });

    system.emitter.position.copy(position);
    system.addEventListener('destroy', () => this.systems.delete(system));
    this.scene.add(system.emitter);
    this.renderer.addSystem(system);
    this.systems.add(system);
    system.play();
    return system;
  }

  emit(spell, position) {
    const preset = SPELL_VFX_PRESETS[spell];
    if (!preset || !position?.isVector3) return null;


    return this.createParticleSystem({ position, preset });
  }

  createFireTrail(position) {
    const flameTrail = this.createParticleSystem({
      position,
      preset: FIREBALL_TRAIL_PRESET,
      trail: true
    });
    const smokeTrail = this.createParticleSystem({
      position,
      preset: FIREBALL_SMOKE_TRAIL_PRESET,
      trail: true
    });
    const trails = [flameTrail, smokeTrail];

    return {
      setPosition: next => {
        if (!next?.isVector3) return;
        for (const system of trails) {
          if (system.emitter.parent) system.emitter.position.copy(next);
        }
      },
      finish: () => {
        for (const system of trails) {
          if (system.emitter.parent) system.endEmit();
        }
      }
    };
  }

  update(delta) {
    this.renderer.update(Math.min(Math.max(delta, 0), 0.1));
  }

  dispose() {
    for (const system of [...this.systems]) system.dispose();
    this.systems.clear();

    this.scene.remove(this.renderer);
    this.renderer.traverse(node => {
      node.geometry?.dispose();
      if (node.material) {
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        materials.forEach(material => material.dispose());
      }
    });
    this.material.dispose();
    this.smokeMaterial.dispose();
    this.texture.dispose();
    this.smokeTexture.dispose();
  }
}
