import test from 'node:test';
import assert from 'node:assert/strict';
import { androidSource, iphoneSource, simulatorSource } from '../../../../../../src/contexts/observation/infrastructure/inspector/storage/sql-source.mjs';

const refused = stderr => Object.assign(new Error('failed'), { stderr });

test('Android: lista só bancos, lê o arquivo e o -wal, e diz a causa de um build de produção', async () => {
  const calls = [];
  const source = androidSource({ appId: 'com.exemplo.app', adb: async args => { calls.push(args); return 'app.db\napp.db-journal\nnotas.sqlite\nreadme.txt\n'; },
    adbBytes: async args => { calls.push(args); if (args.at(-1).endsWith("-wal'")) return Buffer.from('wal'); return Buffer.from('main'); } });
  assert.deepEqual(await source.list(), [{ name: 'app.db' }, { name: 'notas.sqlite' }]);
  const { main, wal } = await source.read('app.db');
  assert.deepEqual([String(main), String(wal)], ['main', 'wal']);
  assert.deepEqual(calls[0], ['shell', 'run-as', 'com.exemplo.app', 'ls', '-1', 'databases']);
  await assert.rejects(source.read('../../etc/passwd'), { code: 'ARGUMENT_INVALID' });
  const locked = androidSource({ appId: 'com.exemplo.app', adb: async () => { throw refused('run-as: package not debuggable: com.exemplo.app'); }, adbBytes: async () => { throw refused('run-as: package not debuggable'); } });
  await assert.rejects(locked.list(), error => error.code === 'DATABASE_NOT_READABLE' && /debug/.test(error.details.reason));
  await assert.rejects(locked.read('app.db'), { code: 'DATABASE_NOT_READABLE' });
  const empty = androidSource({ appId: 'com.exemplo.app', adb: async () => { throw refused('ls: databases: No such file or directory'); }, adbBytes: async () => Buffer.alloc(0) });
  assert.deepEqual(await empty.list(), []);
});

test('Android: banco com espaço no nome vai ao shell do aparelho como um argumento só', async () => {
  const calls = [];
  const source = androidSource({ appId: 'com.exemplo.app', adb: async () => '', adbBytes: async args => { calls.push(args.at(-1)); return Buffer.from('x'); } });
  await source.read('Meu Banco.db');
  assert.deepEqual(calls, ["'databases/Meu Banco.db'", "'databases/Meu Banco.db-wal'"]);
});

test('iPhone: lista os bancos do contêiner sem os caches do sistema e copia pelo devicectl', async () => {
  const listing = directory => JSON.stringify({ result: { files: directory === 'Documents'
    ? [{ relativePath: 'app-storageSQLite.db', resources: { isDirectory: false }, metadata: { size: 4096 } }]
    : [{ relativePath: 'LocalDatabase/core.db', resources: { isDirectory: false }, metadata: { size: 8 } }, { relativePath: 'Caches/WebKit/x/Cache.db', resources: { isDirectory: false } },
      { relativePath: 'Application Support/Google/RemoteConfig/RemoteConfig.sqlite3', resources: { isDirectory: false } }, { relativePath: 'LocalDatabase', resources: { isDirectory: true } }] } });
  const copies = [];
  const source = iphoneSource({ deviceId: 'D', appId: 'com.exemplo.app', run: async args => listing(args[args.indexOf('--subdirectory') + 1]),
    readCopy: async args => { copies.push(args.at(-1)); return args.at(-1).endsWith('-wal') ? undefined : Buffer.from('db'); } });
  assert.deepEqual(await source.list(), [{ name: 'Documents/app-storageSQLite.db', size: 4096 }, { name: 'Library/LocalDatabase/core.db', size: 8 }]);
  assert.equal(String((await source.read('Library/LocalDatabase/core.db')).main), 'db');
  assert.deepEqual(copies, ['Library/LocalDatabase/core.db', 'Library/LocalDatabase/core.db-wal']);
  const locked = iphoneSource({ deviceId: 'D', appId: 'x', run: async () => { throw new Error('denied'); }, readCopy: async () => undefined });
  await assert.rejects(locked.list(), error => error.code === 'DATABASE_NOT_READABLE' && /assinatura/.test(error.details.reason));
});

test('Simulador: lê da pasta do contêiner', async () => {
  const source = simulatorSource({ containerOf: async () => '/c', listFiles: async directory => directory.endsWith('Documents') ? ['a.db', 'b.txt'] : ['Caches/x/Cache.db', 'LocalDatabase/c.sqlite'],
    readFile: async file => { if (file.endsWith('-wal')) throw new Error('ENOENT'); return Buffer.from(file); } });
  assert.deepEqual(await source.list(), [{ name: 'Documents/a.db' }, { name: 'Library/LocalDatabase/c.sqlite' }]);
  assert.equal(String((await source.read('Documents/a.db')).main), '/c/Documents/a.db');
});
