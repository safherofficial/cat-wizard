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
    attackers: units(22, 'attacker'),
    defenders: units(32, 'defender'),
    defenseAssets: [
      { defenseValue: 2, destroyed: false },
      { defenseValue: 2, destroyed: false },
      { defenseValue: 3, destroyed: false },
      { defenseValue: 2, destroyed: false }
    ]
  };
}

test('the siege has exactly three charges and requires at least 40% enemy casualties', () => {
  assert.equal(SIEGE_RULES.maxCasts, 3);
  assert.equal(SIEGE_RULES.initialAttackers, 22);
  assert.equal(SIEGE_RULES.initialDefenders, 32);
  assert.equal(Math.ceil(32 * SIEGE_RULES.minimumEnemyCasualtyRatio), 13);
});

test('a siege cannot be decided until all three valid casts have resolved', () => {
  const siege = sampleSiege();
  const result = evaluateSiege(siege, 2);
  assert.equal(result.finished, false);
  assert.equal(result.victory, false);
});

test('13 enemy casualties plus 7 destroyed defence points produces a costly victory', () => {
  const siege = sampleSiege();
  siege.defenders.slice(0, 13).forEach(unit => { unit.alive = false; });
  siege.defenseAssets[0].destroyed = true;
  siege.defenseAssets[1].destroyed = true;
  siege.defenseAssets[2].destroyed = true;

  const result = evaluateSiege(siege, 3);
  assert.equal(result.enemyCasualties, 13);
  assert.equal(result.requiredCasualties, 13);
  assert.equal(result.defenseValue, 2);
  assert.equal(result.defenderPower, 21);
  assert.equal(result.attackersAlive, 22);
  assert.equal(result.victory, true);
  assert.equal(result.tier, 'costly');
});

test('fewer than 13 enemy casualties always fails, even after every defence is destroyed', () => {
  const siege = sampleSiege();
  siege.defenders.slice(0, 12).forEach(unit => { unit.alive = false; });
  siege.defenseAssets.forEach(asset => { asset.destroyed = true; });

  const result = evaluateSiege(siege, 3);
  assert.equal(result.enemyCasualties, 12);
  assert.equal(result.defenseValue, 0);
  assert.equal(result.reason, 'insufficient-casualties');
  assert.equal(result.victory, false);
});

test('meeting the casualty threshold is not enough while enemy power still exceeds our survivors', () => {
  const siege = sampleSiege();
  siege.defenders.slice(0, 13).forEach(unit => { unit.alive = false; });
  siege.defenseAssets[0].destroyed = true;

  const result = evaluateSiege(siege, 3);
  assert.equal(result.enemyCasualties, 13);
  assert.equal(result.defenderPower, 26);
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

test('destroyed defensive assets contribute no further defensive strength', () => {
  const assets = [
    { defenseValue: 2, destroyed: false },
    { defenseValue: 3, destroyed: true },
    { defenseValue: 2, destroyed: false }
  ];
  assert.equal(remainingDefenseValue(assets), 4);
});
