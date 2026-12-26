import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFile, } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { downloadNodeArchive, nodeMirror } from '../../../../../../src/contexts/toolchain/infrastructure/node/download/node-download.mjs';

const filename = 'node-v22.1.0-darwin-arm64.tar.gz';
const archive = randomBytes(300 * 1024);
const sha = buffer => createHash('sha256').update(buffer).digest('hex');
const listen = async (t, handler) => {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}/`;
};
// Serves the archive, dropping the connection after 32 KB for the first `cuts` requests; honors Range unless `ignoreRange`.
const flakyServer = (t, { cuts, ignoreRange = false, requests = [], sums = `${sha(archive)}  ${filename}\n` }) => {
  let remaining = cuts;
  return listen(t, (request, response) => {
    if (request.url.endsWith('/SHASUMS256.txt')) return response.end(sums);
    const range = ignoreRange ? null : /^bytes=(\d+)-$/.exec(request.headers.range ?? '');
    const start = range ? Number(range[1]) : 0;
    requests.push(request.headers.range ?? null);
    if (range) response.writeHead(206, { 'content-length': archive.length - start, 'content-range': `bytes ${start}-${archive.length - 1}/${archive.length}` });
    else response.writeHead(200, { 'content-length': archive.length });
    if (remaining-- > 0) { response.write(archive.subarray(start, start + 32 * 1024)); setTimeout(() => response.socket.destroy(), 20); }
    else response.end(archive.subarray(start));
  });
};
const run = async (t, baseUrl, extra = {}) => downloadNodeArchive('22.1.0', {
  runtimeDir: path.join(await fixture(t), 'runtimes'), env: {}, baseUrl, platform: 'darwin', arch: 'arm64', allowLoopbackHttp: true, retryDelayMs: 1, ...extra });

test('retoma com Range após corte e fecha com hash correto', async t => {
  const requests = [];
  const progress = [];
  const result = await run(t, await flakyServer(t, { cuts: 2, requests }), { onProgress: event => progress.push(event) });
  assert.deepEqual(await readFile(result.archivePath), archive);
  assert.deepEqual(requests, [null, 'bytes=32768-', 'bytes=65536-']);
  assert.equal(progress[0].totalBytes, archive.length);
});

test('servidor que ignora Range (200) recomeça do zero com hash correto', async t => {
  const result = await run(t, await flakyServer(t, { cuts: 1, ignoreRange: true }));
  assert.deepEqual(await readFile(result.archivePath), archive);
});

test('rede estrangulada que corta a cada pedaço mas avança termina o download', async t => {
  const requests = [];
  const root = await fixture(t), runtimeDir = path.join(root, 'runtimes');
  await run(t, await flakyServer(t, { cuts: 99, requests }), { runtimeDir });
  assert.ok(requests.length > 5, 'mais cortes que o limite sem avanço');
});

test('cinco cortes seguidos sem avanço terminam em NODE_DOWNLOAD_INTERRUPTED', async t => {
  let hits = 0;
  const base = await listen(t, (request, response) => {
    if (request.url.endsWith('/SHASUMS256.txt')) return response.end(`${sha(archive)}  ${filename}\n`);
    hits++; response.socket.destroy();
  });
  await assert.rejects(run(t, base), { code: 'NODE_DOWNLOAD_INTERRUPTED' });
  assert.equal(hits, 5);
});

test('checksum errado vira NODE_CHECKSUM_MISMATCH', async t => {
  await assert.rejects(run(t, await flakyServer(t, { cuts: 0, sums: `${'0'.repeat(64)}  ${filename}\n` })), { code: 'NODE_CHECKSUM_MISMATCH' });
});

test('403 no binário vira NODE_DOWNLOAD_BLOCKED e não repete', async t => {
  let hits = 0;
  const base = await listen(t, (request, response) => {
    if (request.url.endsWith('/SHASUMS256.txt')) return response.end(`${sha(archive)}  ${filename}\n`);
    hits++; response.writeHead(403).end();
  });
  await assert.rejects(run(t, base), { code: 'NODE_DOWNLOAD_BLOCKED' });
  assert.equal(hits, 1);
});

test('espelho entrega o binário e o SHASUMS vem do nodejs.org simulado', async t => {
  const official = await listen(t, (request, response) => request.url.endsWith('/SHASUMS256.txt') ? response.end(`${sha(archive)}  ${filename}\n`) : response.writeHead(500).end());
  const mirrorRequests = [];
  const mirror = await listen(t, (request, response) => { mirrorRequests.push(request.url); response.end(request.url.endsWith('/SHASUMS256.txt') ? `${'0'.repeat(64)}  ${filename}\n` : archive); });
  const result = await run(t, official, { env: { NODEJS_ORG_MIRROR: mirror } });
  assert.deepEqual(await readFile(result.archivePath), archive);
  assert.deepEqual(mirrorRequests, [`/v22.1.0/${filename}`]);
});

test('SHASUMS do espelho só vale com MR_NODE_MIRROR_TRUST_CHECKSUMS=1 e nodejs.org fora do ar', async t => {
  const official = await listen(t, (_request, response) => response.writeHead(503).end());
  const mirror = await listen(t, (request, response) => response.end(request.url.endsWith('/SHASUMS256.txt') ? `${sha(archive)}  ${filename}\n` : archive));
  await assert.rejects(run(t, official, { env: { NODEJS_ORG_MIRROR: mirror } }), { code: 'TOOLCHAIN_INSTALL_FAILED' });
  const result = await run(t, official, { env: { NVM_NODEJS_ORG_MIRROR: mirror, MR_NODE_MIRROR_TRUST_CHECKSUMS: '1' } });
  assert.deepEqual(await readFile(result.archivePath), archive);
});

test('espelho exige https, sem credenciais', () => {
  assert.equal(nodeMirror({}), null);
  assert.equal(nodeMirror({ NODEJS_ORG_MIRROR: 'https://mirror.example/repository/node-dist' }).href, 'https://mirror.example/repository/node-dist/');
  for (const value of ['http://mirror.example/dist', 'https://user:pw@mirror.example/dist', 'ftp://x/dist', 'não é url', 'http://127.0.0.1/dist'])
    assert.throws(() => nodeMirror({ NODEJS_ORG_MIRROR: value }), { code: 'NODE_MIRROR_INVALID' });
  assert.equal(nodeMirror({ NODEJS_ORG_MIRROR: 'http://127.0.0.1:1/dist' }, true).hostname, '127.0.0.1');
});
