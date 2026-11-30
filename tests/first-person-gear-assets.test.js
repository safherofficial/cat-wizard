import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';

test('replacement staff and book GLB files have readable, inspectable geometry metadata', () => {
  const result = spawnSync(process.execPath, ['tools/inspect-first-person-gear.js'], {
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  for (const asset of ['golden_daim_staff.glb', 'the_paladins_big_book_of_spells.glb']) {
    assert.ok(result.stdout.includes(asset), 'missing metadata for ' + asset);
  }
  console.log(result.stdout.trim());
});
