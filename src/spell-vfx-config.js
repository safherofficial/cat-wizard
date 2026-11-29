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
    count: 28,
    life: [1.0, 1.8],
    speed: [.3, 1.0],
    size: [.22, .56],
    colors: ['#b49a83', '#917a66', '#6f5f50'],
    force: [0, .72, 0],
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
  emissionRate: 4,
  emissionDistance: 16,
  life: Object.freeze([0.45, 0.75]),
  speed: Object.freeze([0.06, 0.22]),
  size: Object.freeze([0.035, 0.09]),
  colors: Object.freeze(['#c0a890', '#a28a74', '#806d5d']),
  force: Object.freeze([0, 0.12, 0]),
  turbulence: true,
  blending: 'normal'
});
