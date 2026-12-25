import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { portFree, reserveLoopbackPort } from '../../../../../src/shared/process/ports/ports.mjs';

async function listenOn(host) {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, host, resolve); });
  return server;
}

for (const host of ['0.0.0.0', '127.0.0.1', '::1']) {
  test(`porta usada por outro programa em ${host} não é livre nem reservada`, async t => {
    const other = await listenOn(host);
    t.after(() => other.close());
    const { port } = other.address();
    assert.equal(await portFree(port), false);
    const reservation = await reserveLoopbackPort(port);
    t.after(() => reservation.release());
    assert.notEqual(reservation.port, port);
  });
}

test('porta sem ninguém é livre', async () => {
  const probe = await listenOn('127.0.0.1');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  assert.equal(await portFree(port), true);
});

test('porta fixa ocupada não é trocada pela seguinte', async t => {
  const other = await listenOn('127.0.0.1');
  t.after(() => other.close());
  await assert.rejects(reserveLoopbackPort(other.address().port, { fixed: true }), { code: 'PORT_IN_USE' });
});
