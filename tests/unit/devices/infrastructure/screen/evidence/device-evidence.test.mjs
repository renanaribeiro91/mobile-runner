import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { readDeviceEvidence, recordAutomation } from '../../../../../../src/contexts/devices/infrastructure/screen/evidence/device-evidence.mjs';

test('a evidência é guardada por aparelho, a última vale, e um arquivo inválido vira nada em vez de erro', async t => {
  const root = await fixture(t);
  assert.deepEqual(await readDeviceEvidence(root), {});
  await recordAutomation(root, 'U1', 'missing', 10);
  await recordAutomation(root, 'U2', 'ok', 20);
  await recordAutomation(root, 'U1', 'ok', 30);
  assert.deepEqual(await readDeviceEvidence(root), { U1: { automation: 'ok', at: 30 }, U2: { automation: 'ok', at: 20 } });
  await writeFile(path.join(root, 'device-evidence.json'), JSON.stringify({ U3: { automation: 'talvez', at: 1 }, U4: null }));
  assert.deepEqual(await readDeviceEvidence(root), {});
  await writeFile(path.join(root, 'device-evidence.json'), '{');
  assert.deepEqual(await readDeviceEvidence(root), {});
});

test('gravações de dois aparelhos ao mesmo tempo entram na fila: nenhuma apaga a outra, e o aviso sai depois de gravada', async t => {
  const root = await fixture(t);
  const told = [];
  await Promise.all(Array.from({ length: 20 }, (_, n) => recordAutomation(root, `U${n}`, n % 2 ? 'ok' : 'missing', n, () => told.push(n))));
  const known = await readDeviceEvidence(root);
  assert.equal(Object.keys(known).length, 20);
  assert.deepEqual(told, Array.from({ length: 20 }, (_, n) => n));
  assert.deepEqual(known.U3, { automation: 'ok', at: 3 });
});
