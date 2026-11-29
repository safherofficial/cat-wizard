import assert from 'node:assert/strict';
import test from 'node:test';
import { applySiegeBlast, countLiving, evaluateSiege, remainingDefenseValue, SIEGE_RULES } from '../src/siege-rules.js';

function units(count, faction) {
  return Array.from({ length: count }, (_, index) => ({
    faction,
    alive: true,
    group: {
      visible: true,
      position: { x: index * 12, y: 0, z: 0 }
    }
  }));
}

function sampleSiege() {
  return {
    attackers: units(160, 'attacker'),
    defenders: {
      isMassArmy: true,
      length: 1_000_000,
      aliveCount: 1_000_000
    },
    defenseAssets: [
      { defenseValue: 6, destroyed: false },
      { defenseValue: 6, destroyed: false },
      { defenseValue: 9, destroyed: false },
      { defenseValue: 6, destroyed: false }
    ]
  };
}

test('the 160 blue soldiers face one million red soldiers at a 1:6,250 disadvantage', () => {
  assert.equal(SIEGE_RULES.maxCasts, 3);
  assert.equal(SIEGE_RULES.initialAttackers, 160);
  assert.equal(SIEGE_RULES.initialDefenders, 1_000_000);
  assert.equal(SIEGE_RULES.initialDefenders / SIEGE_RULES.initialAttackers, 6250);
  assert.equal(Math.ceil(1_000_000 * SIEGE_RULES.minimumEnemyCasualtyRatio), 400_000);
  assert.equal(SIEGE_RULES.blastRadius, 13.2);
  assert.equal(SIEGE_RULES.initialDefenseValue, 27);
  assert.equal(countLiving(sampleSiege().defenders), 1_000_000);
});

test('a siege cannot be decided until all three valid casts have resolved', () => {
  const siege = sampleSiege();
  const result = evaluateSiege(siege, 2);
  assert.equal(result.finished, false);
  assert.equal(result.victory, false);
});

test('mass-army casualty accounting permits victory only after the actual enemy force is broken', () => {
  const siege = sampleSiege();
  siege.defenders.aliveCount = 130;
  siege.defenseAssets[0].destroyed = true;
  siege.defenseAssets[1].destroyed = true;
  siege.defenseAssets[2].destroyed = true;

  const result = evaluateSiege(siege, 3);
  assert.equal(result.enemyCasualties, 999_870);
  assert.equal(result.requiredCasualties, 400_000);
  assert.equal(result.defenseValue, 6);
  assert.equal(result.defenderPower, 136);
  assert.equal(result.attackersAlive, 160);
  assert.equal(result.victory, true);
  assert.equal(result.tier, 'costly');
});

test('fewer than 400,000 enemy casualties always fails, even after every defence is destroyed', () => {
  const siege = sampleSiege();
  siege.defenders.aliveCount = 600_001;
  siege.defenseAssets.forEach(asset => { asset.destroyed = true; });

  const result = evaluateSiege(siege, 3);
  assert.equal(result.enemyCasualties, 399_999);
  assert.equal(result.defenseValue, 0);
  assert.equal(result.reason, 'insufficient-casualties');
  assert.equal(result.victory, false);
});

test('meeting the 400,000 casualty threshold is not enough while enemy power exceeds our survivors', () => {
  const siege = sampleSiege();
  siege.defenders.aliveCount = 600_000;

  const result = evaluateSiege(siege, 3);
  assert.equal(result.enemyCasualties, 400_000);
  assert.equal(result.defenderPower, 600_027);
  assert.equal(result.reason, 'outnumbered');
  assert.equal(result.victory, false);
});

test('troop blast casualties are calculated from each living unit position', () => {
  const siege = {
    attackers: [{
      faction: 'attacker', alive: true,
      group: { visible: true, position: { x: 0, y: 0, z: 0 } }
    }],
    defenders: [
      { faction: 'defender', alive: true, group: { visible: true, position: { x: 2, y: 0, z: 0 } } },
      { faction: 'defender', alive: true, group: { visible: true, position: { x: 14, y: 0, z: 0 } } }
    ]
  };
  const killed = applySiegeBlast(siege, { x: 0, y: 0.88, z: 0 }, 4.8);
  assert.equal(killed.length, 2);
  assert.equal(killed[0].faction, 'attacker');
  assert.equal(killed[1].faction, 'defender');
  assert.equal(siege.attackers[0].group.visible, true, 'casualties remain visible for their ragdoll fall');
  assert.equal(siege.defenders[1].alive, true);
});

test('blast damage scales with exposure and a direct soldier hit', () => {
  const near = {
    faction: 'defender', alive: true,
    group: { visible: true, position: { x: 0.5, y: 0, z: 0 } }
  };
  const edge = {
    faction: 'defender', alive: true,
    group: { visible: true, position: { x: 4, y: 0, z: 0 } }
  };
  const direct = {
    faction: 'defender', alive: true,
    group: { visible: true, position: { x: 0.5, y: 0, z: 0 } }
  };
  const siege = { attackers: [], defenders: [near, edge, direct] };

  applySiegeBlast(siege, { x: 0, y: 0.88, z: 0 }, 4, direct);

  assert.ok(near.lastBlastDamage.amount > edge.lastBlastDamage.amount,
    'closer soldiers receive stronger explosive damage');
  assert.ok(direct.lastBlastDamage.severity > 0.9,
    'a direct/near-centre hit must reach the heavy dismemberment tier');
  assert.ok(direct.lastBlastDamage.amount > near.lastBlastDamage.amount,
    'a direct hit takes more damage than an otherwise equally exposed soldier');
  assert.ok(near.damageReceived > 0 && edge.damageReceived > 0,
    'damage is retained on each casualty for severity and future combat systems');
});

test('a mass defender applies a blast through its compact simulation rather than a unit-object loop', () => {
  const massArmy = {
    isMassArmy: true,
    length: 20,
    aliveCount: 20,
    applyBlast(point, radius, directTarget) {
      this.last = { casualties: 7, radius, directTarget };
      this.aliveCount -= 7;
      return this.last;
    }
  };
  const siege = { attackers: [], defenders: massArmy, massDefenders: massArmy };
  const killed = applySiegeBlast(siege, { x: 1, y: 2, z: 3 }, 8, massArmy);
  assert.deepEqual(killed, []);
  assert.equal(siege.lastMassBlast.casualties, 7);
  assert.equal(siege.lastMassBlast.radius, 8);
  assert.equal(siege.lastMassBlast.directTarget, massArmy);
  assert.equal(countLiving(massArmy), 13);
});

test('destroyed defensive assets contribute no further defensive strength', () => {
  const assets = [
    { defenseValue: 2, destroyed: false },
    { defenseValue: 3, destroyed: true },
    { defenseValue: 2, destroyed: false }
  ];
  assert.equal(remainingDefenseValue(assets), 4);
});
