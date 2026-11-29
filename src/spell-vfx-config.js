const freezePreset = preset => Object.freeze({
  ...preset,
  life: Object.freeze([...preset.life]),
  speed: Object.freeze([...preset.speed]),
  size: Object.freeze([...preset.size]),
  colors: Object.freeze([...preset.colors]),
  ...(preset.force ? { force: Object.freeze([...preset.force]) } : {}),
  ...(preset.orbit ? { orbit: Object.freeze([...preset.orbit]) } : {}),
  ...(preset.orbitAxis ? { orbitAxis: Object.freeze([...preset.orbitAxis]) } : {})
});

export const SPELL_VFX_PRESETS = Object.freeze({
  Fireball: freezePreset({
    mode: 'burst',
    count: 108,
    life: [.52, 1.28],
    speed: [3.8, 9.2],
    size: [.12, .36],
    colors: ['#fff9d6', '#ffd06b', '#ff8a32', '#e93c19'],
    force: [0, 2.8, 0],
    turbulence: true
  }),
  FireballSmoke: freezePreset({
    mode: 'burst',
    count: 36,
    life: [1.2, 2.2],
    speed: [.35, 1.25],
    size: [.28, .72],
    colors: ['#9b795f', '#715a49', '#514338'],
    force: [0, .85, 0],
    turbulence: true,
    blending: 'normal'
  })
});

export const FIREBALL_TRAIL_PRESET = Object.freeze({
  duration: 5,
  emissionRate: 40,
  emissionDistance: 14,
  life: Object.freeze([.22, .52]),
  speed: Object.freeze([.35, 1.8]),
  size: Object.freeze([.11, .25]),
  colors: Object.freeze(['#fff4c2', '#ffb35b', '#ff6935']),
  force: Object.freeze([0, .68, 0]),
  turbulence: true
});

export const FIREBALL_SMOKE_TRAIL_PRESET = Object.freeze({
  duration: 5,
  emissionRate: 8,
  emissionDistance: 12,
  life: Object.freeze([0.55, 0.95]),
  speed: Object.freeze([0.08, 0.32]),
  size: Object.freeze([0.055, 0.14]),
  colors: Object.freeze(['#9e7a63', '#80634f', '#615044']),
  force: Object.freeze([0, 0.18, 0]),
  turbulence: true,
  blending: 'normal'
});
