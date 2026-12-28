import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { startHelperScreen } from '../../../../../../src/contexts/devices/infrastructure/ios/helper/helper-picture.mjs';
import { ensureHelper } from '../../../../../../src/contexts/devices/infrastructure/ios/mirroring/mirroring-helper.mjs';
import { WIFI_ARGS, WIFI_FILES, WIFI_SOURCE } from '../../../../../../src/contexts/devices/infrastructure/ios/wifi/wifi-helper.mjs';
import { captureWifi } from '../../../../../../src/contexts/devices/infrastructure/ios/wifi/wifi-screen.mjs';

const ID = 'iphone:00000000-0000-0000-0000-000000000001';
const failing = said => (file, args, options, done) => done(new Error(), Buffer.alloc(0), said);

test('a foto do iPhone no Wi-Fi é pedida pelo identificador dele, e a falha diz a causa que a pessoa resolve', async () => {
  const helper = async () => '/auxiliar', hardware = ios => async () => ({ ios });
  const asked = [];
  const run = (file, args, options, done) => { asked.push(args); done(null, Buffer.from('png'), ''); };
  assert.equal(String(await captureWifi(ID, { helper, run })), 'png');
  assert.deepEqual(asked, [[ID.slice('iphone:'.length), 'png']]);
  for (const [said, ios, code] of [['missing\n', 26, 'DEVICE_UNREACHABLE'], ['error The device is locked.\n', 26, 'IOS_DEVICE_LOCKED'], ['error Developer Mode is disabled\n', 26, 'IOS_DEVELOPER_MODE_OFF'], ['error x\n', 16, 'IPHONE_WIFI_OLD_IOS']])
    await assert.rejects(captureWifi(ID, { helper, hardware: hardware(ios), run: failing(said) }), { code });
});

test('o programa das fotos recebe os arquivos e as opções dele, e mudar um deles compila de novo', { skip: process.platform !== 'darwin' && 'só no macOS' }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'mr-wifi-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const seen = [];
  const compile = async (_swiftc, args) => { seen.push(args); await writeFile(args[args.indexOf('-o') + 1], ''); };
  const first = await ensureHelper({ root, source: 'x', files: { 'a.txt': '1' }, args: directory => ['-I', directory], compile });
  const second = await ensureHelper({ root, source: 'x', files: { 'a.txt': '2' }, compile });
  assert.notEqual(first, second);
  assert.equal(await readFile(path.join(path.dirname(first), 'a.txt'), 'utf8'), '1');
  assert.ok(seen[0].join(' ').includes(`-I ${path.dirname(first)}`));
});

test('o programa das fotos compila de verdade com o Xcode deste Mac', { timeout: 200000 }, async t => {
  if (!await access('/Library/Developer/PrivateFrameworks/CoreDevice.framework').then(() => true, () => false)) { t.skip('só num Mac com Xcode'); return; }
  const root = await mkdtemp(path.join(tmpdir(), 'mr-wifi-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await access(await ensureHelper({ root, source: WIFI_SOURCE, files: WIFI_FILES, args: WIFI_ARGS }));
});

test('foto lenta que ainda chega não é derrubada; a que parou de chegar é', async () => {
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), killed: false, kill() { child.killed = true; } });
  const frames = [];
  startHelperScreen({ helper: async () => '/auxiliar', args: [], causeOf: () => 'x', emit: frame => frames.push(frame), silentMs: 200, firstMs: 200, start: () => child });
  for (let beat = 0; beat < 8; beat++) { await delay(50); child.stderr.emit('data', '\n'); }
  assert.deepEqual([frames, child.killed], [[], false]);
  await delay(400);
  assert.deepEqual([frames, child.killed], [[{ kind: 'end', reason: 'DEVICE_UNREACHABLE' }], true]);
});
