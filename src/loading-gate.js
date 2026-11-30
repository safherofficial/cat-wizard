export const REQUIRED_GAME_ASSETS = Object.freeze([
  'world',
  'soldiers',
  'staff',
  'book'
]);

/**
 * Summarize the assets that must exist before the siege can become interactive.
 * Unknown/optional assets are deliberately ignored; a failed required asset
 * never counts as loaded and therefore cannot open the game gate.
 */
export function summarizeRequiredAssets(states) {
  const ready = REQUIRED_GAME_ASSETS.filter(key => states?.[key] === 'ready');
  const failed = REQUIRED_GAME_ASSETS.filter(key => states?.[key] === 'failed');
  const pending = REQUIRED_GAME_ASSETS.filter(key => states?.[key] !== 'ready' && states?.[key] !== 'failed');
  const total = REQUIRED_GAME_ASSETS.length;

  return {
    ready: ready.length,
    total,
    failed,
    pending,
    complete: ready.length === total,
    progress: Math.round(ready.length / total * 88)
  };
}

export function areRequiredAssetsReady(states) {
  return summarizeRequiredAssets(states).complete;
}
