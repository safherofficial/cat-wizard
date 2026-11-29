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
    count: 40,
    life: [1.4, 2.6],
    speed: [.45, 1.65],
    size: [.42, 1.05],
    colors: ['#aa8064', '#70584a', '#41362f'],
    force: [0, 1.05, 0],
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
  emissionRate: 14,
  emissionDistance: 9,
  life: Object.freeze([0.72, 1.35]),
  speed: Object.freeze([0.12, 0.62]),
  size: Object.freeze([0.16, 0.42]),
  colors: Object.freeze(['#b28a70', '#806653', '#57483d']),
  force: Object.freeze([0, 0.34, 0]),
  turbulence: true,
  blending: 'normal'
});
