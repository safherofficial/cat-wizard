export const SIEGE_RULES = Object.freeze({
  maxCasts: 3,
  initialAttackers: 160,
  initialDefenders: 1_000_000,
  minimumEnemyCasualtyRatio: 0.4,
  blastRadius: 13.2,
  maxAimDistance: 170,
  initialDefenseValue: 27
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function countLiving(units = []) {
  if (units?.isMassArmy) return Math.max(0, Math.min(units.length, units.aliveCount || 0));
  if (!Array.isArray(units)) return 0;
  return units.reduce((count, unit) => count + (unit.alive ? 1 : 0), 0);
}

/**
 * Apply one real blast to individual soldiers. Unit positions and the impact
 * point are world-space coordinates, so there is no scripted casualty count.
 */
export function applySiegeBlast(siege, point, radius = SIEGE_RULES.blastRadius, directTarget = null) {
  if (!siege || !point || ![point.x, point.y, point.z, radius].every(Number.isFinite) || radius <= 0) {
    return [];
  }

  const killed = [];
  const units = Array.isArray(siege.units)
    ? siege.units
    : [
        ...(Array.isArray(siege.attackers) ? siege.attackers : []),
        ...(Array.isArray(siege.defenders) ? siege.defenders : [])
      ];
  for (const unit of units) {
    if (!unit.alive) continue;
    const position = unit.group?.position || unit.position;
    if (!position) continue;

    const dx = position.x - point.x;
    const dz = position.z - point.z;
    const vertical = Math.max(0, Math.abs(position.y + 0.88 - point.y) - 0.65);
    const distance = Math.hypot(dx, dz, vertical * 0.72);
    if (unit !== directTarget && distance > radius + 0.24) continue;

    const exposure = clamp(1 - distance / (radius + 0.24), 0, 1);
    const directBonus = unit === directTarget ? 36 : 0;
    const damage = 38 + exposure * 64 + directBonus;
    unit.damageReceived = (unit.damageReceived || 0) + damage;
    unit.lastBlastDamage = {
      amount: damage,
      exposure,
      severity: clamp(damage / 138, 0, 1)
    };
    unit.alive = false;
    // Keep the body available until the game swaps it for a ragdoll or
    // damage-scaled anatomical fragments.
    killed.push(unit);
  }

  const massArmy = siege.massDefenders?.isMassArmy
    ? siege.massDefenders
    : (siege.defenders?.isMassArmy ? siege.defenders : null);
  siege.lastMassBlast = massArmy
    ? massArmy.applyBlast(point, radius, directTarget)
    : { casualties: 0, proxiesRemoved: 0, aliveCount: 0 };
  return killed;
}

export function remainingDefenseValue(defenseAssets = []) {
  return defenseAssets.reduce((total, asset) => (
    total + (!asset.destroyed ? Math.max(0, asset.defenseValue || 0) : 0)
  ), 0);
}

/**
 * A siege can only be judged once all three valid Fireballs have resolved.
 * The smaller blue force must inflict severe casualties and overcome the
 * intact enemy fortifications before it can win.
 */
export function evaluateSiege(siege, castsUsed) {
  if (!siege || !Array.isArray(siege.attackers) ||
      !(Array.isArray(siege.defenders) || siege.defenders?.isMassArmy)) {
    throw new TypeError('A siege with attacker units and an array or mass-army defender field is required.');
  }

  const attackersAlive = countLiving(siege.attackers);
  const defendersAlive = countLiving(siege.defenders);
  const enemyCasualties = siege.defenders.length - defendersAlive;
  const requiredCasualties = Math.ceil(siege.defenders.length * SIEGE_RULES.minimumEnemyCasualtyRatio);
  const defenseValue = remainingDefenseValue(siege.defenseAssets || []);
  const defenderPower = defendersAlive + defenseValue;
  const powerRatio = attackersAlive / Math.max(1, defenderPower);
  const finished = castsUsed >= SIEGE_RULES.maxCasts;
  const casualtyThresholdMet = enemyCasualties >= requiredCasualties;
  const victory = finished && casualtyThresholdMet && attackersAlive > defenderPower;

  return {
    finished,
    victory,
    tier: victory ? (powerRatio >= 1.35 ? 'decisive' : 'costly') : 'failure',
    reason: !casualtyThresholdMet ? 'insufficient-casualties' : 'outnumbered',
    attackersAlive,
    defendersAlive,
    enemyCasualties,
    requiredCasualties,
    defenseValue,
    defenderPower,
    powerRatio
  };
}
