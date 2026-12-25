import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { coverage, keysOf, parseCatalog, unmappedHandlers } from '../../../../scripts/verification/action-coverage.mjs';

const catalog = [
  '| id | tela | rótulo | dispara | plataformas | arquivo:linha | efeito |',
  '|---|---|---|---|---|---|---|',
  '| A001 | main.tsx | "Verificar" | checkUpdate → update.check | todas | ui/src/main.tsx:10 | resultado |',
  '| A002 | main.tsx | "Ir para <página>" | setPage (local) | todas | ui/src/main.tsx:11 | página |',
  '| A003 | main.tsx | item sem rótulo | setX (local) | todas | ui/src/main.tsx:12 | ? |',
  '| M001 | device_act | long_press | device.act | todas | src/mcp.mjs:1 | ok |',
  '| M002 | device_act | press key enter | device.act press enter | todas | src/mcp.mjs:2 | ok |',
  '| M003 | device_app (op) | relaunch | device.operate | todas | src/mcp.mjs:3 | ok |',
  '| O001 | Ambiente | system.status_bar ("Fixou") | device.operate | todas | ops.mjs:1 | ok |',
].join('\n');

test('o catálogo vira linhas e cada linha ganha as chaves que um teste usaria', () => {
  const rows = parseCatalog(catalog);
  assert.deepEqual(rows.map(row => row.id), ['A001', 'A002', 'A003', 'M001', 'M002', 'M003', 'O001']);
  const keys = Object.fromEntries(rows.map(row => [row.id, keysOf(row)]));
  assert.deepEqual(keys.A001, [{ kind: 'label', value: 'Verificar' }, { kind: 'channel', value: 'update.check' }]);
  assert.deepEqual(keys.A002, [{ kind: 'label', value: 'Ir para' }]);
  assert.deepEqual(keys.A003, []);
  assert.deepEqual(keys.M001, [{ kind: 'tool-op', value: 'device_act', op: 'long_press' }]);
  assert.deepEqual(keys.M002, [{ kind: 'tool-op', value: 'device_act', op: 'enter' }]);
  assert.deepEqual(keys.M003, [{ kind: 'tool-op', value: 'device_app', op: 'relaunch' }]);
  assert.deepEqual(keys.O001, [{ kind: 'op', value: 'system.status_bar' }]);
});

test('uma ação só tem teste quando um teste cita uma chave dela; sem chave, só com o mapa que aponta o texto num arquivo', async () => {
  const corpus = new Map([
    ['tests/ui/a.spec.mjs', "await page.getByRole('button', { name: 'verificar' }).click(); device_act long_press"],
    ['tests/unit/b.test.mjs', "await call('device_act', { action: 'press', key: 'enter' }); await call('device_app', { op: 'relaunch' })"],
  ]);
  const found = await coverage(catalog, { corpus });
  assert.deepEqual(found.filter(row => row.covered).map(row => row.id), ['A001', 'M001', 'M002', 'M003']);
  assert.deepEqual(found.filter(row => !row.covered).map(row => row.id), ['A002', 'A003', 'O001']);
  const mapped = await coverage(catalog, { corpus, mapping: { A003: { file: 'tests/ui/a.spec.mjs', needle: 'long_press' }, A002: { file: 'tests/ui/a.spec.mjs', needle: 'não existe aqui' } } });
  assert.equal(mapped.find(row => row.id === 'A003').covered, true);
  assert.equal(mapped.find(row => row.id === 'A002').covered, false, 'o mapa com um texto que o arquivo não tem não vale');
});

test('o catálogo real: toda ação tem teste e todo handler da janela tem linha', async () => {
  const file = new URL('../../../../.godmode/runs/finalizar/acoes.md', import.meta.url);
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) return;
  const mapping = JSON.parse(await readFile(new URL('../../../support/action-coverage.json', import.meta.url), 'utf8'));
  const rows = await coverage(text, { mapping });
  assert.deepEqual(rows.filter(row => !row.covered).map(row => `${row.id} ${row.label}`), []);
  assert.deepEqual(await unmappedHandlers(rows), []);
});
