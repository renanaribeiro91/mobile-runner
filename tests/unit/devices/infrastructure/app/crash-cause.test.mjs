import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { crashCause } from '../../../../../src/contexts/devices/infrastructure/app/crash-cause.mjs';

const APP = 'com.exemplo.loja', IPHONE = 'iphone:11111111-2222-3333-4444-555555555555', since = Date.parse('2026-12-29T19:40:00Z');
const ips = (body, bundleID = APP) => `${JSON.stringify({ app_name: 'Loja', bundleID })}\n${JSON.stringify(body, null, 2)}`;
const NO_SCENES = { exception: { type: 'EXC_BREAKPOINT', signal: 'SIGTRAP' }, faultingThread: 0, threads: [{ frames: [{ symbol: '___UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption_block_invoke' }] }] };

/** An iPhone whose report shows up only on the given reading. */
function phone({ files, report, from = 1 }) {
  const calls = [];
  let readings = 0;
  return { calls, ctl: async args => {
    calls.push(args.slice(0, 3).join(' '));
    if (args[2] === 'apps') return { apps: [{ url: 'file:///private/var/containers/Bundle/Application/X/Minha%20Loja.app/' }] };
    if (args[2] === 'files') return { files: ++readings >= from ? files : [] };
    await writeFile(args[args.indexOf('--destination') + 1], report);
    return {};
  } };
}
const file = (name, lastModDate) => ({ name, relativePath: name, metadata: { lastModDate } });

test('iPhone: a causa vem do relatório que ele mesmo gravou, esperado quando demora, e só o do app é copiado', async () => {
  const { calls, ctl } = phone({ from: 2, report: ips(NO_SCENES), files: [file('Outro-2026-12-29-164500.ips', '2026-12-29T19:45:00Z'), file('Minha Loja-2026-12-29-100000.ips', '2026-12-29T13:00:00Z'), file('Minha Loja-2026-12-29-164402.ips', '2026-12-29T19:44:02Z')] });
  assert.match(await crashCause('ios', IPHONE, APP, { since, ctl, waitMs: 1 }), /Xcode 27 que adotam cenas/);
  assert.deepEqual(calls, ['device info apps', 'device info files', 'device info files', 'device copy from']);
});

test('iPhone: sem relatório desta abertura, com o de outro app ou sem alcançar o aparelho, nenhuma causa é inventada', async () => {
  const old = phone({ report: ips(NO_SCENES), files: [file('Minha Loja-2026-12-29-100000.ips', '2026-12-29T13:00:00Z')] });
  assert.equal(await crashCause('ios', IPHONE, APP, { since, ctl: old.ctl, waitMs: 1 }), undefined);
  assert.equal(old.calls.includes('device copy from'), false);
  const other = phone({ report: ips(NO_SCENES, 'com.exemplo.outro'), files: [file('Minha Loja-1.ips', '2026-12-29T19:44:02Z')] });
  assert.equal(await crashCause('ios', IPHONE, APP, { since, ctl: other.ctl, waitMs: 1 }), undefined);
  assert.equal(await crashCause('ios', IPHONE, APP, { since, ctl: async () => { throw new Error('fora'); }, waitMs: 1 }), undefined);
});

test('Simulador: o mesmo relatório, lido do Mac, diz a causa escrita pelo sistema', async t => {
  const reports = await mkdtemp(path.join(os.tmpdir(), 'runner-ips-'));
  t.after(() => rm(reports, { recursive: true, force: true }));
  await writeFile(path.join(reports, 'Cortado.ips'), '{"app');
  await writeFile(path.join(reports, 'Loja.ips'), ips({ captureTime: '2026-12-29 16:44:01.8800 -0300', asi: { 'libswiftCore.dylib': ['Fatal error: sem configuração'] } }));
  assert.equal(await crashCause('ios', 'simulator:AAAA', APP, { since, reports }), 'Fatal error: sem configuração');
});
