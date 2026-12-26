import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chmod, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { installNodeRuntime } from '../../../../../../src/contexts/toolchain/infrastructure/node/download/node-install.mjs';
import { resolveBinary } from '../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

test('informa progresso limitado durante instalação local', async t => {
  const root = await fixture(t), version = process.versions.node;
  const label = `node-v${version}-${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`;
  const source = path.join(root, label), bin = process.platform === 'win32' ? source : path.join(source, 'bin');
  const npm = process.platform === 'win32' ? path.join(source, 'node_modules/npm/bin') : path.join(source, 'lib/node_modules/npm/bin');
  await mkdir(bin, { recursive: true }); await mkdir(npm, { recursive: true });
  const node = path.join(bin, process.platform === 'win32' ? 'node.exe' : 'node');
  if (process.platform === 'win32') await copyFile(process.execPath, node);
  else { await writeFile(node, `#!/bin/sh\nprintf 'v${version}\\n'\n`); await chmod(node, 0o755); }
  await writeFile(path.join(npm, 'npm-cli.js'), '');
  const archivePath = path.join(root, 'fixture.tar');
  await promisify(execFile)(await resolveBinary('tar'), ['-cf', archivePath, '-C', root, label]);
  const archive = await readFile(archivePath);
  const filename = `${label}.${process.platform === 'win32' ? 'zip' : 'tar.gz'}`;
  t.mock.method(http, 'get', (url, _options, callback) => {
    url = String(url);
    const request = new EventEmitter(); request.setTimeout = () => request;
    const response = new PassThrough(); response.statusCode = 200; response.headers = {};
    process.nextTick(() => {
      callback(response);
      if (url.endsWith('SHASUMS256.txt')) return response.end(`${createHash('sha256').update(archive).digest('hex')}  ${filename}\n`);
      const quarter = Math.floor(archive.length / 4);
      response.write(archive.subarray(0, quarter));
      setTimeout(() => response.write(archive.subarray(quarter, quarter * 2)), 50);
      setTimeout(() => response.write(archive.subarray(quarter * 2, quarter * 3)), 350);
      setTimeout(() => response.end(archive.subarray(quarter * 3)), 400);
    });
    if (!url.endsWith('SHASUMS256.txt')) response.headers['content-length'] = String(archive.length);
    return request;
  });
  const events = [];
  await installNodeRuntime(version, { runtimeDir: path.join(root, 'runtimes'), env: {}, baseUrl: 'http://127.0.0.1/', allowLoopbackHttp: true, onProgress: event => events.push({ event, time: performance.now() }) });
  assert.deepEqual(events.map(({ event }) => event.step), ['download', 'download', 'verify', 'extract', 'done']);
  assert.deepEqual(events[0].event, { step: 'download', receivedBytes: 0, totalBytes: archive.length });
  assert.equal(events[1].event.totalBytes, archive.length);
  assert.ok(events[1].event.receivedBytes > 0 && events[1].event.receivedBytes <= archive.length);
  assert.ok(events[1].time - events[0].time >= 240);
  assert.deepEqual(events.slice(2).map(({ event }) => event), [{ step: 'verify' }, { step: 'extract' }, { step: 'done' }]);
});

test('pedido só com a versão principal instala a versão completa mais recente publicada', async t => {
  const root = await fixture(t), urls = [];
  t.mock.method(http, 'get', (url, _options, callback) => {
    urls.push(String(url));
    const request = new EventEmitter(); request.setTimeout = () => request;
    const response = new PassThrough(); response.statusCode = 404; response.headers = {};
    process.nextTick(() => { callback(response); response.end(); });
    return request;
  });
  const indexProvider = async () => [{ version: 'v22.9.0' }, { version: 'v22.20.0' }, { version: 'v24.1.0' }];
  await assert.rejects(installNodeRuntime('22', { runtimeDir: path.join(root, 'runtimes'), env: {}, baseUrl: 'http://127.0.0.1/', allowLoopbackHttp: true, indexProvider }));
  assert.ok(urls.length > 0 && urls.every(url => url.includes('v22.20.0')), urls.join('\n'));
});
