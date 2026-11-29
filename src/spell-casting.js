export const SPELL_ORDER = Object.freeze(['Fireball', 'Thunderbolt', 'Frost', 'Gravity', 'Chaos']);

export const MAX_CHARGE_MS = 1100;
export const MIN_CAST_POWER = 1 / 3;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function chargeProgressAt(elapsedMs) {
  if (!Number.isFinite(elapsedMs)) return 0;
  return clamp(Math.max(0, elapsedMs) / MAX_CHARGE_MS, 0, 1);
}

// A tap releases at one-third power; a smoothstep curve reaches full power
// after 1.1 seconds without making the first part of the hold feel inert.
export function chargePowerAt(elapsedMs) {
  const progress = chargeProgressAt(elapsedMs);
  const eased = progress * progress * (3 - 2 * progress);
  return MIN_CAST_POWER + (1 - MIN_CAST_POWER) * eased;
}

export function nextSpell(currentSpell, direction = 1) {
  const currentIndex = SPELL_ORDER.indexOf(currentSpell);
  const startIndex = currentIndex < 0 ? 0 : currentIndex;
  if (!Number.isFinite(direction) || direction === 0) return SPELL_ORDER[startIndex];
  const step = Math.trunc(direction);
  const nextIndex = ((startIndex + step) % SPELL_ORDER.length + SPELL_ORDER.length) % SPELL_ORDER.length;
  return SPELL_ORDER[nextIndex];
}
