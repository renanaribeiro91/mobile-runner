import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { reserveLoopbackPort } from '../../../../../../src/shared/process/ports/ports.mjs';
import { fetchLocal } from '../../../../../../src/shared/network/loopback.mjs';
import { RunnerError } from '../../../../../../src/shared/domain/errors/errors.mjs';
import { startWebServer } from '../../../../../../src/contexts/build/infrastructure/web-server/process/start-web-server.mjs';

// A server of the previous session still answers on the port while it closes; the next session's own
// server only binds once the port is free. The first owner check sees the foreign process.
test('espera a liberação efetiva da porta antes de declarar PORT_OWNER_MISMATCH', { skip: process.platform === 'win32' }, async t => {
  const sessionRoot = await fixture(t);
  const workspace = path.join(sessionRoot, 'workspaces', 'app');
  await mkdir(workspace, { recursive: true });
  await writeFile(path.join(workspace, 'package.json'), JSON.stringify({ name: 'app', version: '1.0.0' }));
  await writeFile(path.join(workspace, 'server.js'), `
    const fs = require('node:fs');
    const http = require('node:http');
    fs.writeFileSync('started', 'yes');
    const bind = () => {
      const server = http.createServer((_req, res) => res.end('own'));
      server.once('error', () => setTimeout(bind, 20));
      server.listen(Number(process.env.MR_PORT), process.env.MR_HOST);
    };
    const wait = () => fs.existsSync('go') ? bind() : setTimeout(wait, 10);
    wait();
  `);
  const reservation = await reserveLoopbackPort();
  const port = reservation.port;
  await reservation.release();
  const manifest = { id: 'example.app', kind: 'mfe', adapterId: 'angular-mfe-web', angularProject: 'app', serveTarget: 'serve',
    stages: { dsv: { angularConfiguration: 'development' } }, devServer: { port: 4202, servePath: '/' }, provides: { remoteName: 'example', entryArtifact: 'remoteEntry.js' } };
  const previous = http.createServer((_req, res) => res.end('previous'));
  t.after(() => previous.listening && new Promise(resolve => previous.close(resolve)));
  const starting = startWebServer({ manifest, sessionRoot, workspace, stage: 'dsv', port, nodePath: process.execPath,
    command: ['node', 'server.js'], readyPath: '/health', env: {}, timeoutMs: 6000 });
  starting.catch(() => {});
  while (await access(path.join(workspace, 'started')).then(() => false, () => true)) await delay(10);
  await new Promise(resolve => previous.listen(port, '127.0.0.1', resolve));
  await writeFile(path.join(workspace, 'go'), 'yes');
  setTimeout(() => previous.close(), 600);
  const running = await starting;
  t.after(() => running.stop());
  assert.equal(await (await fetchLocal(`${running.serverUrl}/health`)).text(), 'own');
});

// The tool that lists listeners (lsof, netstat) can fail or answer late while the server is already up: only a failure that persists ends the session.
for (const [name, failures, takes = 0] of [['uma verificação que falha e volta ao normal não derruba a sessão', 2], ['com o computador carregado, verificações lentas que falham ainda têm novas tentativas', 3, 1700], ['verificação que não fecha dentro da tolerância falha como PORT_OWNER_UNVERIFIED', Infinity]]) {
  test(name, { skip: process.platform === 'win32' }, async t => {
    const sessionRoot = await fixture(t);
    const workspace = path.join(sessionRoot, 'workspaces', 'app');
    await mkdir(workspace, { recursive: true });
    await writeFile(path.join(workspace, 'package.json'), JSON.stringify({ name: 'app', version: '1.0.0' }));
    await writeFile(path.join(workspace, 'server.js'), `require('node:http').createServer((_req, res) => res.end('own')).listen(Number(process.env.MR_PORT), process.env.MR_HOST);`);
    const reservation = await reserveLoopbackPort();
    const port = reservation.port;
    await reservation.release();
    const manifest = { id: 'example.app', kind: 'mfe', adapterId: 'angular-mfe-web', angularProject: 'app', serveTarget: 'serve',
      stages: { dsv: { angularConfiguration: 'development' } }, devServer: { port: 4202, servePath: '/' }, provides: { remoteName: 'example', entryArtifact: 'remoteEntry.js' } };
    let calls = 0;
    const checkPortOwner = async () => { await delay(takes); if (++calls <= failures) throw new RunnerError('PORT_OWNER_UNVERIFIED'); };
    const starting = startWebServer({ manifest, sessionRoot, workspace, stage: 'dsv', port, nodePath: process.execPath,
      command: ['node', 'server.js'], readyPath: '/health', env: {}, timeoutMs: 6000, checkPortOwner });
    if (failures === Infinity) {
      await assert.rejects(starting, { code: 'PORT_OWNER_UNVERIFIED' });
      assert.ok(calls > 2, 'repetiu a verificação antes de desistir');
    } else {
      const running = await starting;
      t.after(() => running.stop());
      assert.equal(calls, failures + 1);
    }
  });
}
