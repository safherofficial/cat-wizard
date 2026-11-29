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
