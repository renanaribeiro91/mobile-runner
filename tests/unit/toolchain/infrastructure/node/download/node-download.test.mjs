import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFile, readdir, mkdir, writeFile, chmod, copyFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { downloadNodeArchive } from '../../../../../../src/contexts/toolchain/infrastructure/node/download/node-download.mjs';
import { installNodeRuntime } from '../../../../../../src/contexts/toolchain/infrastructure/node/download/node-install.mjs';
import { resolveBinary } from '../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

test('download verifica SHA-256 e remove arquivo parcial após divergência', async t => {
  const root = await fixture(t), runtimeDir = path.join(root, 'runtimes');
  const archive = Buffer.from('fake-node-archive'); let valid = true;
  const filename = 'node-v22.1.0-darwin-arm64.tar.gz';
  const server = http.createServer((request, response) => {
    if (request.url.endsWith('/SHASUMS256.txt')) response.end(`${valid ? createHash('sha256').update(archive).digest('hex') : '0'.repeat(64)}  ${filename}\n`);
    else response.end(archive);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const options = { runtimeDir, env: {}, baseUrl: `http://127.0.0.1:${server.address().port}/`, platform: 'darwin', arch: 'arm64', allowLoopbackHttp: true };
  const result = await downloadNodeArchive('22.1.0', options);
  assert.deepEqual(await readFile(result.archivePath), archive);
  valid = false;
  await assert.rejects(downloadNodeArchive('22.1.0', options), { code: 'NODE_CHECKSUM_MISMATCH' });
  assert.deepEqual(await readdir(runtimeDir), [path.basename(result.archivePath)]);
});

test('instala arquivo conferido e valida o executável antes de publicar', async t => {
  const root = await fixture(t), version = process.versions.node, runtimeDir = path.join(root, 'runtimes');
  const platform = process.platform, arch = process.arch;
  const label = `node-v${version}-${platform === 'win32' ? 'win' : platform}-${arch}`;
  const source = path.join(root, label), bin = platform === 'win32' ? source : path.join(source, 'bin');
  const npm = platform === 'win32' ? path.join(source, 'node_modules/npm/bin') : path.join(source, 'lib/node_modules/npm/bin');
  await mkdir(bin, { recursive: true }); await mkdir(npm, { recursive: true });
  const node = path.join(bin, platform === 'win32' ? 'node.exe' : 'node');
  if (platform === 'win32') await copyFile(process.execPath, node);
  else { await writeFile(node, `#!/bin/sh\nprintf 'v${version}\\n'\n`); await chmod(node, 0o755); }
  await writeFile(path.join(npm, 'npm-cli.js'), '');
  const archiveFile = path.join(root, 'fixture.tar');
  await promisify(execFile)(await resolveBinary('tar'), ['-cf', archiveFile, '-C', root, label]);
  const archive = await readFile(archiveFile), filename = `${label}.${platform === 'win32' ? 'zip' : 'tar.gz'}`;
  const server = http.createServer((request, response) => response.end(request.url.endsWith('SHASUMS256.txt') ? `${createHash('sha256').update(archive).digest('hex')}  ${filename}\n` : archive));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  // The lock of a Runner that was closed halfway does not hold this version of Node forever.
  await mkdir(runtimeDir, { recursive: true }); await writeFile(path.join(runtimeDir, `v${version}.lock`), '999999');
  const install = () => installNodeRuntime(version, { runtimeDir, env: {}, baseUrl: `http://127.0.0.1:${server.address().port}/`, allowLoopbackHttp: true });
  const result = await install();
  assert.deepEqual(await install(), result, 'a second install uses the one that got there first');
  assert.equal(result.version, version); assert.equal(path.dirname(path.dirname(result.npmCliPath)).includes(`v${version}`), true);
  assert.deepEqual(await readdir(runtimeDir), [`v${version}`]);
});

test('rejeita archive autenticado com symlink fora do diretório do runtime', async t => {
  const root = await fixture(t), runtimeDir = path.join(root, 'runtimes');
  const version = '22.1.0', label = `node-v${version}-${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`;
  const filename = `${label}.${process.platform === 'win32' ? 'zip' : 'tar.gz'}`;
  const header = Buffer.alloc(512);
  const put = (offset, length, value) => header.write(value, offset, length, 'ascii');
  put(0, 100, `${label}/escape`); put(100, 8, '0000777\0'); put(108, 8, '0000000\0'); put(116, 8, '0000000\0');
  put(124, 12, '00000000000\0'); put(136, 12, '00000000000\0'); header.fill(32, 148, 156); put(156, 1, '2'); put(157, 100, '../../outside'); put(257, 6, 'ustar\0'); put(263, 2, '00');
  put(148, 8, `${[...header].reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `);
  const archive = gzipSync(Buffer.concat([header, Buffer.alloc(1024)]));
  const server = http.createServer((request, response) => response.end(request.url.endsWith('SHASUMS256.txt') ? `${createHash('sha256').update(archive).digest('hex')}  ${filename}\n` : archive));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  await assert.rejects(installNodeRuntime(version, { runtimeDir, env: {}, baseUrl: `http://127.0.0.1:${server.address().port}/`, allowLoopbackHttp: true }), { code: 'TOOLCHAIN_INSTALL_FAILED' });
  assert.deepEqual(await readdir(runtimeDir), []);
});

test('cancelamento remove download parcial', async t => {
  const root = await fixture(t), runtimeDir = path.join(root, 'runtimes');
  const filename = `node-v22.1.0-${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}.${process.platform === 'win32' ? 'zip' : 'tar.gz'}`;
  const server = http.createServer((request, response) => {
    if (request.url.endsWith('SHASUMS256.txt')) response.end(`${'0'.repeat(64)}  ${filename}\n`);
    else { response.writeHead(200); response.write('partial'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const options = { runtimeDir, env: {}, baseUrl: `http://127.0.0.1:${server.address().port}/`, allowLoopbackHttp: true };
  const controller = new AbortController(); setTimeout(() => controller.abort(), 100);
  await assert.rejects(downloadNodeArchive('22.1.0', { ...options, signal: controller.signal }), { code: 'TOOLCHAIN_INSTALL_FAILED' });
  assert.deepEqual(await readdir(runtimeDir), []);
  // The overall deadline expiring is a slow network, reported with its own action.
  await assert.rejects(downloadNodeArchive('22.1.0', { ...options, signal: AbortSignal.timeout(100) }), { code: 'NODE_DOWNLOAD_INTERRUPTED' });
  assert.deepEqual(await readdir(runtimeDir), []);
});
