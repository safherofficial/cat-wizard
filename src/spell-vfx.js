import {
  BatchedRenderer,
  ParticleSystem,
  PointEmitter,
  DonutEmitter,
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
  OrbitOverLife,
  RotationOverLife,
  RenderMode
} from 'three.quarks';
import { SPELL_VFX_PRESETS, FIREBALL_TRAIL_PRESET } from './spell-vfx-config.js';

function createParticleTexture(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create the procedural spell particle texture.');

  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(.12, 'rgba(255,255,255,.98)');
  gradient.addColorStop(.32, 'rgba(220,244,255,.58)');
  gradient.addColorStop(.66, 'rgba(127,196,255,.13)');
  gradient.addColorStop(1, 'rgba(75,145,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);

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
  if (preset.mode === 'orbit') {
    behaviors.push(
      new OrbitOverLife(
        new IntervalValue(preset.orbit[0], preset.orbit[1]),
        new THREE.Vector3(...preset.orbitAxis)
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
    this.visuals = [];
    this.texture = createParticleTexture(THREE);
    this.material = new THREE.MeshBasicMaterial({
      map: this.texture,
      color: '#ffffff',
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide
    });
  }

  createParticleSystem({ position, preset, trail = false }) {
    const THREE = this.THREE;
    const shape = preset.mode === 'orbit'
      ? new DonutEmitter({
          radius: .68,
          donutRadius: .1,
          thickness: .85,
          arc: Math.PI * 2
        })
      : new PointEmitter();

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
        trail ? preset.emissionRate : preset.mode === 'orbit' ? preset.rate : 0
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
      material: this.material,
      renderMode: RenderMode.BillBoard,
      renderOrder: 14,
      behaviors: particleBehaviors(THREE, preset)
    });

    system.emitter.position.copy(position);
    if (preset.mode === 'orbit') {
      // Quarks applies OrbitOverLife before the emitter transform. Keep the
      // orbit in local space and rotate the DonutEmitter's XY plane onto the
      // ground, so gravity particles orbit vertically around the spell target.
      system.worldSpace = false;
      system.emitter.rotation.x = Math.PI / 2;
    }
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

    if (spell === 'Gravity') this.createGravityVortex(position);
    if (spell === 'Chaos') this.createChaosSigil(position);

    return this.createParticleSystem({ position, preset });
  }

  createFireTrail(position) {
    const system = this.createParticleSystem({
      position,
      preset: FIREBALL_TRAIL_PRESET,
      trail: true
    });

    return {
      setPosition: next => {
        if (system.emitter.parent && next?.isVector3) {
          system.emitter.position.copy(next);
        }
      },
      finish: () => {
        if (system.emitter.parent) system.endEmit();
      }
    };
  }

  createGravityVortex(position) {
    const THREE = this.THREE;
    const group = new THREE.Group();
    group.name = 'GravitySpellVortex';
    group.position.set(position.x, position.y, position.z);

    const uniforms = {
      uTime: { value: 0 },
      uAlpha: { value: 1 }
    };
    const vortexMaterial = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uAlpha;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float angle = atan(p.y, p.x);
          float spiral = sin(angle * 7.0 - uTime * 6.5 + r * 25.0);
          float ring = exp(-pow((r - 0.49 - spiral * 0.028) * 22.0, 2.0));
          float inner = 1.0 - smoothstep(0.09, 0.24, r);
          float filament = pow(max(0.0, spiral), 8.0) * (1.0 - smoothstep(0.2, 0.86, r));
          float edgeFade = 1.0 - smoothstep(0.74, 1.0, r);
          float alpha = (ring * 0.62 + inner * 0.52 + filament * 0.24) * edgeFade * uAlpha;
          vec3 violet = vec3(0.30, 0.12, 0.78);
          vec3 lavender = vec3(0.78, 0.69, 1.0);
          vec3 color = mix(violet, lavender, clamp(0.35 + spiral * 0.35 + ring * 0.32, 0.0, 1.0));
          gl_FragColor = vec4(color, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    });

    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.35, 72), vortexMaterial);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = .035;
    group.add(disc);

    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(.62, .025, 7, 64),
      new THREE.MeshBasicMaterial({
        color: '#d9c2ff',
        transparent: true,
        opacity: .9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false
      })
    );
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = .065;
    group.add(innerRing);

    const outerRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.04, .014, 6, 72),
      new THREE.MeshBasicMaterial({
        color: '#8f61ff',
        transparent: true,
        opacity: .72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false
      })
    );
    outerRing.rotation.x = Math.PI / 2;
    outerRing.rotation.z = .5;
    outerRing.position.y = .075;
    group.add(outerRing);

    this.scene.add(group);
    this.visuals.push({
      kind: 'gravity',
      group,
      uniforms,
      innerRing,
      outerRing,
      materials: [vortexMaterial, innerRing.material, outerRing.material],
      age: 0,
      duration: 1.12
    });
  }

  createChaosSigil(position) {
    const THREE = this.THREE;
    const group = new THREE.Group();
    group.name = 'ChaosSpellSigil';
    group.position.set(position.x, position.y + .58, position.z);

    const knotMaterial = new THREE.MeshBasicMaterial({
      color: '#ff83d8',
      transparent: true,
      opacity: .96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    });
    const knot = new THREE.Mesh(
      new THREE.TorusKnotGeometry(.76, .024, 108, 7, 2, 3),
      knotMaterial
    );
    group.add(knot);

    const ringMaterial = new THREE.MeshBasicMaterial({
      color: '#8beaff',
      transparent: true,
      opacity: .72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    });
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.02, .012, 6, 72),
      ringMaterial
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);

    const coreMaterial = new THREE.MeshBasicMaterial({
      color: '#fff2bf',
      transparent: true,
      opacity: .82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      wireframe: true,
      toneMapped: false
    });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(.23, 1), coreMaterial);
    group.add(core);

    this.scene.add(group);
    this.visuals.push({
      kind: 'chaos',
      group,
      knot,
      ring,
      core,
      materials: [knotMaterial, ringMaterial, coreMaterial],
      age: 0,
      duration: .92
    });
  }

  update(delta) {
    this.renderer.update(Math.min(Math.max(delta, 0), .1));

    for (let index = this.visuals.length - 1; index >= 0; index--) {
      const visual = this.visuals[index];
      visual.age += delta;
      const progress = Math.min(1, visual.age / visual.duration);
      const fade = 1 - progress;

      if (visual.kind === 'gravity') {
        visual.uniforms.uTime.value += delta * 1.65;
        visual.uniforms.uAlpha.value = fade;
        visual.group.scale.setScalar(.78 + progress * .38);
        visual.group.rotation.y += delta * .42;
        visual.innerRing.rotation.z += delta * 1.9;
        visual.outerRing.rotation.z -= delta * 1.25;
        visual.innerRing.material.opacity = .9 * fade;
        visual.outerRing.material.opacity = .72 * fade;
      } else if (visual.kind === 'chaos') {
        visual.group.rotation.x += delta * 1.7;
        visual.group.rotation.y += delta * 2.3;
        visual.group.rotation.z += delta * .85;
        visual.group.scale.setScalar(.88 + Math.sin(visual.age * 20) * .045 + progress * .24);
        visual.materials.forEach(material => { material.opacity = fade; });
        visual.core.rotation.set(visual.age * 3.2, visual.age * 4.1, visual.age * 2.6);
      }

      if (progress >= 1) {
        this.scene.remove(visual.group);
        visual.group.traverse(node => {
          node.geometry?.dispose();
          if (node.material) {
            const materials = Array.isArray(node.material) ? node.material : [node.material];
            materials.forEach(material => material.dispose());
          }
        });
        this.visuals.splice(index, 1);
      }
    }
  }

  dispose() {
    for (const system of [...this.systems]) system.dispose();
    this.systems.clear();

    for (const visual of this.visuals) {
      this.scene.remove(visual.group);
      visual.group.traverse(node => {
        node.geometry?.dispose();
        if (node.material) {
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          materials.forEach(material => material.dispose());
        }
      });
    }
    this.visuals = [];

    this.scene.remove(this.renderer);
    this.renderer.traverse(node => {
      node.geometry?.dispose();
      if (node.material) {
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        materials.forEach(material => material.dispose());
      }
    });
    this.material.dispose();
    this.texture.dispose();
  }
}
