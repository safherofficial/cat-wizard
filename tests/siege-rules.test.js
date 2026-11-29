import assert from 'node:assert/strict';
import test from 'node:test';
import { applySiegeBlast, evaluateSiege, remainingDefenseValue, SIEGE_RULES } from '../src/siege-rules.js';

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
    defenders: units(320, 'defender'),
    defenseAssets: [
      { defenseValue: 6, destroyed: false },
      { defenseValue: 6, destroyed: false },
      { defenseValue: 9, destroyed: false },
      { defenseValue: 6, destroyed: false }
    ]
  };
}

test('the siege gives the blue army a permanent 1:2 numerical disadvantage', () => {
  assert.equal(SIEGE_RULES.maxCasts, 3);
  assert.equal(SIEGE_RULES.initialAttackers, 160);
  assert.equal(SIEGE_RULES.initialDefenders, 320);
  assert.equal(SIEGE_RULES.initialAttackers * 2, SIEGE_RULES.initialDefenders);
  assert.equal(Math.ceil(320 * SIEGE_RULES.minimumEnemyCasualtyRatio), 128);
  assert.equal(SIEGE_RULES.blastRadius, 13.2);
  assert.equal(SIEGE_RULES.initialDefenseValue, 27);
});

test('a siege cannot be decided until all three valid casts have resolved', () => {
  const siege = sampleSiege();
  const result = evaluateSiege(siege, 2);
  assert.equal(result.finished, false);
  assert.equal(result.victory, false);
});

test('200 enemy casualties and broken fortifications can turn the 1:2 siege into a costly victory', () => {
  const siege = sampleSiege();
  siege.defenders.slice(0, 200).forEach(unit => { unit.alive = false; });
  siege.defenseAssets[0].destroyed = true;
  siege.defenseAssets[1].destroyed = true;
  siege.defenseAssets[2].destroyed = true;

  const result = evaluateSiege(siege, 3);
  assert.equal(result.enemyCasualties, 200);
  assert.equal(result.requiredCasualties, 128);
  assert.equal(result.defenseValue, 6);
  assert.equal(result.defenderPower, 126);
  assert.equal(result.attackersAlive, 160);
  assert.equal(result.victory, true);
  assert.equal(result.tier, 'costly');
});

test('fewer than 128 enemy casualties always fails, even after every defence is destroyed', () => {
  const siege = sampleSiege();
  siege.defenders.slice(0, 127).forEach(unit => { unit.alive = false; });
  siege.defenseAssets.forEach(asset => { asset.destroyed = true; });

  const result = evaluateSiege(siege, 3);
  assert.equal(result.enemyCasualties, 127);
  assert.equal(result.defenseValue, 0);
  assert.equal(result.reason, 'insufficient-casualties');
  assert.equal(result.victory, false);
});

test('meeting the casualty threshold is not enough while enemy power still exceeds our survivors', () => {
  const siege = sampleSiege();
  siege.defenders.slice(0, 128).forEach(unit => { unit.alive = false; });

  const result = evaluateSiege(siege, 3);
  assert.equal(result.enemyCasualties, 128);
  assert.equal(result.defenderPower, 219);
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

test('destroyed defensive assets contribute no further defensive strength', () => {
  const assets = [
    { defenseValue: 2, destroyed: false },
    { defenseValue: 3, destroyed: true },
    { defenseValue: 2, destroyed: false }
  ];
  assert.equal(remainingDefenseValue(assets), 4);
});
