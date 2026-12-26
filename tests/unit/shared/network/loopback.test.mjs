import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { artifactResponds } from '../../../../src/contexts/build/infrastructure/web-server/readiness/probes.mjs';
import { startShareProxy } from '../../../../src/contexts/device-route/infrastructure/sharing/proxy/share-proxy.mjs';
import { fetchLocal } from '../../../../src/shared/network/loopback.mjs';

// On a computer with no IPv6 network, a server that listens only on ::1 is out of reach of Node's own "localhost".
for (const host of ['127.0.0.1', '::1']) {
  test(`servidor do projeto que escuta só em ${host}: o Runner o alcança por localhost`, async t => {
    const server = http.createServer((_req, res) => res.end('var remote = {};'));
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, host, resolve); });
    t.after(() => { server.close(); server.closeAllConnections(); });
    const { port } = server.address();
    assert.equal(await (await fetchLocal(`http://localhost:${port}/`)).text(), 'var remote = {};');
    assert.equal(await artifactResponds(`http://localhost:${port}/remoteEntry.js`), true);
    const share = await startShareProxy({ targetPort: port, address: '127.0.0.1' });
    t.after(() => share.stop());
    await fetch(share.url, { redirect: 'manual' });
    assert.equal(await (await fetch(`${new URL(share.url).origin}/remoteEntry.js`)).text(), 'var remote = {};', 'o repasse do Live Reload também');
  });
}

test('sem ninguém escutando, a consulta falha em vez de inventar resposta', async () => {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  await assert.rejects(fetchLocal(`http://localhost:${port}/`));
});
