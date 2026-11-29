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
    count: 88,
    life: [.48, 1.08],
    speed: [3.4, 7.6],
    size: [.13, .34],
    colors: ['#fff6bb', '#ffb34f', '#ff532b'],
    force: [0, 2.8, 0],
    turbulence: true
  }),
  Thunderbolt: freezePreset({
    mode: 'burst',
    count: 64,
    life: [.2, .58],
    speed: [6.5, 13],
    size: [.075, .2],
    colors: ['#ffffff', '#fff1a6', '#53d9ff'],
    force: [0, -.45, 0]
  }),
  Frost: freezePreset({
    mode: 'burst',
    count: 76,
    life: [.58, 1.24],
    speed: [2.4, 5.4],
    size: [.1, .28],
    colors: ['#f4ffff', '#9be8ff', '#579fff'],
    force: [0, 1.2, 0],
    turbulence: true
  }),
  Gravity: freezePreset({
    mode: 'orbit',
    rate: 64,
    duration: 1.12,
    life: [.72, 1.25],
    speed: [.12, .72],
    size: [.075, .19],
    colors: ['#f5eaff', '#bd8aff', '#6550dc'],
    orbit: [1.35, 3.65],
    orbitAxis: [0, 0, 1]
  }),
  Chaos: freezePreset({
    mode: 'burst',
    count: 92,
    life: [.5, 1.28],
    speed: [3.2, 8.2],
    size: [.11, .3],
    colors: ['#fff2a6', '#ff78d0', '#8cecff'],
    force: [0, .85, 0],
    turbulence: true
  })
});

export const FIREBALL_TRAIL_PRESET = Object.freeze({
  duration: 5,
  emissionRate: 34,
  emissionDistance: 24,
  life: Object.freeze([.2, .46]),
  speed: Object.freeze([.25, 1.35]),
  size: Object.freeze([.1, .23]),
  colors: Object.freeze(['#fff1ae', '#ff9b43', '#ff532d']),
  force: Object.freeze([0, .55, 0]),
  turbulence: true
});
